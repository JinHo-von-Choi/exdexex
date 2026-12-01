// System values read directly from /proc (Linux). Nothing here starts a process.
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");

const parse = require("../shared/proc-parser.js");

const CLK_TCK = 100;   // USER_HZ on Linux

function read(file) {
    try { return fs.readFileSync(file, "utf8"); } catch (e) { return ""; }
}

// Memory page size in bytes, from the AT_PAGESZ entry of /proc/self/auxv. ARM64 kernels
// can use 16 or 64 KB pages, and RSS in /proc/<pid>/stat is counted in pages.
function readPageSize() {
    const AT_PAGESZ = 6;
    try {
        const buf = fs.readFileSync("/proc/self/auxv");
        const wide = !["arm", "ia32", "mips", "mipsel", "ppc"].includes(process.arch);
        const size = wide ? 8 : 4;
        const le = os.endianness() === "LE";
        const word = off => wide
            ? Number(le ? buf.readBigUInt64LE(off) : buf.readBigUInt64BE(off))
            : (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
        for (let off = 0; off + 2 * size <= buf.length; off += 2 * size) {
            const type = word(off);
            if (type === 0) break;
            if (type === AT_PAGESZ) return word(off + size) || 4096;
        }
    } catch (e) {
        // not Linux or not readable
    }
    return 4096;
}
const PAGE_SIZE = readPageSize();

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
        const now = parse.parseStat(read("/proc/stat"));
        const usage = parse.cpuUsage(this.prevCpu, now);
        if (usage) this.cpu = usage;
        this.prevCpu = now;
        return this.cpu;
    }

    mem() {
        const m = parse.parseMeminfo(read("/proc/meminfo"));
        const total = m.total || os.totalmem();
        const used = m.total ? m.used : os.totalmem() - os.freemem();
        return { total, used, swapTotal: m.swapTotal, swapUsed: m.swapUsed };
    }

    load() {
        return parse.parseLoadavg(read("/proc/loadavg")) || os.loadavg();
    }

    uptime() {
        return Number(read("/proc/uptime").split(" ")[0]) || os.uptime();
    }

    // Interface of the default route, its IPv4 address and traffic rates in bytes/s
    sampleNet() {
        const iface = parse.defaultRouteIface(read("/proc/net/route"));
        const counters = parse.parseNetDev(read("/proc/net/dev"));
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
            const now = Date.now();
            const elapsed = this.prevProcsAt ? (now - this.prevProcsAt) / 1000 : 0;
            const pids = (await fsp.readdir("/proc")).filter(n => /^\d+$/.test(n));
            const current = new Map();
            const list = [];
            for (let i = 0; i < pids.length; i += 64) {
                const batch = pids.slice(i, i + 64).map(async pid => {
                    let stat;
                    try { stat = await fsp.readFile(`/proc/${pid}/stat`, "utf8"); } catch (e) { return; }  // gone or hidden
                    const p = parse.parseProcStat(stat, PAGE_SIZE);
                    if (!p) return;
                    const { name, ticks, start, rss } = p;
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

module.exports = { SysInfo, PAGE_SIZE };
