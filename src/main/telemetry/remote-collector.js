// Collects CPU, memory, load, network and process data from a Linux SSH server for the HUD.
//
// One long-running command per active SSH tab: it prints the needed /proc files every two
// seconds, so there is no new process or channel per sample (fewer entries in the server's
// audit logs). The first sample carries /proc/stat twice 0.3 s apart, so the CPU usage is
// known at once. Lines written to the command come back as "pong" lines, which measures the
// round trip through the SSH connection without opening new connections to the server.
// The channel is closed when the tab is no longer focused.
const EventEmitter = require("events");
const parse = require("../../shared/proc-parser.js");

const INTERVAL_S = 2;
const MARK = "@@EXDEXEX@@";

// POSIX sh. Each block starts with "@@EXDEXEX@@ <name>". Process lines: pid, CPU ticks,
// resident pages and the name, taken after the last ")" of /proc/<pid>/stat so names with
// spaces or parentheses do not shift the fields. A single awk process at the end keeps the
// previous ticks and passes on only the TOP_PROCS processes that used the most CPU since
// the last sample: a sample is then the /proc files above plus TOP_PROCS lines (about
// 20 KB on a 72-core server with many network interfaces, instead of 70 KB with all
// 2,300 processes).
const TOP_PROCS = 15;
const SCRIPT = `
exec 3<&0
# mawk (the default awk of Debian and Ubuntu) reads a pipe in large blocks unless told
# otherwise, which would hold every sample back until the next one
case "$(awk -W version 2>&1 | head -n 1)" in *mawk*) awk_stream="awk -W interactive" ;; *) awk_stream=awk ;; esac
[ "$(uname -s)" = Linux ] || { echo "${MARK} unsupported $(uname -s)"; exit 0; }
echo "${MARK} pagesize $(getconf PAGESIZE 2>/dev/null || echo 4096)"
echo "${MARK} hostname $(hostname 2>/dev/null)"
echo "${MARK} cpus $(grep -c ^processor /proc/cpuinfo)"
echo "${MARK} model $(sed -n 's/^model name[[:space:]]*:[[:space:]]*//p' /proc/cpuinfo | head -n 1)"
procs() {
  echo "${MARK} procs"
  for f in /proc/[0-9]*/stat; do cat "$f" 2>/dev/null; echo; done | awk 'NF {
    c = 0; for (i = length($0); i > 0; i--) if (substr($0, i, 1) == ")") { c = i; break }
    if (!c) next
    o = index($0, "(")
    split(substr($0, c + 2), f, " ")
    print $1, f[12] + f[13], f[22], substr($0, o + 1, c - o - 1)
  }'
}
sample() {
  echo "${MARK} stat"; cat /proc/stat
  echo "${MARK} meminfo"; cat /proc/meminfo
  echo "${MARK} loadavg"; cat /proc/loadavg
  echo "${MARK} netdev"; cat /proc/net/dev
  echo "${MARK} route"; cat /proc/net/route
  procs
  echo "${MARK} end"
}
{
  # A background job reads /dev/null unless its input is given explicitly
  ( while IFS= read -r t; do echo "${MARK} pong $t"; done ) <&3 &
  echo "${MARK} stat0"; cat /proc/stat
  sleep 0.3 2>/dev/null || sleep 1
  sample
  while sleep ${INTERVAL_S}; do sample; done
} | $awk_stream -v top=${TOP_PROCS} '
  function flush(   i, j, best, bi) {
    for (j = 1; j <= top; j++) {
      best = -1; bi = 0
      for (i = 1; i <= n; i++) if (!(i in used) && d[i] > best) { best = d[i]; bi = i }
      if (!bi) break
      used[bi] = 1
      print line[bi]
    }
    split("", prev); for (p in cur) prev[p] = cur[p]
    split("", cur); split("", used); split("", d); split("", line); n = 0
    fflush()
  }
  /^${MARK} procs$/ { inp = 1; print; next }
  /^${MARK} / { if (inp) flush(); inp = 0; print; fflush(); next }
  inp {
    t = $2; cur[$1] = t
    n++; d[n] = ($1 in prev) ? t - prev[$1] : 0
    rest = $0; sub(/^[^ ]+ [^ ]+ /, "", rest)
    line[n] = $1 " " d[n] " " rest
    next
  }
  { print }
'
`;

// Splits the command output into blocks and turns each finished sample into a snapshot
class SampleParser {
    constructor() {
        this.buf = "";
        this.blocks = {};
        this.current = null;
        this.info = { pageSize: 4096, hostname: "", cpus: 0, model: "" };
        this.prevStat = null;
        this.prevAt = 0;
        this.prevNet = null;
    }

    // Returns the snapshots completed by this chunk of output
    feed(text) {
        this.buf += text;
        const out = [];
        let nl;
        while ((nl = this.buf.indexOf("\n")) >= 0) {
            const line = this.buf.slice(0, nl);
            this.buf = this.buf.slice(nl + 1);
            if (line.startsWith(MARK + " ")) {
                const [name, ...rest] = line.slice(MARK.length + 1).split(" ");
                const value = rest.join(" ");
                if (name === "unsupported") out.push({ unsupported: value || "unknown" });
                else if (name === "pagesize") this.info.pageSize = Number(value) || 4096;
                else if (name === "hostname") this.info.hostname = value;
                else if (name === "cpus") this.info.cpus = Number(value) || 0;
                else if (name === "model") this.info.model = value;
                else if (name === "pong") this.rttMs = Date.now() - Number(value);
                else if (name === "end") { out.push(this._snapshot()); this.blocks = {}; this.current = null; }
                else { this.current = name; this.blocks[name] = []; }
                continue;
            }
            if (this.current) this.blocks[this.current].push(line);
        }
        return out;
    }

    _snapshot() {
        const now = Date.now();
        const text = name => (this.blocks[name] || []).join("\n");
        if (this.blocks.stat0) this.prevStat = parse.parseStat(text("stat0"));
        const stat = parse.parseStat(text("stat"));
        const cpu = parse.cpuUsage(this.prevStat, stat) || { total: 0, cores: [] };
        this.prevStat = stat;

        const counters = parse.parseNetDev(text("netdev"));
        const iface = parse.defaultRouteIface(text("route")) || Object.keys(counters).find(n => n !== "lo") || null;
        let rxSec = 0, txSec = 0;
        const c = iface && counters[iface];
        if (c && this.prevNet && this.prevNet.iface === iface) {
            const dt = (now - this.prevNet.at) / 1000;
            if (dt > 0 && c.rx >= this.prevNet.rx && c.tx >= this.prevNet.tx) {
                rxSec = (c.rx - this.prevNet.rx) / dt;
                txSec = (c.tx - this.prevNet.tx) / dt;
            }
        }
        if (c) this.prevNet = { iface, at: now, rx: c.rx, tx: c.tx };

        const mem = parse.parseMeminfo(text("meminfo"));
        // Process lines carry the CPU ticks used since the previous sample. Usage is in
        // percent of all cores, as systeminformation reports it locally.
        const elapsed = this.prevAt ? (now - this.prevAt) / 1000 : 0;
        const cores = this.info.cpus || cpu.cores.length || 1;
        const procs = [];
        for (const line of this.blocks.procs || []) {
            const m = /^(\d+) (\d+) (\d+) (.*)$/.exec(line);
            if (!m) continue;
            const rss = Number(m[3]) * this.info.pageSize;
            procs.push({
                pid: Number(m[1]),
                name: m[4],
                cpu: elapsed > 0 ? Math.max(0, Number(m[2]) / 100 / elapsed / cores * 100) : 0,
                mem: mem.total ? 100 * rss / mem.total : 0
            });
        }
        this.prevAt = now;

        return {
            source: "remote",
            hostname: this.info.hostname,
            timestamp: now,
            cpu: { total: cpu.total, cores: cpu.cores, count: this.info.cpus || cpu.cores.length, model: this.info.model },
            load: parse.parseLoadavg(text("loadavg")),
            memory: mem,
            processes: procs,
            network: { iface, rxSec, txSec, rxTotal: c ? c.rx : 0, txTotal: c ? c.tx : 0, rttMs: this.rttMs === undefined ? null : this.rttMs }
        };
    }
}

// Runs the collector on an ssh2 Client. Events: "snapshot" (object), "unsupported"
// (system name), "error" (Error), "close"
class RemoteCollector extends EventEmitter {
    constructor(client) {
        super();
        this.client = client;
        this.stream = null;
        this.closed = false;
        this.parser = new SampleParser();
    }

    start() {
        this.client.exec(SCRIPT, (err, stream) => {
            if (err) return this.emit("error", err);
            if (this.closed) { stream.close(); return; }
            this.stream = stream;
            stream.setEncoding("utf8");
            stream.on("data", chunk => {
                for (const snap of this.parser.feed(chunk)) {
                    if (snap.unsupported) { this.emit("unsupported", snap.unsupported); this.stop(); return; }
                    this.emit("snapshot", snap);
                    // Round trip through the SSH connection: the script echoes the line back
                    if (!this.closed) stream.write(`${Date.now()}\n`);
                }
            });
            stream.stderr.on("data", () => {});
            stream.on("close", () => { this.stream = null; this.emit("close"); });
        });
    }

    stop() {
        this.closed = true;
        if (this.stream) {
            try { this.stream.signal("TERM"); } catch (e) { /* not supported by every server */ }
            this.stream.close();
        }
    }
}

module.exports = { RemoteCollector, SampleParser, SCRIPT };
