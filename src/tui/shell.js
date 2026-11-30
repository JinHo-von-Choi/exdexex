// The real shell in the middle of the screen: a PTY whose output is parsed by a
// headless xterm and composited into the screen cells.
const os = require("os");
const pty = require("node-pty");
const { Terminal } = require("@xterm/headless");
const { Unicode11Addon } = require("@xterm/addon-unicode11");
const { PALETTE, A } = require("./screen.js");
const { SysInfo } = require("./sysinfo.js");

// Pause the PTY while this much output waits to be parsed, resume below LOW
const HIGH_WATER = 128 * 1024;
const LOW_WATER = 32 * 1024;

function hex2(n) {
    const h = n.toString(16).padStart(2, "0");
    return h + h;
}
function oscColor(rgb) {
    return `rgb:${hex2((rgb >> 16) & 255)}/${hex2((rgb >> 8) & 255)}/${hex2(rgb & 255)}`;
}

function userShell() {
    if (process.env.SHELL) return process.env.SHELL;
    try {
        return os.userInfo().shell || "/bin/sh";
    } catch (e) {
        return "/bin/sh";
    }
}

class ShellPane {
    constructor({ cols, rows, theme, config, onUpdate, onExit, onAltScreen, onTitle, onBell, onClipboard }) {
        this.cols = cols;
        this.rows = rows;
        this.theme = theme;
        this.config = config;
        this.onUpdate = onUpdate;
        this.onExit = onExit;
        this.cursorVisible = true;
        this.cursorStyle = 0;
        this.sgrMouse = false;
        this.pending = 0;
        this.paused = false;
        this.killedByUs = false;
        this.exited = false;

        this.term = new Terminal({ cols, rows, scrollback: 1000, allowProposedApi: true });
        this.term.loadAddon(new Unicode11Addon());
        this.term.unicode.activeVersion = "11";

        // Replies to the shell's own terminal queries (DA, DSR, ...) go back to the shell
        this.term.onData(data => this.write(data));
        this.term.onTitleChange(title => onTitle && onTitle(title));
        this.term.onBell(() => onBell && onBell());
        this.term.buffer.onBufferChange(buf => onAltScreen && onAltScreen(buf.type === "alternate"));

        const p = this.term.parser;
        // Handlers receive the parameters as a plain array in this xterm version
        const list = params => Array.isArray(params) ? params : params.toArray();
        const privateModes = on => params => {
            for (const v of list(params)) {
                const n = Array.isArray(v) ? v[0] : v;
                if (n === 25) this.cursorVisible = on;
                if (n === 1006) this.sgrMouse = on;
            }
            return false;   // let xterm apply the mode too
        };
        p.registerCsiHandler({ prefix: "?", final: "h" }, privateModes(true));
        p.registerCsiHandler({ prefix: "?", final: "l" }, privateModes(false));
        p.registerCsiHandler({ intermediates: " ", final: "q" }, params => {
            const v = list(params)[0];
            this.cursorStyle = Number(Array.isArray(v) ? v[0] : v) || 0;
            return false;
        });
        // Color queries (OSC 10/11/12) are answered with the theme colors
        const colorQuery = (code, rgb) => data => {
            if (data === "?") this.write(`\x1b]${code};${oscColor(rgb)}\x1b\\`);
            return true;
        };
        p.registerOscHandler(10, colorQuery(10, theme.fg));
        p.registerOscHandler(11, colorQuery(11, theme.bg));
        p.registerOscHandler(12, colorQuery(12, theme.accent));
        // Clipboard writes reach the client only when enabled; clipboard reads are never answered
        p.registerOscHandler(52, data => {
            const m = /^([a-z]*);(.*)$/s.exec(data);
            if (m && m[2] !== "?" && config.osc52 && m[2].length <= config.osc52MaxBytes && /^[A-Za-z0-9+/=]*$/.test(m[2])) {
                onClipboard && onClipboard(m[1] || "c", m[2]);
            }
            return true;
        });

        const env = Object.assign({}, process.env);
        delete env.ELECTRON_RUN_AS_NODE;
        delete env.ELECTRON_NO_ASAR;
        delete env.EXDEXEX_TUI_READY;
        env.EXDEXEX_TUI_ACTIVE = "1";
        env.TERM = "xterm-256color";
        env.COLORTERM = "truecolor";

        // The login shell already read the profile files, so this one is interactive only
        this.pty = pty.spawn(userShell(), ["-i"], {
            name: "xterm-256color",
            cols, rows,
            cwd: process.cwd(),
            env
        });
        this.pid = this.pty.pid;
        this.pty.onData(data => this.receive(data));
        this.pty.onExit(({ exitCode, signal }) => {
            this.exited = true;
            this.onExit({ byUs: this.killedByUs, exitCode, signal });
        });
    }

    receive(data) {
        this.pending += data.length;
        if (!this.paused && this.pending > HIGH_WATER) {
            this.paused = true;
            this.pty.pause();
        }
        this.term.write(data, () => {
            this.pending -= data.length;
            if (this.paused && this.pending < LOW_WATER) {
                this.paused = false;
                this.pty.resume();
            }
            this.onUpdate();
        });
    }

    write(data) {
        if (!this.exited) this.pty.write(data);
    }

    paste(text) {
        if (this.term.modes.bracketedPasteMode) this.write(`\x1b[200~${text}\x1b[201~`);
        else this.write(text);
    }

    // Mouse event from the client, with coordinates relative to the shell area.
    // Returns false when the shell does not track the mouse.
    mouse(ev, x, y) {
        const mode = this.term.modes.mouseTrackingMode;
        if (mode === "none") return false;
        const motion = (ev.button & 32) !== 0;
        if (mode === "x10" && (ev.release || motion)) return true;
        if (mode === "vt200" && motion) return true;
        if (mode === "drag" && motion && (ev.button & 3) === 3) return true;
        x = Math.max(0, Math.min(this.cols - 1, x));
        y = Math.max(0, Math.min(this.rows - 1, y));
        if (this.sgrMouse) {
            this.write(`\x1b[<${ev.button};${x + 1};${y + 1}${ev.release ? "m" : "M"}`);
        } else {
            const code = ev.release ? ((ev.button & ~3) | 3) : ev.button;
            this.write("\x1b[M" + String.fromCharCode(32 + code, 33 + Math.min(x, 222), 33 + Math.min(y, 222)));
        }
        return true;
    }

    get modes() {
        return this.term.modes;
    }

    get altScreen() {
        return this.term.buffer.active.type === "alternate";
    }

    resize(cols, rows) {
        if (cols === this.cols && rows === this.rows) return;
        this.cols = cols;
        this.rows = rows;
        this.term.resize(cols, rows);
        if (!this.exited) {
            try { this.pty.resize(cols, rows); } catch (e) { /* shell just exited */ }
        }
    }

    // Copies the visible shell screen into screen cells at (x0, y0)
    renderInto(screen, x0, y0, w, h, defaultFg, defaultBg) {
        const buf = this.term.buffer.active;
        const cell = buf.getNullCell();
        for (let r = 0; r < h; r++) {
            const line = buf.getLine(buf.viewportY + r);
            for (let c = 0; c < w; c++) {
                if (!line || c >= this.cols || r >= this.rows) {
                    screen.set(x0 + c, y0 + r, " ", 1, defaultFg, defaultBg, 0);
                    continue;
                }
                line.getCell(c, cell);
                const width = cell.getWidth();
                if (width === 0) continue;
                const fg = cell.isFgDefault() ? defaultFg : cell.isFgRGB() ? cell.getFgColor() : PALETTE + cell.getFgColor();
                const bg = cell.isBgDefault() ? defaultBg : cell.isBgRGB() ? cell.getBgColor() : PALETTE + cell.getBgColor();
                let at = 0;
                if (cell.isBold()) at |= A.BOLD;
                if (cell.isDim()) at |= A.DIM;
                if (cell.isItalic()) at |= A.ITALIC;
                if (cell.isUnderline()) at |= A.UNDERLINE;
                if (cell.isInverse()) at |= A.INVERSE;
                if (cell.isInvisible()) at |= A.INVISIBLE;
                if (cell.isStrikethrough()) at |= A.STRIKE;
                screen.set(x0 + c, y0 + r, cell.getChars() || " ", width, fg, bg, at);
            }
        }
    }

    cursor() {
        const buf = this.term.buffer.active;
        return { x: buf.cursorX, y: buf.cursorY, visible: this.cursorVisible, style: this.cursorStyle };
    }

    foregroundName() {
        return this.exited ? "" : SysInfo.foregroundName(this.pid);
    }

    // True while a program other than the shell runs in the foreground
    busy() {
        const name = this.foregroundName();
        const shellName = userShell().split("/").pop();
        return Boolean(name) && name !== shellName;
    }

    // One SIGHUP to the shell, like a terminal hangup: the shell passes it on to its jobs.
    // A second signal (e.g. also to the process group) can kill the shell before it does.
    kill(signal = "SIGHUP") {
        if (this.exited || this.killedByUs) return;
        this.killedByUs = true;
        try { this.pty.kill(signal); } catch (e) { /* already gone */ }
    }
}

module.exports = { ShellPane };
