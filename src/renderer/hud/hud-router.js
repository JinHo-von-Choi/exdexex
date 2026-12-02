// Chooses where the HUD widgets get their data: this computer, or the SSH server of the
// focused pane.
//
// The widgets call window.si.<function>() (systeminformation through the main process).
// While an SSH pane has the focus, the calls listed in REMOTE answer from the latest
// snapshot of the remote collector instead, in the shape systeminformation uses, so the
// widgets show the server without knowing about it. Calls that have no remote equivalent
// answer with empty values, so nothing from this computer appears as the server's.

class HudRouter {
    constructor(localSi) {
        this.local = localSi;
        this.focus = null;        // { sessionId, label } of the focused SSH pane, or null
        this.snapshot = null;
        this.unavailable = null;
        this.listeners = [];
        window.exdex.telemetry.onData((sessionId, data) => {
            if (!this.focus || sessionId !== this.focus.sessionId) return;   // late data of a previous pane
            if (data.unavailable) {
                this.unavailable = data.unavailable;
            } else {
                const first = !this.snapshot;
                this.snapshot = data;
                this.unavailable = null;
                if (first) this.refreshWidgets();
            }
            this._badge();
        });
        window.si = new Proxy({}, {
            get: (target, prop) => (...args) => this._call(prop, args)
        });
    }

    // Called when a pane gets the focus. session: { id, kind, meta } of its session
    setFocus(session) {
        const remote = session && session.kind === "ssh" ? { sessionId: session.id, label: session.meta && session.meta.label, hostId: session.meta && session.meta.hostId } : null;
        const same = remote && this.focus && remote.sessionId === this.focus.sessionId;
        if (same || (!remote && !this.focus)) {
            this._badge();
            return;
        }
        this.focus = remote;
        this.snapshot = null;
        this.unavailable = null;
        window.exdex.telemetry.focus(remote ? remote.sessionId : null);
        this._badge();
        this.listeners.forEach(fn => fn(remote));
        this.refreshWidgets();
    }

    // The SSH connection of the focused pane was made again
    reconnected() {
        if (!this.focus) return;
        this.snapshot = null;
        this.unavailable = null;
        window.exdex.telemetry.focus(this.focus.sessionId);
        this._badge();
    }

    // Updates the HUD widgets now instead of at their next poll, so values of the previous
    // source do not stay on screen
    refreshWidgets() {
        const mods = window.mods || {};
        const run = (mod, method) => {
            if (!mod || typeof mod[method] !== "function") return;
            try { mod[method](); } catch (e) { console.warn(`HUD: ${method} failed`, e); }
        };
        run(mods.cpuinfo, "updateCPUload");
        run(mods.ramwatcher, "updateInfo");
        run(mods.toplist, "updateList");
        run(mods.netstat, "updateInfo");
        run(mods.conninfo, "updateInfo");
        run(mods.hardwareInspector, "updateInfo");
    }

    get isRemote() {
        return Boolean(this.focus);
    }

    // Host name and port of the focused SSH pane's first hop (the jump host when there
    // is one), for latency and location
    async firstHop() {
        if (!this.focus) return null;
        const hosts = await window.exdex.hosts.list();
        let host = hosts.find(h => h.id === this.focus.hostId);
        const chain = [];
        while (host && chain.length < 8) {
            chain.unshift(host);
            const jumpId = host.jumpHostIds && host.jumpHostIds.length ? host.jumpHostIds[host.jumpHostIds.length - 1] : host.jumpHostId;
            host = jumpId ? hosts.find(h => h.id === jumpId && !chain.includes(h)) : null;
        }
        return chain.length ? { first: chain[0], target: chain[chain.length - 1], chain } : null;
    }

    _badge() {
        const el = document.querySelector("#main_shell > h3.title > p:last-child");
        if (!el) return;
        if (!this.focus) {
            el.textContent = _t("hud.local");
        } else if (this.unavailable) {
            el.textContent = `${_t("hud.ssh", { host: this.focus.label })} — ${_t("hud.remoteUnavailable")}`;
        } else {
            el.textContent = _t("hud.ssh", { host: this.focus.label });
        }
        document.body.classList.toggle("hud_remote", Boolean(this.focus));
    }

    _call(prop, args) {
        if (!this.focus) return this.local[prop](...args);
        const fn = REMOTE[prop];
        const snap = this.snapshot;
        if (!fn || !snap) {
            const empty = EMPTY[prop];
            return Promise.resolve(typeof empty === "function" ? empty() : (empty !== undefined ? empty : null));
        }
        return Promise.resolve(fn(snap, ...args));
    }
}

// The CPU widget draws one line per core of this computer; the server's cores are spread
// over those lines (each line shows the average of its share of the server's cores)
function fitCores(cores) {
    const lines = window.mods && window.mods.cpuinfo && window.mods.cpuinfo.series ? window.mods.cpuinfo.series.length : cores.length;
    if (!lines) return [];
    return Array.from({ length: lines }, (_, i) => {
        const from = Math.floor(i * cores.length / lines);
        const to = Math.max(from + 1, Math.floor((i + 1) * cores.length / lines));
        const part = cores.slice(from, to);
        return { load: part.length ? part.reduce((a, b) => a + b, 0) / part.length : 0 };
    });
}

// Answers in the shape of systeminformation, from a remote snapshot (see
// main/telemetry/remote-collector.js)
const REMOTE = {
    currentLoad: s => ({
        currentLoad: s.cpu.total,
        avgLoad: s.load ? s.load[0] : 0,
        cpus: fitCores(s.cpu.cores)
    }),
    cpu: s => ({ manufacturer: "", brand: s.cpu.model || "", speed: 0, speedMax: 0, cores: s.cpu.count, physicalCores: s.cpu.count }),
    // As systeminformation: used = total - free, active = total - available
    mem: s => ({
        total: s.memory.total,
        free: s.memory.free,
        used: s.memory.total - s.memory.free,
        active: s.memory.total - s.memory.available,
        available: s.memory.available,
        buffcache: s.memory.buffcache,
        swaptotal: s.memory.swapTotal,
        swapused: s.memory.swapUsed,
        swapfree: s.memory.swapTotal - s.memory.swapUsed
    }),
    processes: s => ({
        all: s.processes.length,
        list: s.processes.map(p => ({ pid: p.pid, name: p.name, cpu: p.cpu, mem: p.mem, user: "", state: "", started: "" }))
    }),
    networkStats: s => [{
        iface: s.network.iface,
        operstate: "up",
        rx_bytes: s.network.rxTotal,
        tx_bytes: s.network.txTotal,
        rx_sec: s.network.rxSec,
        tx_sec: s.network.txSec,
        ms: 2000
    }],
    networkInterfaces: s => [{ iface: s.network.iface || "", ip4: "", mac: "remote", operstate: "up", internal: false, default: true }],
    cpuTemperature: () => ({ main: null, cores: [], max: null })
};

// Answers before the first remote sample, or for calls without a remote equivalent
const EMPTY = {
    currentLoad: () => ({ currentLoad: 0, avgLoad: 0, cpus: fitCores([]).map(() => ({ load: 0 })) }),
    mem: { total: 1, free: 1, used: 0, active: 0, available: 1, buffcache: 0, swaptotal: 0, swapused: 0, swapfree: 0 },
    processes: { all: 0, list: [] },
    networkConnections: [],
    networkStats: [{ iface: "", operstate: "unknown", rx_bytes: 0, tx_bytes: 0, rx_sec: 0, tx_sec: 0, ms: 0 }],
    networkInterfaces: [],
    fsSize: [],
    blockDevices: [],
    battery: { hasBattery: false },
    system: { manufacturer: "--", model: "--" },
    chassis: { type: "--" },
    cpuTemperature: { main: null, cores: [], max: null }
};

module.exports = { HudRouter, REMOTE };
