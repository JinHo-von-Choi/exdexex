// Terminal sessions of the main process. Each session keeps running while the window
// reloads; the renderer attaches to it through a MessagePort.
//
// Port messages, main -> renderer:
//   { type: "snapshot", data }        screen state to draw first (see below)
//   { type: "data", data }            shell output (Uint8Array)
//   { type: "cwd", cwd, fallback }    working directory changed (fallback: tracking unavailable)
//   { type: "process", name }         foreground program changed
//   { type: "connection", state, generation }   SSH connection (see ssh-provider.js)
//   { type: "exit", code, signal }    the shell ended
// renderer -> main:
//   { type: "input", data }           keystrokes or pasted text (string)
//   { type: "resize", cols, rows }
//   { type: "ack", bytes }            output bytes the renderer has finished drawing
//
// Flow control: while the window or the headless screen is more than HIGH_WATER bytes
// behind, the shell is paused, and it resumes below LOW_WATER. A command that prints
// millions of lines then runs at the speed the screen can draw, and the UI stays usable.
//
// Every session also feeds its output to a headless terminal. On attach, the serialized
// screen (alternate screen, cursor, colors, the last 1,000 lines) is sent first, so a
// reloaded window shows the same screen, even while a full-screen program runs.
const { MessageChannelMain } = require("electron");
const { randomUUID } = require("crypto");
const { Terminal: Headless } = require("@xterm/headless");
const { SerializeAddon } = require("@xterm/addon-serialize");
const { LocalPty } = require("./local-pty.js");

const SCROLLBACK = 1000;
const HIGH_WATER = 1024 * 1024;
const LOW_WATER = 256 * 1024;

class SessionManager {
    constructor() {
        this.sessions = new Map();
        this.onexit = () => {};
    }

    // opts: { shell, args, cwd, env }
    createLocal(opts) {
        return this._create("local", {}, size => new LocalPty({ shell: opts.shell, args: opts.args, cwd: opts.cwd, env: opts.env, cols: size.cols, rows: size.rows }));
    }

    // opts: { profile, pool, t, wait } (see ssh-provider.js)
    createSsh(opts) {
        const { SshShell } = require("./ssh-provider.js");
        return this._create("ssh", { hostId: opts.profile.id, label: opts.profile.label || opts.profile.hostname, hostname: opts.profile.hostname },
            size => new SshShell({ profile: opts.profile, pool: opts.pool, t: opts.t, wait: opts.wait, multiplexer: this._multiplexer(opts.profile), cols: size.cols, rows: size.rows }));
    }

    // tmux or zellij session for a new pane of a host: the configured name, and with several
    // panes of the host open, "name-2", "name-3"... so each pane has its own
    _multiplexer(profile) {
        if (!profile.multiplexer) return null;
        const taken = new Set([...this.sessions.values()].filter(s => s.meta.hostId === profile.id && s.provider.multiplexer).map(s => s.provider.multiplexer.name));
        let name = profile.multiplexerSession;
        for (let i = 2; taken.has(name); i++) name = `${profile.multiplexerSession}-${i}`;
        return { kind: profile.multiplexer, name };
    }

    _create(kind, meta, makeProvider) {
        const id = randomUUID();
        const cols = 80, rows = 24;
        const screen = new Headless({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
        const serializer = new SerializeAddon();
        screen.loadAddon(serializer);

        const provider = makeProvider({ cols, rows });
        const session = {
            id, kind, meta, provider, screen, serializer, port: null,
            cwd: null, fallbackCwd: null, processName: null, connection: null, generation: 0,
            unacked: 0, screenPending: 0, paused: false, outBuf: [], outTimer: null
        };
        this.sessions.set(id, session);

        provider.on("data", data => {
            const bytes = Buffer.from(data, "utf8");
            session.screenPending += bytes.length;
            screen.write(bytes, () => {
                session.screenPending -= bytes.length;
                this._flow(session);
            });
            if (session.port) {
                // Chunks that arrive in the same turn of the event loop go out as one message
                session.outBuf.push(bytes);
                session.unacked += bytes.length;
                if (!session.outTimer) session.outTimer = setImmediate(() => this._flush(session));
            }
            this._flow(session);
        });
        // OSC 7 (ESC ] 7 ; file://host/path): the shell reports its working directory.
        // Shells set up for it (and SSH servers, where there is no other way) take
        // precedence over the local process lookup.
        screen.parser.registerOscHandler(7, data => {
            const m = /^file:\/\/[^/]*(\/.*)$/.exec(data);
            if (!m) return true;
            let cwd;
            try { cwd = decodeURIComponent(m[1]); } catch (e) { return true; }
            // A path with control characters could hide or forge text where it is shown
            if (/[\x00-\x1f\x7f-\x9f]/.test(cwd)) return true;
            session.osc7 = true;
            if (cwd !== session.cwd) {
                session.cwd = cwd;
                this._send(session, { type: "cwd", cwd });
            }
            return true;
        });
        provider.on("cwd", cwd => {
            if (session.osc7) return;
            session.cwd = cwd;
            this._send(session, { type: "cwd", cwd });
        });
        provider.on("fallback-cwd", cwd => {
            session.fallbackCwd = cwd;
            this._send(session, { type: "cwd", cwd, fallback: true });
        });
        provider.on("process", name => {
            session.processName = String(name).replace(/[\x00-\x1f\x7f-\x9f]/g, "");
            this._send(session, { type: "process", name: session.processName });
        });
        // SSH: state of the connection; generation grows with every new connection
        provider.on("connection", state => {
            if (state === "connected") session.generation++;
            // A full-screen program of the lost connection leaves the alternate screen. Only
            // then: the sequence also moves the cursor to where it was saved.
            if (state === "lost" && session.connection === "connected" && screen.buffer.active.type === "alternate") provider.emit("data", "\x1b[?1049l");
            session.connection = state;
            this._send(session, { type: "connection", state, generation: session.generation });
        });
        provider.on("exit", (code, signal) => {
            this._send(session, { type: "exit", code, signal });
            this._dispose(session, 500);
            this.onexit(session, code, signal);
        });
        return session;
    }

    get(id) {
        return this.sessions.get(id);
    }

    list() {
        return [...this.sessions.values()].map(s => ({ id: s.id, kind: s.kind, cwd: s.cwd, meta: s.meta }));
    }

    // Gives `webContents` a fresh port for the session. The previous port, if any, is
    // closed: after a reload it belongs to a page that no longer exists.
    attach(id, webContents) {
        const session = this.sessions.get(id);
        if (!session) return false;
        if (session.port) session.port.close();
        // Output not yet drawn by the old page is part of the snapshot
        this._dropOutput(session);

        const { port1, port2 } = new MessageChannelMain();
        session.port = port1;
        port1.on("message", e => this._onMessage(session, e.data));
        port1.on("close", () => {
            if (session.port !== port1) return;
            session.port = null;
            this._dropOutput(session);
            this._flow(session);
        });
        port1.start();

        // Wait for pending output to reach the headless screen before taking the snapshot
        session.screen.write("", () => {
            if (session.port !== port1) return;
            webContents.postMessage("session-port", { id }, [port2]);
            port1.postMessage({ type: "snapshot", data: session.serializer.serialize({ scrollback: SCROLLBACK }) });
            if (session.fallbackCwd) port1.postMessage({ type: "cwd", cwd: session.fallbackCwd, fallback: true });
            else if (session.cwd) port1.postMessage({ type: "cwd", cwd: session.cwd });
            if (session.connection) port1.postMessage({ type: "connection", state: session.connection, generation: session.generation });
            if (session.processName !== null) port1.postMessage({ type: "process", name: session.processName });
        });
        return true;
    }

    _onMessage(session, msg) {
        if (!msg || typeof msg !== "object") return;
        switch (msg.type) {
            case "input":
                if (typeof msg.data === "string" && msg.data) session.provider.write(msg.data);
                break;
            case "ack": {
                const bytes = Number(msg.bytes);
                if (bytes > 0) {
                    session.unacked = Math.max(0, session.unacked - bytes);
                    this._flow(session);
                }
                break;
            }
            case "resize": {
                const cols = Math.floor(Number(msg.cols)), rows = Math.floor(Number(msg.rows));
                if (!(cols >= 1 && cols <= 1000 && rows >= 1 && rows <= 1000)) return;
                session.provider.resize(cols, rows);
                session.screen.resize(cols, rows);
                break;
            }
            default:
                return;
        }
    }

    _send(session, msg) {
        // Keep the order with buffered output
        if (session.outBuf.length) this._flush(session);
        if (session.port) session.port.postMessage(msg);
    }

    _flush(session) {
        clearImmediate(session.outTimer);
        session.outTimer = null;
        if (!session.outBuf.length) return;
        const data = session.outBuf.length === 1 ? session.outBuf[0] : Buffer.concat(session.outBuf);
        session.outBuf = [];
        if (session.port) session.port.postMessage({ type: "data", data });
    }

    _dropOutput(session) {
        clearImmediate(session.outTimer);
        session.outTimer = null;
        session.outBuf = [];
        session.unacked = 0;
    }

    _flow(session) {
        const behind = Math.max(session.unacked, session.screenPending);
        if (!session.paused && behind > HIGH_WATER) {
            session.paused = true;
            session.provider.pause();
        } else if (session.paused && behind < LOW_WATER) {
            session.paused = false;
            session.provider.resume();
        }
    }

    // closeDelay lets a last message (the exit notice) reach the renderer before the
    // port closes
    _dispose(session, closeDelay = 0) {
        this.sessions.delete(session.id);
        if (session.outBuf.length) this._flush(session);
        this._dropOutput(session);
        const port = session.port;
        session.port = null;
        if (port) setTimeout(() => port.close(), closeDelay);
        session.provider.close();
        session.screen.dispose();
    }

    close(id) {
        const session = this.sessions.get(id);
        if (session) this._dispose(session);
    }

    closeAll() {
        for (const session of [...this.sessions.values()]) this._dispose(session);
    }
}

module.exports = { SessionManager };
