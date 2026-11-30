// System values read directly from /proc (Linux). Nothing here starts a process.
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");

const CLK_TCK = 100;   // USER_HZ on Linux

function read(file) {
    try { return fs.readFileSync(file, "utf8"); } catch (e) { return ""; }
}

class SysInfo {
    constructor() {
        this.prevCpu = null;
        this.cpu = { total: 0, cores: [] };
        this.prevNet = null;
        this.net = { iface: null, ip4: null, up: 0, down: 0, rxTotal: 0, txTotal: 0 };
        this.prevProcs = new Map();
        this.prevProcsAt = 0;
        this.procs = [];
        this.scanning = false;
        this.hw = this.readHardware();
    }

    readHardware() {
        const cpuinfo = read("/proc/cpuinfo");
        const model = (/^model name\s*:\s*(.+)$/m.exec(cpuinfo) || [])[1] || os.cpus()[0]?.model || "unknown CPU";
        let disk = null;
        try {
            const st = fs.statfsSync("/");
            disk = { total: st.blocks * st.bsize, free: st.bavail * st.bsize };
        } catch (e) { /* not available */ }
        return {
            model: model.replace(/\s+/g, " ").trim(),
            cores: os.cpus().length,
            memTotal: os.totalmem(),
            kernel: `${os.type()} ${os.release()}`,
            hostname: os.hostname(),
            disk
        };
    }

    // CPU usage per core and in total, from the difference to the previous sample
    sampleCpu() {
        const lines = read("/proc/stat").split("\n").filter(l => /^cpu\d* /.test(l));
        const now = lines.map(l => {
            const v = l.trim().split(/\s+/).slice(1).map(Number);
            const idle = v[3] + (v[4] || 0);
            const total = v.reduce((a, b) => a + b, 0);
            return { idle, total };
        });
        if (this.prevCpu && this.prevCpu.length === now.length) {
            const usage = now.map((c, i) => {
                const dt = c.total - this.prevCpu[i].total;
                const di = c.idle - this.prevCpu[i].idle;
                return dt > 0 ? Math.max(0, Math.min(100, 100 * (1 - di / dt))) : 0;
            });
            this.cpu = { total: usage[0], cores: usage.slice(1) };
        }
        this.prevCpu = now;
        return this.cpu;
    }

    mem() {
        const info = {};
        for (const line of read("/proc/meminfo").split("\n")) {
            const m = /^(\w+):\s+(\d+)/.exec(line);
            if (m) info[m[1]] = Number(m[2]) * 1024;
        }
        const total = info.MemTotal || os.totalmem();
        const available = info.MemAvailable ?? os.freemem();
        return {
            total,
            used: total - available,
            swapTotal: info.SwapTotal || 0,
            swapUsed: (info.SwapTotal || 0) - (info.SwapFree || 0)
        };
    }

    load() {
        const v = read("/proc/loadavg").split(" ").slice(0, 3).map(Number);
        return v.length === 3 && v.every(n => !isNaN(n)) ? v : os.loadavg();
    }

    uptime() {
        return Number(read("/proc/uptime").split(" ")[0]) || os.uptime();
    }

    // Interface of the default route, its IPv4 address and traffic rates in bytes/s
    sampleNet() {
        let iface = null;
        for (const line of read("/proc/net/route").split("\n").slice(1)) {
            const f = line.trim().split(/\s+/);
            if (f[1] === "00000000" && f[7] === "00000000") { iface = f[0]; break; }
        }
        const counters = {};
        for (const line of read("/proc/net/dev").split("\n").slice(2)) {
            const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
            if (!m) continue;
            const v = m[2].trim().split(/\s+/).map(Number);
            counters[m[1]] = { rx: v[0], tx: v[8] };
        }
        const now = Date.now();
        const c = iface && counters[iface];
        let up = 0, down = 0;
        if (c && this.prevNet && this.prevNet.iface === iface) {
            const dt = (now - this.prevNet.at) / 1000;
            const drx = c.rx - this.prevNet.rx;
            const dtx = c.tx - this.prevNet.tx;
            // A counter that went backwards was reset; skip that sample
            if (dt > 0 && drx >= 0 && dtx >= 0) { down = drx / dt; up = dtx / dt; }
        }
        if (c) this.prevNet = { iface, at: now, rx: c.rx, tx: c.tx };
        const addrs = (iface && os.networkInterfaces()[iface]) || [];
        const v4 = addrs.find(a => a.family === "IPv4" || a.family === 4);
        this.net = { iface, ip4: v4 ? v4.address : null, up, down, rxTotal: c ? c.rx : 0, txTotal: c ? c.tx : 0 };
        return this.net;
    }

    // Top processes by CPU since the previous scan. Runs asynchronously in batches and
    // never overlaps itself.
    async scanProcesses(limit = 5) {
        if (this.scanning) return this.procs;
        this.scanning = true;
        try {
            const memTotal = os.totalmem();
            const pageSize = 4096;
            const now = Date.now();
            const elapsed = this.prevProcsAt ? (now - this.prevProcsAt) / 1000 : 0;
            const pids = (await fsp.readdir("/proc")).filter(n => /^\d+$/.test(n));
            const current = new Map();
            const list = [];
            for (let i = 0; i < pids.length; i += 64) {
                const batch = pids.slice(i, i + 64).map(async pid => {
                    let stat;
                    try { stat = await fsp.readFile(`/proc/${pid}/stat`, "utf8"); } catch (e) { return; }  // gone or hidden
                    const open = stat.indexOf("(");
                    const close = stat.lastIndexOf(")");
                    if (open < 0 || close < 0) return;
                    const name = stat.slice(open + 1, close);
                    const f = stat.slice(close + 2).split(" ");
                    // Fields after the name start at "state" (field 3 of proc_pid_stat(5))
                    const ticks = Number(f[11]) + Number(f[12]);
                    const start = f[19];
                    const rss = Number(f[21]) * pageSize;
                    const key = `${pid}:${start}`;
                    current.set(key, ticks);
                    const prev = this.prevProcs.get(key);
                    const cpu = (prev !== undefined && elapsed > 0) ? 100 * (ticks - prev) / CLK_TCK / elapsed : 0;
                    list.push({ pid: Number(pid), name, cpu, mem: 100 * rss / memTotal });
                });
                await Promise.all(batch);
            }
            this.prevProcs = current;
            this.prevProcsAt = now;
            list.sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
            this.procs = list.slice(0, limit);
            this.procCount = list.length;
        } catch (e) {
            // /proc not readable: keep the previous list
        } finally {
            this.scanning = false;
        }
        return this.procs;
    }

    // Name of the foreground program in the terminal of the given shell
    static foregroundName(shellPid) {
        const stat = read(`/proc/${shellPid}/stat`);
        const close = stat.lastIndexOf(")");
        if (close < 0) return "";
        const tpgid = stat.slice(close + 2).split(" ")[5];
        const comm = read(`/proc/${tpgid}/comm`).trim();
        return comm || stat.slice(stat.indexOf("(") + 1, close);
    }
}

module.exports = { SysInfo };
