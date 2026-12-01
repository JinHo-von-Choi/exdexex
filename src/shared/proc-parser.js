// Parsers for Linux /proc files. They take the file text and return plain values, so the
// terminal interface (reading local files) and the remote collector (reading the output of
// a command on an SSH server) compute the same numbers.

// /proc/stat: CPU time counters, [total, core0, core1, ...] as { idle, total }
function parseStat(text) {
    return String(text).split("\n").filter(l => /^cpu\d* /.test(l)).map(l => {
        const v = l.trim().split(/\s+/).slice(1).map(Number);
        return { idle: v[3] + (v[4] || 0), total: v.reduce((a, b) => a + b, 0) };
    });
}

// CPU usage in percent between two parseStat() results: { total, cores: [...] }
function cpuUsage(prev, now) {
    if (!prev || !now || prev.length !== now.length || !now.length) return null;
    const usage = now.map((c, i) => {
        const dt = c.total - prev[i].total;
        const di = c.idle - prev[i].idle;
        return dt > 0 ? Math.max(0, Math.min(100, 100 * (1 - di / dt))) : 0;
    });
    return { total: usage[0], cores: usage.slice(1) };
}

// /proc/meminfo in bytes
function parseMeminfo(text) {
    const info = {};
    for (const line of String(text).split("\n")) {
        const m = /^(\w+):\s+(\d+)/.exec(line);
        if (m) info[m[1]] = Number(m[2]) * 1024;
    }
    const total = info.MemTotal || 0;
    const available = info.MemAvailable ?? info.MemFree ?? 0;
    return {
        total,
        free: info.MemFree || 0,
        available,
        used: total - available,
        buffcache: (info.Buffers || 0) + (info.Cached || 0),
        swapTotal: info.SwapTotal || 0,
        swapUsed: (info.SwapTotal || 0) - (info.SwapFree || 0)
    };
}

// /proc/loadavg: [1, 5, 15 minutes], or null
function parseLoadavg(text) {
    const v = String(text).split(" ").slice(0, 3).map(Number);
    return v.length === 3 && v.every(n => !isNaN(n)) ? v : null;
}

// /proc/net/route: interface of the default route, or null
function defaultRouteIface(text) {
    for (const line of String(text).split("\n").slice(1)) {
        const f = line.trim().split(/\s+/);
        if (f[1] === "00000000" && f[7] === "00000000") return f[0];
    }
    return null;
}

// /proc/net/dev: { iface: { rx, tx } } byte counters
function parseNetDev(text) {
    const counters = {};
    for (const line of String(text).split("\n").slice(2)) {
        const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
        if (!m) continue;
        const v = m[2].trim().split(/\s+/).map(Number);
        counters[m[1].trim()] = { rx: v[0], tx: v[8] };
    }
    return counters;
}

// One line of /proc/<pid>/stat: name, CPU ticks used, start time and resident memory in
// bytes. The name sits in parentheses and may itself contain spaces and ")".
function parseProcStat(stat, pageSize) {
    const open = stat.indexOf("(");
    const close = stat.lastIndexOf(")");
    if (open < 0 || close < 0) return null;
    const f = stat.slice(close + 2).split(" ");
    // Fields after the name start at "state" (field 3 of proc_pid_stat(5))
    return {
        pid: Number(stat.slice(0, open).trim()),
        name: stat.slice(open + 1, close),
        state: f[0],
        ticks: Number(f[11]) + Number(f[12]),
        start: f[19],
        rss: Number(f[21]) * pageSize
    };
}

module.exports = { parseStat, cpuUsage, parseMeminfo, parseLoadavg, defaultRouteIface, parseNetDev, parseProcStat };
