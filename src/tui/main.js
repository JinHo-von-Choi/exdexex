// exDEXex terminal interface: a real shell in the middle, live system panels around it.
// Started by `exdexex-tui` (bundled Electron in Node mode) or by the SSH login hook.
//
// Exit codes, read by the login hook (launch.sh):
//   42  the shell inside ended on its own -> the login session should end too
//   10  the user chose "exit to the plain shell" in the menu
//   other  failure -> the hook restores the terminal and continues the login shell
const fs = require("fs");
const os = require("os");
const path = require("path");
const text = require("./text.js");
const { tr } = text;

const EXIT_SHELL_ENDED = 42;
const EXIT_TO_PLAIN_SHELL = 10;
const EXIT_FAILURE = 1;

const VERSION = (() => {
    try { return require("../package.json").version; } catch (e) { return "0.0.0"; }
})();

const MANAGE_FLAGS = ["--enable-autostart", "--disable-autostart", "--reset", "--update-geoip", "--status", "--check-update", "--update", "--help", "-h"];

const RESTORE =
    "\x1b[?2026l\x1b[0m" +
    "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l" +
    "\x1b[?1l\x1b>\x1b[0 q\x1b[?7h\x1b[?25h\x1b[?1049l";

function writeAllSync(data) {
    const buf = Buffer.from(data);
    let off = 0, tries = 0;
    while (off < buf.length && tries < 1000) {
        try {
            off += fs.writeSync(1, buf, off);
        } catch (e) {
            if (e.code !== "EAGAIN") return;
            tries++;
        }
    }
}

class App {
    constructor(args) {
        const { loadConfig, loadState } = require("./state.js");
        const { loadTheme } = require("./theme.js");
        const { fromEnv } = require("./caps.js");
        const { SysInfo } = require("./sysinfo.js");
        const { Screen } = require("./screen.js");
        const geo = require("./geo.js");

        this.config = loadConfig();
        if (args.includes("--braille")) this.config.glyphs = "braille";
        if (args.includes("--blocks")) this.config.glyphs = "blocks";
        if (args.includes("--ascii")) this.config.glyphs = "ascii";
        if (args.includes("--no-intro")) this.config.intro = false;
        this.state = loadState();
        this.theme = loadTheme();
        this.caps = fromEnv(process.env, this.config);
        this.sys = new SysInfo();
        this.screen = new Screen(process.stdout.columns || 80, process.stdout.rows || 24);
        this.finishing = false;
        this.ready = false;
        this.intro = null;
        this.menu = null;
        this.zoomAuto = false;
        this.zoomManual = false;
        this.dragging = false;
        this.lastActivity = Date.now();
        this.clientModes = {};
        this.cursorShown = false;
        this.cursorStyleSent = -1;
        this.renderTimer = null;
        this.renderDue = 0;
        this.lastKeyAt = 0;
        this.waitingDrain = false;
        this.title_ = "";
        this.globeLon = 0;
        this.saveMode = false;

        const clientIp = geo.clientIp(process.env);
        this.data = {
            hw: this.sys.hw,
            hostname: os.hostname(),
            uptime: this.sys.uptime(),
            load: this.sys.load(),
            cpu: this.sys.sampleCpu(),
            cpuHistory: [],
            mem: this.sys.mem(),
            net: this.sys.sampleNet(),
            netHistory: [],
            procs: [],
            procCount: 0,
            clientIp,
            clientLocal: clientIp ? geo.isLocalAddress(clientIp) : true,
            clientLoc: null,
            serverLoc: null,
            publicIp: null
        };
        this.applyTheme();
    }

    // Colors used for panels; without color support they become terminal defaults
    applyTheme() {
        if (this.caps.decorColor && this.caps.colorTier > 0) {
            this.decorTheme = this.theme;
        } else {
            const t = {};
            for (const k of Object.keys(this.theme)) t[k] = typeof this.theme[k] === "number" ? -1 : this.theme[k];
            this.decorTheme = t;
        }
    }

    userHost() {
        return `${os.userInfo().username}@${this.data.hostname}`;
    }

    title() {
        const fg = this.shell ? this.shell.foregroundName() : "";
        const sep = this.caps.glyphs === "ascii" ? " - " : " ── ";
        return `${tr("tui.terminal")}${sep}${this.userHost()}${fg ? sep + fg : ""}`;
    }

    start() {
        const { InputParser } = require("./input.js");
        const { computeLayout } = require("./hud.js");

        // Asynchronous writes, so a slow connection cannot stall input handling
        try { process.stdout._handle.setBlocking(false); } catch (e) { /* keep blocking writes */ }
        process.stdin.setRawMode(true);
        process.stdin.setEncoding("utf8");
        for (const sig of ["SIGINT", "SIGQUIT", "SIGTSTP", "SIGTTIN", "SIGTTOU"]) process.on(sig, () => {});
        process.on("SIGHUP", () => this.disconnected());
        process.on("SIGTERM", () => this.finish(EXIT_FAILURE));
        process.stdin.on("end", () => this.disconnected());
        process.stdout.on("error", () => this.disconnected());
        process.stdout.on("drain", () => {
            if (this.waitingDrain) { this.waitingDrain = false; this.scheduleRender(0); }
        });
        process.stdout.on("resize", () => {
            clearTimeout(this.resizeTimer);
            this.resizeTimer = setTimeout(() => this.onResize(), 50);
        });

        this.out("\x1b[?1049h\x1b[?7l\x1b[?2004h\x1b[?25l\x1b[2J");

        this.parser = new InputParser({ menuKey: this.config.menuKey, onEvent: ev => this.onInput(ev) });
        this.parser.expectReplies = true;
        process.stdin.on("data", d => this.parser.feed(d));

        this.layout = computeLayout(this.screen.cols, this.screen.rows, false);
        this.startShell();

        const { detect } = require("./caps.js");
        detect({
            env: process.env,
            config: this.config,
            write: s => this.out(s),
            onReply: handler => { this.replyHandler = handler; }
        }).then(caps => {
            this.caps = caps;
            this.applyTheme();
            if (caps.querySkipped === false && (caps.rtt === null || caps.rtt > 150)) this.saveMode = true;
            // Late replies are still swallowed for a second
            setTimeout(() => { this.parser.expectReplies = false; }, 1000);
            this.beginIntro();
            this.screen.invalidate();
            this.frame();
            this.signalReady();
        });

        this.startTimers();
    }

    startShell() {
        const { ShellPane } = require("./shell.js");
        const s = this.layout.shell;
        this.shell = new ShellPane({
            cols: s.w, rows: s.h,
            theme: this.theme,
            config: this.config,
            onUpdate: () => {
                this.lastActivity = Date.now();
                // Echo of what was just typed is drawn at once; other output is batched
                this.scheduleRender(Date.now() - this.lastKeyAt < 150 ? 0 : 16);
            },
            onExit: ({ byUs }) => {
                if (this.finishing) return;
                if (byUs) this.finish(EXIT_TO_PLAIN_SHELL);
                else this.finish(this.ready ? EXIT_SHELL_ENDED : EXIT_FAILURE);
            },
            onAltScreen: alt => this.onAltScreen(alt),
            onTitle: () => {},
            onBell: () => this.out("\x07"),
            onClipboard: (target, b64) => this.out(`\x1b]52;${target};${b64}\x07`)
        });
    }

    // Tells the login hook's watchdog that the shell is running and input is relayed
    signalReady() {
        if (this.ready) return;
        this.ready = true;
        const file = process.env.EXDEXEX_TUI_READY;
        if (file) {
            try { fs.writeFileSync(file, String(process.pid)); } catch (e) { /* watchdog will fall back */ }
        }
    }

    beginIntro() {
        const { Intro } = require("./intro.js");
        const { saveState } = require("./state.js");
        const now = Date.now();
        const st = this.state;
        let kind = "lock";
        if (!this.config.intro || this.saveMode || this.layout.mode === "zoom") kind = null;
        else if (st.lastLogin && now - st.lastLogin < 5 * 60 * 1000) kind = null;
        else if (st.version !== VERSION || !st.lastFullIntro || now - st.lastFullIntro > 24 * 3600 * 1000) kind = "full";
        const { LOGO_W } = require("./intro.js");
        const c = this.caps;
        const imageOk = kind === "full" && !c.inMultiplexer && (c.kitty || c.iterm2 || (c.sixel && c.cellSize)) &&
            this.screen.cols >= LOGO_W + 4 && this.screen.rows >= 10;
        if (kind) this.intro = new Intro(kind, imageOk);
        this.logoImage = imageOk ? "pending" : null;
        const next = Object.assign({}, st, { lastLogin: now, version: VERSION });
        if (kind === "full") next.lastFullIntro = now;
        saveState(next);
    }

    endIntro() {
        if (!this.intro) return;
        this.intro = null;
        this.updateLogoImage();
        this.scheduleRender(0);
    }

    startTimers() {
        this.timers = [];
        this.timers.push(setInterval(() => {
            const d = this.data;
            d.cpu = this.sys.sampleCpu();
            d.cpuHistory.push(d.cpu.total / 100);
            if (d.cpuHistory.length > 200) d.cpuHistory.shift();
            d.mem = this.sys.mem();
            d.load = this.sys.load();
            d.uptime = this.sys.uptime();
            d.net = this.sys.sampleNet();
            const peak = Math.max(1, ...d.netHistory.map(v => v.raw || 0), d.net.up + d.net.down);
            d.netHistory.push({ raw: d.net.up + d.net.down });
            if (d.netHistory.length > 200) d.netHistory.shift();
            d.netHistoryScaled = d.netHistory.map(v => v.raw / peak);
            this.scheduleRender(0, true);
        }, 1000));
        const scan = () => this.sys.scanProcesses(15).then(p => {
            this.data.procs = p;
            this.data.procCount = this.sys.procCount;
        });
        scan();
        this.timers.push(setInterval(scan, 3000));
        // Globe turns (7.5 degrees/s, 2.5 frames/s) only while nothing happens in the shell
        this.timers.push(setInterval(() => {
            if (this.saveMode || this.menu) return;
            if (Date.now() - this.lastActivity < 2000 && !this.intro) return;
            this.globeLon -= 3;
            this.scheduleRender(0, true);
        }, 400));
        // Intro animation frames
        this.timers.push(setInterval(() => {
            if (this.intro) {
                if (this.intro.done()) this.endIntro();
                else this.scheduleRender(0);
            }
        }, 50));
        setTimeout(() => this.locate(), 100);
    }

    async locate() {
        const geo = require("./geo.js");
        const { saveState } = require("./state.js");
        const d = this.data;
        let serverIp = null;
        if (this.config.serverLocation && typeof this.config.serverLocation.latitude === "number") {
            d.serverLoc = Object.assign({ city: this.config.serverLocation.label || "", country: "" }, this.config.serverLocation);
        } else if (this.state.serverGeo && Date.now() - this.state.serverGeo.at < 24 * 3600 * 1000) {
            d.serverLoc = this.state.serverGeo.loc;
            d.publicIp = this.state.serverGeo.ip;
        } else if (this.config.externalIpLookup) {
            serverIp = await geo.externalIp();
            d.publicIp = serverIp;
        }
        const found = await geo.lookup([d.clientIp, serverIp].filter(Boolean));
        if (d.clientIp && found[d.clientIp]) d.clientLoc = found[d.clientIp];
        if (serverIp && found[serverIp]) {
            d.serverLoc = found[serverIp];
            const { loadState } = require("./state.js");
            saveState(Object.assign(loadState(), { serverGeo: { ip: serverIp, loc: d.serverLoc, at: Date.now() } }));
        }
        // Face the client when the panels come up
        if (d.clientLoc) this.globeLon = d.clientLoc.longitude + 25;
        else if (d.serverLoc) this.globeLon = d.serverLoc.longitude;
        this.scheduleRender(0, true);
    }

    onResize() {
        const { computeLayout } = require("./hud.js");
        this.screen.resize(process.stdout.columns || 80, process.stdout.rows || 24);
        this.relayout(computeLayout);
    }

    relayout(computeLayout = require("./hud.js").computeLayout) {
        this.layout = computeLayout(this.screen.cols, this.screen.rows, this.zoomAuto || this.zoomManual);
        const s = this.layout.shell;
        this.shell.resize(Math.max(2, s.w), Math.max(1, s.h));
        this.scheduleRender(0);
    }

    // Full-screen programs (vim, htop, less) get the whole terminal at once
    onAltScreen(alt) {
        clearTimeout(this.altTimer);
        if (alt) {
            if (!this.zoomAuto) { this.zoomAuto = true; this.relayout(); }
        } else {
            // Wait a moment so programs that switch back and forth do not shake the layout
            this.altTimer = setTimeout(() => {
                if (!this.shell.altScreen && this.zoomAuto) { this.zoomAuto = false; this.relayout(); }
            }, 50);
        }
    }

    onInput(ev) {
        if (ev.type === "reply") {
            if (this.replyHandler) this.replyHandler(ev.data);
            return;
        }
        if (this.finishing) return;
        this.lastActivity = Date.now();
        this.lastKeyAt = Date.now();

        if (this.intro && ev.type !== "mouse") {
            this.endIntro();
            if (ev.type === "escape") return;        // Escape only ends the intro
        }
        if (this.menu) return this.menuInput(ev);

        switch (ev.type) {
            case "key": this.shell.write(ev.data); break;
            case "escape": this.shell.write("\x1b"); break;
            case "paste": this.shell.paste(ev.data); break;
            case "menu": this.openMenu(); break;
            case "mouse": this.mouseInput(ev); break;
        }
    }

    mouseInput(ev) {
        const s = this.layout.shell;
        const x = ev.x - s.x, y = ev.y - s.y;
        const inside = x >= 0 && y >= 0 && x < s.w && y < s.h;
        const motion = (ev.button & 32) !== 0;
        if (!inside && !this.dragging) return;
        if (!motion && !ev.release && inside) this.dragging = true;
        this.shell.mouse(ev, x, y);
        if (ev.release) this.dragging = false;
    }

    openMenu() {
        this.menu = { index: 0, confirm: false };
        this.scheduleRender(0);
    }

    menuItems() {
        const zoomed = this.zoomManual;
        return [
            { label: zoomed ? tr("tui.menu.showPanels") : tr("tui.menu.zoom"), run: () => { this.zoomManual = !zoomed; this.relayout(); } },
            { label: tr("tui.menu.glyphs", { glyphs: this.caps.glyphs }), run: () => {
                const order = ["braille", "blocks", "ascii"];
                this.caps.glyphs = order[(order.indexOf(this.caps.glyphs) + 1) % order.length];
                this.screen.invalidate();
            }, keep: true },
            { label: tr("tui.menu.exit"), run: () => {
                if (this.shell.busy() && !this.menu.confirm) { this.menu.confirm = true; return "keep"; }
                this.shell.kill("SIGHUP");
                setTimeout(() => this.finish(EXIT_TO_PLAIN_SHELL), 1500);
            } },
            { label: tr("tui.menu.close"), run: () => {} }
        ];
    }

    menuInput(ev) {
        const items = this.menuItems();
        const m = this.menu;
        const choose = i => {
            const r = items[i].run();
            if (r !== "keep" && !items[i].keep) this.menu = null;
            this.scheduleRender(0);
        };
        if (ev.type === "escape" || ev.type === "menu") { this.menu = null; this.scheduleRender(0); return; }
        if (ev.type !== "key") return;
        const k = ev.data;
        if (m.confirm) {
            if (k === "y" || k === "Y") choose(2);
            else { m.confirm = false; this.scheduleRender(0); }
            return;
        }
        if (k === "\x1b[A" || k === "\x1bOA" || k === "k") m.index = (m.index + items.length - 1) % items.length;
        else if (k === "\x1b[B" || k === "\x1bOB" || k === "j") m.index = (m.index + 1) % items.length;
        else if (k === "\r" || k === " ") return choose(m.index);
        else if (/^[1-4]$/.test(k)) return choose(Number(k) - 1);
        else if (k === "q") { this.menu = null; }
        this.scheduleRender(0);
    }

    drawMenu(screen) {
        const { box } = require("./hud.js");
        const { A, Screen } = require("./screen.js");
        const t = this.decorTheme;
        const items = this.menuItems();
        const confirm = tr("tui.menu.confirmExit");
        const widest = Math.max(...items.map(it => Screen.textWidth(it.label) + 3), this.menu.confirm ? Screen.textWidth(confirm) : 0);
        const w = Math.min(screen.cols, Math.max(46, widest + 4)), h = items.length + 4 + (this.menu.confirm ? 2 : 0);
        const r = { x: Math.floor((screen.cols - w) / 2), y: Math.floor((screen.rows - h) / 2), w, h };
        screen.fill(r.x, r.y, r.w, r.h, { fg: t.fg, bg: t.bg });
        box(screen, r, tr("tui.menu.title"), t.accent, t.bg, this.caps.glyphs, t.bright);
        items.forEach((it, i) => {
            const sel = i === this.menu.index;
            screen.text(r.x + 2, r.y + 2 + i, `${i + 1}  ${it.label}`, sel ? { fg: t.bg, bg: t.accent, at: A.BOLD } : { fg: t.fg, bg: t.bg }, w - 4);
        });
        if (this.menu.confirm) {
            screen.text(r.x + 2, r.y + 3 + items.length, confirm, { fg: t.alert, bg: t.bg, at: A.BOLD }, w - 4);
        }
    }

    drawShell(screen) {
        const s = this.layout.shell;
        const t = this.decorTheme;
        this.shell.renderInto(screen, s.x, s.y, s.w, s.h, t.fg, t.bg);
    }

    // Composes and sends one frame
    frame() {
        this.renderTimer = null;
        if (this.finishing) return;
        if (this.waitingDrain) return;
        const hud = require("./hud.js");
        const screen = this.screen;
        const t = this.decorTheme;
        const L = this.layout;
        const glyphs = this.caps.glyphs;

        let reveal = { panels: 1, arc: 1 };
        this.updateLogoImage();
        if (this.intro) {
            const r = this.intro.draw(screen, this);
            if (r === null) return this.flush(false);
            reveal = r;
        }

        screen.fill(0, 0, screen.cols, screen.rows, { fg: t.fg, bg: t.bg });
        if (L.center) hud.box(screen, L.center, this.title(), t.accent, t.bg, glyphs, t.bright);
        this.drawShell(screen);
        const globe = {
            lon0: this.globeLon,
            lat0: 18,
            client: this.data.clientLoc,
            server: this.data.serverLoc,
            arcProgress: reveal.arc,
            pulse: Math.floor(Date.now() / 500) % 2 === 0
        };
        const d = Object.assign({}, this.data, { netHistory: this.data.netHistoryScaled || [] });
        if (L.left) hud.drawLeft(screen, L.left, d, t, glyphs, reveal.panels);
        if (L.right) hud.drawRight(screen, L.right, d, t, glyphs, globe, reveal.panels, L.mode === "two");
        if (L.summary !== undefined) hud.drawSummary(screen, L.summary, screen.cols, d, t);
        if (L.hint !== undefined) hud.drawHint(screen, L.hint, screen.cols, tr("tui.hint", { key: this.config.menuKey }), t);
        if (this.menu) this.drawMenu(screen);
        this.flush(!this.menu && !this.intro);
    }

    // Logo image of the intro: sent once when the logo phase starts, removed after it
    updateLogoImage() {
        const inLogo = this.intro && this.intro.useImage && this.intro.phase() === "logo";
        if (this.logoImage === "pending" && inLogo) {
            this.logoImage = "shown";
            this.pendingImage = true;
        } else if (this.logoImage === "shown" && !inLogo) {
            this.logoImage = "done";
            this.out(require("./logo-image.js").clearLogo(this.caps));
            this.screen.invalidate();       // repaint the cells under the image
        }
    }

    imageSequence() {
        if (!this.pendingImage) return "";
        this.pendingImage = false;
        const { Intro, LOGO } = require("./intro.js");
        const o = Intro.logoOrigin(this.screen.cols, this.screen.rows);
        const seq = require("./logo-image.js").encodeLogo(LOGO, this.theme, this.caps);
        return seq ? `\x1b[${o.y + 1};${o.x}H${seq}` : "";
    }

    flush(showCursor) {
        let out = this.cursorShown ? "\x1b[?25l" : "";
        this.cursorShown = false;
        out += this.syncClientModes();
        out += this.screen.render(this.caps.colorTier);
        out += this.imageSequence();
        if (showCursor) {
            const c = this.shell.cursor();
            const s = this.layout.shell;
            if (c.visible && c.x < s.w && c.y < s.h) {
                if (c.style !== this.cursorStyleSent) { out += `\x1b[${c.style} q`; this.cursorStyleSent = c.style; }
                out += `\x1b[${s.y + c.y + 1};${s.x + c.x + 1}H\x1b[?25h`;
                this.cursorShown = true;
            }
        }
        if (!out) return;
        if (this.caps.sync) out = "\x1b[?2026h" + out + "\x1b[?2026l";
        this.out(out);
    }

    // Mirrors the shell's key and mouse modes to the client, so its input bytes already
    // have the form the program inside expects
    syncClientModes() {
        const m = this.shell.modes;
        const want = {
            ckm: m.applicationCursorKeysMode,
            kpam: m.applicationKeypadMode,
            mouse: this.menu ? "none" : m.mouseTrackingMode
        };
        let out = "";
        const have = this.clientModes;
        if (want.ckm !== have.ckm) out += want.ckm ? "\x1b[?1h" : "\x1b[?1l";
        if (want.kpam !== have.kpam) out += want.kpam ? "\x1b=" : "\x1b>";
        if (want.mouse !== have.mouse) {
            out += "\x1b[?1000l\x1b[?1002l\x1b[?1003l";
            const on = { x10: "1000", vt200: "1000", drag: "1002", any: "1003" }[want.mouse];
            out += on ? `\x1b[?${on}h\x1b[?1006h` : "\x1b[?1006l";
            this.parser.mouseX10 = Boolean(on);
        }
        this.clientModes = want;
        return out;
    }

    // Decoration-only frames are dropped while output is backed up
    scheduleRender(delay = 16, decorOnly = false) {
        if (decorOnly && process.stdout.writableNeedDrain) return;
        const due = Date.now() + delay;
        if (this.renderTimer) {
            if (due >= this.renderDue) return;
            clearTimeout(this.renderTimer);     // an earlier frame is needed
        }
        this.renderDue = due;
        this.renderTimer = setTimeout(() => this.frame(), delay);
    }

    out(s) {
        if (!s || this.finishing && s !== RESTORE) return;
        const ok = process.stdout.write(s);
        if (!ok) this.waitingDrain = true;
    }

    disconnected() {
        if (this.shell) this.shell.kill("SIGHUP");
        this.finish(EXIT_FAILURE, true);
    }

    finish(code, lostConnection = false) {
        if (this.finishing) return;
        this.finishing = true;
        for (const t of this.timers || []) clearInterval(t);
        if (this.shell && code !== EXIT_SHELL_ENDED && code !== EXIT_TO_PLAIN_SHELL) this.shell.kill("SIGHUP");
        if (!lostConnection) {
            try { process.stdout._handle.setBlocking(true); } catch (e) { /* ignore */ }
            if (this.logoImage === "shown") writeAllSync(require("./logo-image.js").clearLogo(this.caps));
            writeAllSync(RESTORE);
        }
        try { process.stdin.setRawMode(false); } catch (e) { /* not a TTY anymore */ }
        process.exit(code);
    }
}

// Asks the terminal for its name (XTVERSION) before anything is drawn. exDEXex answers
// "exDEXex(version)". The device attributes query after it is answered by every terminal,
// so a terminal without XTVERSION does not make this wait for the whole time limit.
function insideExdexex() {
    const { NO_QUERY_TERMS, QUERY_TIMEOUT_MS } = require("./caps.js");
    if (NO_QUERY_TERMS.test(process.env.TERM || "")) return Promise.resolve(false);
    return new Promise(resolve => {
        let got = "";
        const done = result => {
            clearTimeout(timer);
            process.stdin.removeListener("data", onData);
            process.stdin.pause();
            try { process.stdin.setRawMode(false); } catch (e) { /* not a TTY */ }
            resolve(result);
        };
        // Stops at the device attributes reply, which comes last: replies left unread would
        // reach the shell as typed input
        const onData = d => {
            got += d;
            if (/\x1b\[\?[\d;]*c/.test(got)) done(/\x1bP>\|exDEXex\(/.test(got));
        };
        const timer = setTimeout(() => done(/\x1bP>\|exDEXex\(/.test(got)), QUERY_TIMEOUT_MS);
        process.stdin.setRawMode(true);
        process.stdin.setEncoding("utf8");
        process.stdin.on("data", onData);
        process.stdin.resume();
        process.stdout.write("\x1b[>0q\x1b[c");
    });
}

async function main() {
    const args = process.argv.slice(2);
    if (args.includes("--version")) {
        process.stdout.write(VERSION + "\n");
        return 0;
    }
    text.setup(process.env, require("./state.js").loadConfig());
    if (args.some(a => MANAGE_FLAGS.includes(a))) {
        return require("./manage.js").run(args, VERSION);
    }
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        process.stderr.write(tr("tui.error.noTty") + "\n");
        return 2;
    }
    if (process.env.EXDEXEX_TUI_ACTIVE) {
        process.stderr.write(tr("tui.error.running") + "\n");
        return 2;
    }
    // Started by the login hook inside exDEXex: its window already shows the interface
    if (process.env.EXDEXEX_TUI_READY && await insideExdexex()) return 0;
    const app = new App(args);
    process.on("uncaughtException", e => {
        try { fs.appendFileSync(path.join(require("./state.js").configDir(), "tui-error.log"), `${new Date().toISOString()} ${e.stack || e}\n`); } catch (err) { /* ignore */ }
        app.finish(EXIT_FAILURE);
    });
    app.start();
    return null;
}

main().then(code => {
    if (code !== null && code !== undefined) process.exitCode = code;
});
