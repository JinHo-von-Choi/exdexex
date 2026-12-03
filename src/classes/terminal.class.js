// A terminal tab in the window. The shell runs in the main process as a session (see
// main/sessions/session-manager.js); output and input travel over a MessagePort.
const { deliver } = require("../renderer/paste.js");
const { CommandBlocks } = require("../renderer/command-blocks.js");

// Memory for images in all terminals together
const IMAGE_MEMORY_MB = 128;

class Terminal {
    // Called when panes open and close
    static shareImageMemory() {
        const list = Object.values(window.term).filter(t => t && t.images);
        for (const t of list) t.images.storageLimit = Math.max(8, Math.floor(IMAGE_MEMORY_MB / list.length));
    }

    constructor(opts) {
        if (opts.role === "client") {
            if (!opts.parentId || !opts.sessionId) throw "Missing options";

            this.xTerm = require("@xterm/xterm").Terminal;
            const {FitAddon} = require("@xterm/addon-fit");
            const {WebglAddon} = require("@xterm/addon-webgl");
            const {Unicode11Addon} = require("@xterm/addon-unicode11");
            const {ImageAddon} = require("@xterm/addon-image");
            const {SearchAddon} = require("@xterm/addon-search");
            const {WebLinksAddon} = require("@xterm/addon-web-links");

            this.sessionId = opts.sessionId;
            this.paneId = opts.paneId;
            this.port = null;
            this.cwd = "";
            // SSH panes: state and count of the connection
            this.connection = null;
            this.generation = 0;
            this.oncwdchange = () => {};

            this._send = msg => {
                if (this.port) this.port.postMessage(msg);
            };
            this._sendSizeToServer = () => {
                this._send({ type: "resize", cols: this.term.cols, rows: this.term.rows });
            };

            // Support for custom color filters on the terminal - see #483
            let doCustomFilter = (window.isTermFilterValidated) ? true : false;

            // Parse & validate color filter
            if (window.isTermFilterValidated !== true && typeof window.theme.terminal.colorFilter === "object" && window.theme.terminal.colorFilter.length > 0) {
                doCustomFilter = window.theme.terminal.colorFilter.every((step, i, a) => {
                    let func = step.slice(0, step.indexOf("("));

                    switch(func) {
                        case "negate":
                        case "grayscale":
                            a[i] = {
                                func,
                                arg: []
                            };
                            return true;
                        case "lighten":
                        case "darken":
                        case "saturate":
                        case "desaturate":
                        case "whiten":
                        case "blacken":
                        case "fade":
                        case "opaquer":
                        case "rotate":
                        case "mix":
                            break;
                        default:
                            return false;
                    }

                    let arg = step.slice(step.indexOf("(")+1, step.indexOf(")"));

                    if (typeof Number(arg) === "number") {
                        a[i] = {
                            func,
                            arg: [Number(arg)]
                        };
                        window.isTermFilterValidated = true;
                        return true;
                    }

                    return false;
                });
            }

            let color = require("color");
            let colorify;
            if (doCustomFilter) {
                colorify = (base, target) => {
                    let newColor = color(base);
                    target = color(target);

                    for (let i = 0; i < window.theme.terminal.colorFilter.length; i++) {
                        if (window.theme.terminal.colorFilter[i].func === "mix") {
                            newColor = newColor[window.theme.terminal.colorFilter[i].func](target, ...window.theme.terminal.colorFilter[i].arg);
                        } else {
                            newColor = newColor[window.theme.terminal.colorFilter[i].func](...window.theme.terminal.colorFilter[i].arg);
                        }
                    }

                    return newColor.hex();
                };
            } else {
                colorify = (base, target) => {
                    return color(base).grayscale().mix(color(target), 0.3).hex();
                };
            }

            let themeColor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;

            this.term = new this.xTerm({
                allowProposedApi: true,
                cols: 80,
                rows: 24,
                cursorBlink: !window.reducedMotion(),
                screenReaderMode: window.settings.screenReaderMode === true,
                cursorStyle: window.theme.terminal.cursorStyle || "block",
                allowTransparency: window.theme.terminal.allowTransparency || false,
                fontFamily: `${window.theme.terminal.fontFamily || "Fira Mono"}, "exDEXex Hangul Mono"`,
                fontSize: window.theme.terminal.fontSize || window.settings.termFontSize || 15,
                fontWeight: window.theme.terminal.fontWeight || "normal",
                fontWeightBold: window.theme.terminal.fontWeightBold || "bold",
                letterSpacing: window.theme.terminal.letterSpacing || 0,
                lineHeight: window.theme.terminal.lineHeight || 1,
                scrollback: 1500,
                // OSC 8 links: the address is shown before anything opens
                linkHandler: { activate: (e, uri) => window.confirmLink(uri), allowNonHttpProtocols: false },
                theme: {
                    foreground: window.theme.terminal.foreground,
                    background: window.theme.terminal.background,
                    cursor: window.theme.terminal.cursor,
                    cursorAccent: window.theme.terminal.cursorAccent,
                    // Themes name it "selection" (the xterm.js 4 name)
                    selectionBackground: window.theme.terminal.selectionBackground || window.theme.terminal.selection,
                    black: window.theme.colors.black || colorify("#2e3436", themeColor),
                    red: window.theme.colors.red || colorify("#cc0000", themeColor),
                    green: window.theme.colors.green || colorify("#4e9a06", themeColor),
                    yellow: window.theme.colors.yellow || colorify("#c4a000", themeColor),
                    blue: window.theme.colors.blue || colorify("#3465a4", themeColor),
                    magenta: window.theme.colors.magenta || colorify("#75507b", themeColor),
                    cyan: window.theme.colors.cyan || colorify("#06989a", themeColor),
                    white: window.theme.colors.white || colorify("#d3d7cf", themeColor),
                    brightBlack: window.theme.colors.brightBlack || colorify("#555753", themeColor),
                    brightRed: window.theme.colors.brightRed || colorify("#ef2929", themeColor),
                    brightGreen: window.theme.colors.brightGreen || colorify("#8ae234", themeColor),
                    brightYellow: window.theme.colors.brightYellow || colorify("#fce94f", themeColor),
                    brightBlue: window.theme.colors.brightBlue || colorify("#729fcf", themeColor),
                    brightMagenta: window.theme.colors.brightMagenta || colorify("#ad7fa8", themeColor),
                    brightCyan: window.theme.colors.brightCyan || colorify("#34e2e2", themeColor),
                    brightWhite: window.theme.colors.brightWhite || colorify("#eeeeec", themeColor)
                }
            });
            let fitAddon = new FitAddon();
            this.term.loadAddon(fitAddon);
            this.term.open(document.getElementById(opts.parentId));

            // GPU rendering; without WebGL, or when the context is lost, xterm.js draws with the DOM
            try {
                const webgl = new WebglAddon();
                webgl.onContextLoss(() => webgl.dispose());
                this.term.loadAddon(webgl);
            } catch (e) {
                console.warn("Terminal: WebGL rendering unavailable, using the DOM renderer", e);
            }
            try {
                // The package publishes only its ES module build, and its "main" field names a
                // file that is not in the package
                const {LigaturesAddon} = require("@xterm/addon-ligatures/lib/addon-ligatures.mjs");
                this.term.loadAddon(new LigaturesAddon());
            } catch (e) {
                console.warn("Terminal: ligatures unavailable", e);
            }
            // Wide characters (Hangul, CJK, emoji) take two cells as in current terminals
            this.term.loadAddon(new Unicode11Addon());
            this.term.unicode.activeVersion = "11";

            // Images in the output (Sixel and the iTerm2 protocol). The memory limit is shared
            // by all panes.
            if (window.settings.inlineImages !== false) {
                try {
                    this.images = new ImageAddon({ storageLimit: IMAGE_MEMORY_MB, pixelLimit: 8 * 1024 * 1024 });
                    this.term.loadAddon(this.images);
                } catch (e) {
                    console.warn("Terminal: images unavailable", e);
                }
            }

            this.search = new SearchAddon();
            this.term.loadAddon(this.search);
            this.term.loadAddon(new WebLinksAddon((e, uri) => {
                if (/^https?:\/\//i.test(uri)) host.openExternal(uri);
            }));

            this.blocks = new CommandBlocks(this.term, {
                onChange: () => { if (window.onCommandsChanged) window.onCommandsChanged(this.paneId); },
                onMenu: (block, e) => window.openCommandMenu(this, block, e)
            });

            // XTVERSION: tells programs on the other end (exdexex-tui over SSH) that they run
            // inside exDEXex
            this.term.parser.registerCsiHandler({ prefix: ">", final: "q" }, params => {
                if (params.length > 1 || (params[0] || 0) !== 0) return false;
                this._send({ type: "input", data: `\x1bP>|exDEXex(${host.info.version})\x1b\\` });
                return true;
            });
            this.term.attachCustomKeyEventHandler(e => {
                window.keyboard.keydownHandler(e);
                return true;
            });
            // Prevent soft-keyboard on touch devices #733
            // Screen readers do not send keys to a field that is read-only.
            if (window.settings.screenReaderMode !== true) {
                document.querySelectorAll('.xterm-helper-textarea').forEach(textarea => textarea.setAttribute('readonly', 'readonly'));
            }
            if (!document.activeElement || !document.activeElement.closest(".modal_popup")) this.term.focus();

            this.resendCWD = () => {
                this.oncwdchange(this.cwd || null);
            };

            this.lastSoundFX = Date.now();
            const decoder = new TextDecoder();
            this._onOutput = data => {
                let d = Date.now();

                if (d - this.lastSoundFX > 30) {
                    if(window.passwordMode == "false")
                        window.audioManager.stdout.play();
                    this.lastSoundFX = d;
                }
                if (d - this.lastRefit > 10000) {
                    this.fit();
                }

                // See #397
                if (!window.settings.experimentalGlobeFeatures) return;
                let ips = decoder.decode(data).match(/((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)/g);
                if (ips !== null && ips.length >= 1) {
                    ips = ips.filter((val, index, self) => { return self.indexOf(val) === index; });
                    ips.forEach(ip => {
                        window.mods.globe.addTemporaryConnectedMarker(ip);
                    });
                }
            };

            // Tells the main process how much output has been drawn (flow control),
            // in steps of 64 KB so a flood of small chunks does not become a flood of acks
            this._drawn = 0;
            this._ack = bytes => {
                this._drawn += bytes;
                if (this._drawn < 65536) {
                    if (!this._ackTimer) this._ackTimer = setTimeout(() => this._ack(0), 50);
                    if (bytes > 0) return;
                }
                clearTimeout(this._ackTimer);
                this._ackTimer = null;
                if (this._drawn > 0) this._send({ type: "ack", bytes: this._drawn });
                this._drawn = 0;
            };

            this._onPortMessage = msg => {
                if (!msg || typeof msg !== "object") return;
                switch (msg.type) {
                    case "snapshot":
                        this.term.write(msg.data);
                        break;
                    case "data": {
                        const bytes = msg.data.length;
                        this.term.write(msg.data, () => this._ack(bytes));
                        this._onOutput(msg.data);
                        break;
                    }
                    case "cwd":
                        this.cwd = msg.fallback ? "FALLBACK |-- " + msg.cwd : msg.cwd;
                        this.oncwdchange(this.cwd);
                        break;
                    case "connection":
                        this.connection = msg.state;
                        this.generation = msg.generation;
                        if (this.onconnection) this.onconnection(msg);
                        break;
                    case "process":
                        if (this.onprocesschange) this.onprocesschange(msg.name);
                        break;
                    case "exit":
                        window.exdex.sessions.forget(this.sessionId);
                        if (this.port) this.port.close();
                        this.port = null;
                        if (this.onclose) this.onclose(msg);
                        break;
                    default:
                        return;
                }
            };

            // Input the user typed or pasted is also reported through opts.onUserInput (used
            // to copy it to other panes). xterm.js emits typed input and its own replies to
            // programs' queries through the same event, so typing is told apart by time: data
            // that follows a keyboard or IME event of this terminal by < 100 ms.
            this._lastUserEvent = 0;
            const markUser = () => { this._lastUserEvent = performance.now(); };
            ["keydown", "keypress", "compositionend", "input"].forEach(type => {
                // On the parent, so it runs before xterm.js handles the event on its textarea
                document.getElementById(opts.parentId).addEventListener(type, markUser, true);
            });
            const fromUser = () => performance.now() - this._lastUserEvent < 100;
            this.term.onData(data => {
                this._send({ type: "input", data });
                if (opts.onUserInput && !this._pasting && fromUser()) opts.onUserInput(data);
            });
            // Pastes of the browser (middle click, the system's paste key) take the same way
            // as the paste shortcut; xterm.js would send them unchecked
            document.getElementById(opts.parentId).addEventListener("paste", e => {
                e.preventDefault();
                e.stopImmediatePropagation();
                deliver(this.paneId, e.clipboardData ? e.clipboardData.getData("text/plain") : "");
            }, true);
            this.term.onBinary(data => this._send({ type: "input", data }));

            // The main process sends a port now and again after every UI reload
            window.exdex.sessions.attach(this.sessionId, port => {
                if (this.port) this.port.close();
                this.port = port;
                this._drawn = 0;
                port.onmessage = e => this._onPortMessage(e.data);
                port.start();
                this.fit();
                this._sendSizeToServer();
            });

            let parent = document.getElementById(opts.parentId);
            parent.addEventListener("wheel", e => {
                this.term.scrollLines(Math.round(e.deltaY/10));
            });
            this._lastTouchY = null;
            parent.addEventListener("touchstart", e => {
                this._lastTouchY = e.targetTouches[0].screenY;
            });
            parent.addEventListener("touchmove", e => {
                if (this._lastTouchY) {
                    let y = e.changedTouches[0].screenY;
                    let deltaY = y - this._lastTouchY;
                    this._lastTouchY = y;
                    this.term.scrollLines(-Math.round(deltaY/10));
                }
            });
            parent.addEventListener("touchend", e => {
                this._lastTouchY = null;
            });
            parent.addEventListener("touchcancel", e => {
                this._lastTouchY = null;
            });

            document.querySelector(".xterm-helper-textarea").addEventListener("keydown", e => {
                if (e.key === "F11" && window.settings.allowWindowed) {
                    e.preventDefault();
                    window.toggleFullScreen();
                }
            });

            this.fit = () => {
                this.lastRefit = Date.now();
                let {cols, rows} = fitAddon.proposeDimensions();

                // Apply custom fixes based on screen ratio, see #302
                let w = screen.width;
                let h = screen.height;
                let x = 1;
                let y = 0;

                function gcd(a, b) {
                    return (b == 0) ? a : gcd(b, a%b);
                }
                let d = gcd(w, h);

                if (d === 100) { y = 1; x = 3;}
                // if (d === 120) y = 1;
                if (d === 256) x = 2;

                if (window.settings.termFontSize < 15) y = y - 1;

                cols = cols+x;
                rows = rows+y;

                if (this.term.cols !== cols || this.term.rows !== rows) {
                    this.resize(cols, rows);
                }
            };

            this.resize = (cols, rows) => {
                this.term.resize(cols, rows);
                this._sendSizeToServer();
            };

            // user: the text comes from the user (on-screen keyboard)
            this.write = (cmd, user = false) => {
                const data = String(cmd);
                this._send({ type: "input", data });
                if (user && opts.onUserInput) opts.onUserInput(data);
            };

            // Pastes checked text into this pane only (see renderer/paste.js)
            this.pasteText = text => {
                this._pasting = true;
                try {
                    this.term.paste(text);
                } finally {
                    this._pasting = false;
                }
            };

            // Input for this pane only (used for input copied from another pane)
            this.sendInput = data => {
                this._send({ type: "input", data: String(data) });
            };

            this.writelr = cmd => {
                this._send({ type: "input", data: cmd + "\r" });
            };

            this.clipboard = {
                copy: () => {
                    if (!this.term.hasSelection()) return false;
                    document.execCommand("copy");
                    this.term.clearSelection();
                    this.clipboard.didCopy = true;
                },
                paste: async () => {
                    // clipboard.readText() returns a Promise from Electron 44 on
                    await deliver(this.paneId, await host.clipboardRead());
                    this.clipboard.didCopy = false;
                },
                didCopy: false
            };

        } else {
            throw "Unknown purpose";
        }
    }
}

module.exports = {
    Terminal
};
