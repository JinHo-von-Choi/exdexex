// HUD widgets of extensions. A widget takes the place of a panel of the HUD, in a sandboxed
// frame with its own process. It gets data through one message port, only what its
// permissions name, and is stopped when it does not answer or uses too much memory.
const MAX_WIDGETS = 4;
const ANSWER_MS = 5000;
const MAX_MEMORY_MB = 300;
const NOTIFY_MS = 5000;

// Panels a widget can replace
const SLOTS = ["mod_conninfo", "mod_globe", "mod_netstat", "mod_cpuinfo", "mod_ramwatcher", "mod_toplist"];

class Widgets {
    constructor() {
        this.running = new Map();      // widget key -> { widget, frame, box, port, ... }
        this.timer = setInterval(() => this._tick(), 1000);
        this.ticks = 0;
        this.reload();
    }

    static key(w) { return `${w.extension}/${w.id}`; }

    // Chosen places: { "<extension>/<widget>": panel id }
    static places() {
        const p = window.settings.widgets;
        return p && typeof p === "object" ? p : {};
    }

    // place: a panel id, or "" to take the widget away
    place(key, place) {
        const places = Object.assign({}, Widgets.places());
        for (const k of Object.keys(places)) if (places[k] === place) delete places[k];
        if (place) places[key] = place; else delete places[key];
        window.settings.widgets = places;
        const saved = host.readJson(settingsFile);
        saved.widgets = places;
        fs.writeFileSync(settingsFile, JSON.stringify(saved, "", 4));
        return this.reload();
    }

    async reload() {
        const list = await window.exdex.widgets.list();
        const places = Widgets.places();
        const wanted = list.filter(w => SLOTS.includes(places[Widgets.key(w)])).slice(0, MAX_WIDGETS);
        for (const [key, run] of [...this.running]) {
            const w = wanted.find(x => Widgets.key(x) === key);
            if (!w || run.place !== places[key] || JSON.stringify(w) !== JSON.stringify(run.widget)) this._remove(key);
        }
        for (const w of wanted) if (!this.running.has(Widgets.key(w))) this._start(w, places[Widgets.key(w)]);
    }

    _start(widget, place) {
        const panel = document.getElementById(place);
        if (!panel) return;
        const height = Math.max(panel.offsetHeight, 80);
        const box = document.createElement("div");
        box.className = "widget_box";
        box.style.height = `${height}px`;
        const title = document.createElement("h1");
        title.textContent = widget.name;
        const body = document.createElement("div");
        box.append(title, body);
        panel.after(box);
        // An attribute: some panels set their class themselves
        panel.dataset.widgetReplaced = "";
        const run = { widget, place, panel, box, body, frame: null, port: null, answered: 0, sent: new Map(), notified: 0 };
        this.running.set(Widgets.key(widget), run);
        this._load(run);
    }

    _load(run) {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.title = run.widget.name;
        frame.tabIndex = 0;
        run.frame = frame;
        run.port = null;
        run.answered = performance.now();
        run.sent.clear();
        frame.addEventListener("load", () => {
            if (run.frame !== frame) return;
            if (run.port) run.port.close();
            const channel = new MessageChannel();
            run.port = channel.port1;
            run.port.onmessage = e => this._message(run, e.data);
            // The frame has an opaque origin, so the port cannot be addressed to one; it goes
            // to this frame's window, and the policy keeps the frame on the widget's pages
            frame.contentWindow.postMessage({ type: "exdexex-port" }, "*", [channel.port2]);
            run.port.postMessage({
                type: "init",
                permissions: run.widget.permissions,
                language: _t.language,
                theme: { r: window.theme.r, g: window.theme.g, b: window.theme.b, background: window.theme.colors.light_black }
            });
            run.sent.clear();
        });
        frame.src = run.widget.url;
        run.body.replaceChildren(frame);
    }

    _message(run, msg) {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "pong") {
            run.answered = performance.now();
        } else if (msg.type === "leave") {
            if (window.focusArea) window.focusArea(msg.back === true ? -1 : 1);
        } else if (msg.type === "notify" && run.widget.permissions.includes("notify")) {
            if (performance.now() - run.notified < NOTIFY_MS && run.notified) return;
            run.notified = performance.now();
            window.notice(String(msg.text).slice(0, 200), run.widget.name);
        }
    }

    // Takes a widget's frame away and says why; it can be started again
    _stop(run, reason) {
        if (!run.frame) return;
        window.exdex.widgets.kill(run.widget.host);
        if (run.port) run.port.close();
        run.port = null;
        run.frame.remove();
        run.frame = null;
        const text = document.createElement("p");
        text.textContent = reason;
        const button = document.createElement("button");
        button.textContent = _t("widgets.restart");
        button.addEventListener("click", () => this._load(run));
        run.body.replaceChildren(text, button);
        window.notice(reason, run.widget.name);
    }

    _remove(key) {
        const run = this.running.get(key);
        this.running.delete(key);
        if (run.port) run.port.close();
        run.box.remove();
        delete run.panel.dataset.widgetReplaced;
    }

    // ---- Data ----

    _send(run, name, value) {
        if (!run.port || !run.widget.permissions.includes(name)) return;
        const text = JSON.stringify(value);
        // Measurements are sent every second, the rest when it changes
        if (!name.startsWith("hud.") && run.sent.get(name) === text) return;
        run.sent.set(name, text);
        run.port.postMessage({ type: "data", name, value });
    }

    _all(name, value) {
        for (const run of this.running.values()) this._send(run, name, value);
    }

    _needs(name) {
        return [...this.running.values()].some(run => run.port && run.widget.permissions.includes(name));
    }

    commandsChanged() {
        const term = window.term[window.currentTerm];
        if (this._needs("commands.recent")) this._all("commands.recent", term && term.blocks ? term.blocks.list().slice(-50) : []);
    }

    async _sessionInfo() {
        if (!this._needs("session.info")) return;
        const node = window.workspace.focusedNode();
        if (!node) return;
        let info = { kind: "local", label: "", tags: [] };
        if (node.kind === "ssh") {
            const h = (await window.exdex.hosts.list()).find(x => x.id === node.hostId);
            // A host without a name of its own is listed by its address, which is not given out
            info = { kind: "ssh", label: h && h.label !== h.hostname ? h.label : "", tags: h ? h.tags : [] };
        }
        this._all("session.info", info);
    }

    async _tick() {
        if (!this.running.size) return;
        this.ticks++;
        const now = performance.now();
        for (const run of this.running.values()) {
            if (!run.frame) continue;
            if (run.port) run.port.postMessage({ type: "ping", n: this.ticks });
            if (now - run.answered > ANSWER_MS) this._stop(run, _t("widgets.noAnswer"));
        }
        if (this.ticks % 5 === 0) {
            for (const s of await window.exdex.widgets.stats()) {
                const run = [...this.running.values()].find(r => r.widget.host === s.host && r.frame);
                if (!run) continue;
                if (!s.isolated) this._stop(run, _t("widgets.notIsolated"));
                else if (s.memory > MAX_MEMORY_MB) this._stop(run, _t("widgets.memory", { mb: MAX_MEMORY_MB }));
            }
        }
        const ask = async (name, every, fn) => {
            if (this.ticks % every !== 0 || !this._needs(name)) return;
            try { this._all(name, await fn()); } catch (e) { /* not available now */ }
        };
        this._sessionInfo();
        this.commandsChanged();
        ask("hud.cpu", 1, async () => { const c = await window.si.currentLoad(); return { load: c.currentLoad, cores: c.cpus.map(x => x.load) }; });
        ask("hud.memory", 1, async () => { const m = await window.si.mem(); return { total: m.total, active: m.active, available: m.available, swapTotal: m.swaptotal, swapUsed: m.swapused }; });
        ask("hud.network", 1, async () => { const n = (await window.si.networkStats(window.hud.isRemote ? undefined : window.mods.netstat.iface))[0]; return { received: n.rx_bytes, sent: n.tx_bytes, receivedPerSecond: n.rx_sec, sentPerSecond: n.tx_sec }; });
        ask("hud.processes", 3, async () => (await window.si.processes()).list.sort((a, b) => b.cpu - a.cpu).slice(0, 10).map(p => ({ name: p.name, cpu: p.cpu, memory: p.mem })));
    }
}

module.exports = { Widgets, SLOTS };
