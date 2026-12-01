// Local shell in a pseudo-terminal (node-pty). Reports output, exit, and changes of the
// shell's working directory and foreground program.
const EventEmitter = require("events");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");

const TRACK_INTERVAL_MS = 1000;

function readCwd(pid) {
    return new Promise((resolve, reject) => {
        switch (os.type()) {
            case "Linux":
                fs.readlink(`/proc/${pid}/cwd`, (e, cwd) => e ? reject(e) : resolve(cwd));
                break;
            case "Darwin":
                execFile("lsof", ["-a", "-d", "cwd", "-p", String(pid), "-Fn"], (e, out) => {
                    if (e) return reject(e);
                    const line = out.split("\n").find(l => l.startsWith("n"));
                    line ? resolve(line.slice(1)) : reject(new Error("lsof gave no cwd"));
                });
                break;
            default:
                reject(new Error("Unsupported OS"));
        }
    });
}

// Name of the newest process in the shell's process group (the foreground program)
function readProcess(pid) {
    return new Promise((resolve, reject) => {
        if (os.type() !== "Linux" && os.type() !== "Darwin") return reject(new Error("Unsupported OS"));
        execFile("ps", ["-o", "pid=,comm=", "-g", String(pid)], (e, out) => {
            if (e) return reject(e);
            const rows = out.trim().split("\n")
                .map(l => l.trim().match(/^(\d+)\s+(.*)$/))
                .filter(Boolean)
                .sort((a, b) => Number(a[1]) - Number(b[1]));
            resolve(rows.length ? rows[rows.length - 1][2].trim() : "");
        });
    });
}

class LocalPty extends EventEmitter {
    // opts: { shell, args, cwd, env, cols, rows }
    constructor(opts) {
        super();
        const pty = require("node-pty");
        this.fallbackCwd = opts.cwd || process.env.PWD;
        this.cwd = null;
        this.processName = null;
        this.closed = false;
        this._trackCwd = true;
        this._dirty = false;

        this.pty = pty.spawn(opts.shell || "bash", opts.args && opts.args.length ? opts.args : (process.platform === "win32" ? [] : ["--login"]), {
            name: (opts.env && opts.env.TERM) || "xterm-256color",
            cols: opts.cols || 80,
            rows: opts.rows || 24,
            cwd: this.fallbackCwd,
            env: opts.env || process.env
        });
        this.pid = this.pty.pid;

        this.pty.onData(data => {
            this._dirty = true;
            this.emit("data", data);
        });
        this.pty.onExit(({ exitCode, signal }) => {
            this.closed = true;
            clearInterval(this._timer);
            this.emit("exit", exitCode, signal);
        });

        // Output is the sign that the directory or the program may have changed
        this._timer = setInterval(() => {
            if (!this._dirty || this.closed) return;
            this._dirty = false;
            this._track();
        }, TRACK_INTERVAL_MS);
    }

    _track() {
        if (this._trackCwd) {
            readCwd(this.pid).then(cwd => {
                if (cwd === this.cwd) return;
                this.cwd = cwd;
                this.emit("cwd", cwd);
            }).catch(e => {
                if (this.closed) return;
                console.log("Error while tracking the shell's working directory:", e.message || e);
                this._trackCwd = false;
                this.emit("fallback-cwd", this.fallbackCwd);
            });
        }
        readProcess(this.pid).then(name => {
            if (name === this.processName) return;
            this.processName = name;
            this.emit("process", name);
        }).catch(() => {
            // Not available on this system
        });
    }

    write(data) {
        if (!this.closed) this.pty.write(data);
    }

    pause() {
        if (!this.closed) this.pty.pause();
    }

    resume() {
        if (!this.closed) this.pty.resume();
    }

    resize(cols, rows) {
        if (this.closed) return;
        try {
            this.pty.resize(cols, rows);
        } catch (e) {
            // The shell may have just exited
        }
    }

    close() {
        clearInterval(this._timer);
        if (!this.closed) {
            this.closed = true;
            try { this.pty.kill(); } catch (e) { /* already gone */ }
        }
    }
}

module.exports = { LocalPty };
