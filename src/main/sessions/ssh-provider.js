// SSH sessions (ssh2). One connection per host profile carries the shells of its panes,
// the remote telemetry and, later, SFTP and tunnels.
//
// Profile: { id, label, hostname, port, username, identityFiles, useAgent, forwardAgent,
//            legacyAlgorithms, jump: <profile> | null }
// Everything the user has to answer (passwords, passphrases, one-time codes, unknown host
// keys) goes through deps.prompt(request), which resolves with the answer or null when
// the user cancels. Secrets are never sent to the renderer.
const EventEmitter = require("events");
const fs = require("fs");
const os = require("os");
const path = require("path");
const verifier = require("./host-key-verifier.js");

const KEEPALIVE_MS = 15000;
const READY_TIMEOUT_MS = 20000;

// Algorithms that OpenSSH no longer offers by default, allowed per host for old servers
const LEGACY_ALGORITHMS = {
    kex: { append: ["diffie-hellman-group14-sha1", "diffie-hellman-group-exchange-sha1", "diffie-hellman-group1-sha1"] },
    serverHostKey: { append: ["ssh-rsa", "ssh-dss"] },
    cipher: { append: ["aes128-cbc", "aes256-cbc", "3des-cbc"] },
    hmac: { append: ["hmac-sha1"] }
};

// Text from the other end, safe to show in the terminal
const plain = text => String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, " ");

function defaultAgent() {
    if (process.platform === "win32") return "\\\\.\\pipe\\openssh-ssh-agent";
    return process.env.SSH_AUTH_SOCK || null;
}

function connectionKey(p) {
    return JSON.stringify([p.hostname, p.port || 22, p.username || "", p.useAgent !== false, Boolean(p.forwardAgent), p.jump ? connectionKey(p.jump) : null]);
}

class SshConnection extends EventEmitter {
    // deps: { prompt, knownHostsFiles: [...], appKnownHosts: file, secrets: { get(hostId), set(hostId, data) } }
    constructor(profile, deps, log) {
        super();
        this.profile = profile;
        this.deps = deps;
        this.log = log || (() => {});
        this.client = null;
        this.jump = null;
        this.ready = null;
        this.refs = 0;
        this.closed = false;
    }

    // Resolves when the connection is ready, rejects with an Error the user can read
    connect() {
        if (this.ready) return this.ready;
        this.ready = this._connect().catch(err => {
            // Not handed out again, and the way to it is given back
            this.closed = true;
            if (this.jump && !this.client) this.jump.release();
            this.emit("close");
            throw err;
        });
        return this.ready;
    }

    async _connect() {
        const { Client } = require("ssh2");
        const p = this.profile;
        if (p.jumpError) throw new Error(p.jumpError);
        // A sync changed this entry: its saved secrets and keys are not used for the new
        // address before the user agrees
        if (p.addressChangedFrom) {
            const a = await this.deps.prompt({ type: "address-changed", host: p.label || p.hostname, from: p.addressChangedFrom, to: `${p.username ? p.username + "@" : ""}${p.hostname}:${p.port || 22}` });
            if (!a || !a.accept) throw new Error("the changed address was not confirmed");
            if (this.deps.confirmAddress) this.deps.confirmAddress(p.id);
            p.addressChangedFrom = null;
        }
        let sock;
        if (p.jump) {
            this.jump = new SshConnection(p.jump, this.deps, this.log);
            this.jump.refs++;
            await this.jump.connect();
            this.log(`via ${p.jump.label || p.jump.hostname}`);
            sock = await new Promise((resolve, reject) => {
                this.jump.client.forwardOut("127.0.0.1", 0, p.hostname, p.port || 22, (err, stream) => err ? reject(err) : resolve(stream));
            });
        }
        const client = new Client();
        this.client = client;
        const name = verifier.hostKeyName(p.hostname, p.port || 22);
        const agent = p.useAgent !== false ? defaultAgent() : null;

        await new Promise((resolve, reject) => {
            let settled = false;
            const fail = err => { if (!settled) { settled = true; reject(err); } };
            client.on("ready", () => {
                // Send keystrokes at once instead of batching them (as OpenSSH does for
                // interactive sessions)
                client.setNoDelay(true);
                settled = true;
                resolve();
            });
            client.on("error", err => fail(err));
            client.on("close", () => {
                this.closed = true;
                fail(new Error("The connection was closed"));
                this.emit("close");
                if (this.jump) this.jump.release();
            });
            client.connect({
                host: p.hostname,
                port: p.port || 22,
                username: p.username || os.userInfo().username,
                sock,
                agent: agent || undefined,
                agentForward: Boolean(p.forwardAgent && agent),
                keepaliveInterval: KEEPALIVE_MS,
                readyTimeout: READY_TIMEOUT_MS,
                algorithms: p.legacyAlgorithms ? LEGACY_ALGORITHMS : undefined,
                hostVerifier: (key, verify) => {
                    this._checkHostKey(name, key).then(ok => verify(ok), err => {
                        this.log(`could not check the host key: ${err.message}`);
                        verify(false);
                    });
                },
                authHandler: this._authHandler(agent)
            });
        });
        this.log("connected");
        return this;
    }

    async _checkHostKey(name, key) {
        const entries = verifier.readEntries([...this.deps.knownHostsFiles, this.deps.appKnownHosts]);
        const result = verifier.verify(name, key, entries);
        if (result.status === "known") return true;
        if (result.status === "revoked") {
            this.log(`the host key of ${name} is revoked in known_hosts; not connecting`);
            return false;
        }
        const answer = await this.deps.prompt({
            type: result.status === "changed" ? "hostkey-changed" : "hostkey",
            host: name,
            keyType: result.type,
            fingerprint: result.fingerprint
        });
        if (!answer || !answer.accept) return false;
        verifier.addKnownHost(this.deps.appKnownHosts, name, key, result.status === "changed");
        return true;
    }

    // Tries the agent, then key files, then password and keyboard-interactive, asking the
    // user when needed. Saved secrets of the host are used first.
    _authHandler(agent) {
        const p = this.profile;
        const username = p.username || os.userInfo().username;
        // Saved secrets are loaded on first use (this may ask to unlock the secret store)
        let saved = null;
        const loadSaved = async () => {
            if (!saved) saved = (this.deps.secrets && await this.deps.secrets.get(p.id)) || {};
            return saved;
        };
        const keys = (p.identityFiles && p.identityFiles.length ? p.identityFiles : ["id_ed25519", "id_ecdsa", "id_rsa"].map(f => path.join(os.homedir(), ".ssh", f)))
            .filter(f => fs.existsSync(f) && fs.statSync(f).isFile());
        const steps = [];
        if (agent) steps.push("agent");
        keys.forEach(k => steps.push(`key:${k}`));
        steps.push("password", "keyboard-interactive");
        const { utils } = require("ssh2");

        return (methodsLeft, partialSuccess, next) => {
            const allowed = m => !methodsLeft || methodsLeft.includes(m);
            const step = async () => {
                while (steps.length) {
                    const s = steps.shift();
                    if (s === "agent" && allowed("publickey")) return next({ type: "agent", username, agent });
                    if (s.startsWith("key:") && allowed("publickey")) {
                        const file = s.slice(4);
                        const data = fs.readFileSync(file);
                        let parsed = utils.parseKey(data);
                        let passphrase;
                        if (parsed instanceof Error && /encrypted|passphrase/i.test(parsed.message)) {
                            await loadSaved();
                            passphrase = saved.passphrases && saved.passphrases[file];
                            if (passphrase) parsed = utils.parseKey(data, passphrase);
                            while (parsed instanceof Error) {
                                const a = await this.deps.prompt({ type: "passphrase", host: p.label || p.hostname, file, retry: passphrase !== undefined });
                                if (!a) break;
                                passphrase = a.value;
                                parsed = utils.parseKey(data, passphrase);
                                if (!(parsed instanceof Error) && a.remember) this._remember({ passphrase: [file, passphrase] }).catch(err => this.log(`could not save the passphrase: ${err.message}`));
                            }
                        }
                        if (parsed instanceof Error) continue;
                        return next({ type: "publickey", username, key: data, passphrase });
                    }
                    if (s === "password" && allowed("password")) {
                        await loadSaved();
                        let password = saved.password;
                        if (!password) {
                            const a = await this.deps.prompt({ type: "password", host: p.label || p.hostname, username });
                            if (!a) continue;
                            password = a.value;
                            if (a.remember) this._remember({ password }).catch(err => this.log(`could not save the password: ${err.message}`));
                        }
                        saved.password = undefined;   // a saved password is tried once
                        return next({ type: "password", username, password });
                    }
                    if (s === "keyboard-interactive" && allowed("keyboard-interactive")) {
                        // Always needs the user
                        if (this.deps.silent) { await this.deps.prompt({ type: "interactive" }); continue; }
                        return next({
                            type: "keyboard-interactive",
                            username,
                            prompt: (name, instructions, lang, prompts, finish) => {
                                if (!prompts.length) return finish([]);
                                this.deps.prompt({ type: "interactive", host: p.label || p.hostname, name, instructions, prompts: prompts.map(x => ({ text: x.prompt, echo: x.echo })) })
                                    .then(a => {
                                        if (a && Array.isArray(a.values)) finish(a.values.map(String));
                                        else this.client.destroy();   // canceled: an empty answer would leave the server waiting
                                    });
                            }
                        });
                    }
                }
                next(false);
            };
            step().catch(err => {
                this.log(`authentication stopped: ${err.message}`);
                next(false);
            });
        };
    }

    async _remember(secret) {
        if (!this.deps.secrets || !this.profile.id) return;
        const current = (await this.deps.secrets.get(this.profile.id)) || {};
        if (secret.password) current.password = secret.password;
        if (secret.passphrase) {
            current.passphrases = current.passphrases || {};
            current.passphrases[secret.passphrase[0]] = secret.passphrase[1];
        }
        this.deps.secrets.set(this.profile.id, current);
    }

    // Ends the connection when nothing uses it any more; from then on the pool hands out
    // a new connection instead of this one
    release() {
        if (--this.refs > 0) return;
        this.ending = true;
        if (this.client) this.client.end();
    }
}

// Dependencies for a connection that may not ask the user anything (automatic reconnects).
// `flags.needsUser` is set when a question would have been needed.
function silentDeps(deps, flags) {
    return Object.assign({}, deps, {
        silent: true,
        prompt: async () => { flags.needsUser = true; return null; },
        secrets: deps.secrets && {
            get: id => deps.secrets.get(id, { silent: true }),
            set: deps.secrets.set
        }
    });
}

// Connections shared by panes with the same host, user and route
class ConnectionPool {
    constructor(deps) {
        this.deps = deps;
        this.connections = new Map();   // key -> [SshConnection]
    }

    // A connection with room for another channel.
    // extra: open a new connection even if one exists (the server refused another channel on it)
    // flags: make a new connection without asking the user (see silentDeps)
    get(profile, log, { extra = false, flags = null } = {}) {
        const key = connectionKey(profile);
        const list = this.connections.get(key) || [];
        let conn = extra ? null : list.find(c => !c.closed && !c.ending);
        if (!conn) {
            conn = new SshConnection(profile, flags ? silentDeps(this.deps, flags) : this.deps, log);
            list.push(conn);
            this.connections.set(key, list);
            conn.on("close", () => {
                const l = this.connections.get(key) || [];
                this.connections.set(key, l.filter(c => c !== conn));
            });
        }
        conn.refs++;
        return conn;
    }
}

const RETRY_SECONDS = [1, 2, 4, 8, 16];
// After a lost connection: reset modes, colors and the cursor
const SCREEN_RESET = "\x1b[!p\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?2004l\x1b[?25h\x1b[0m\r\n";

// Command that attaches to a tmux or zellij session of the server, creating it when needed.
// Without the program on the server it opens the normal shell.
function multiplexerCommand(kind, name) {
    const attach = kind === "zellij" ? `zellij attach -c ${name}` : `tmux new-session -A -s ${name}`;
    const script = `command -v ${kind} >/dev/null && exec ${attach}; echo "${kind}: not found"; exec "$SHELL" -l`;
    // Through the login shell, for the PATH it sets. No part contains a single quote.
    return `exec sh -c 'exec "\${SHELL:-/bin/sh}" -lc '"'"'${script}'"'"`;
}

// A shell on an SSH server, with the same events and methods as LocalPty.
//
// When the connection is lost (not when the shell ends), the shell stays and connects again
// in the same session: by itself a few times as long as no question to the user is needed,
// otherwise when Enter is pressed. "connection" events carry the state:
//   "connecting", "connected", "lost", "waiting" (for Enter)
class SshShell extends EventEmitter {
    // opts: { profile, pool, cols, rows, t, wait, multiplexer: { kind, name } | null }
    constructor(opts) {
        super();
        this.profile = opts.profile;
        this.pool = opts.pool;
        this.t = opts.t || (key => key);
        this.multiplexer = opts.multiplexer || null;
        this.closed = false;
        this.stream = null;
        this.conn = null;
        this.cwd = null;
        this.size = { cols: opts.cols || 80, rows: opts.rows || 24 };
        this.state = "connecting";
        this.attempt = 0;
        this._retry = null;
        // After the caller has attached its listeners
        setImmediate(() => {
            if (this.closed) return;
            if (opts.wait) this._wait("ssh.status.notConnected");
            else this.start();
        });
    }

    _status(text) {
        this.emit("data", `\x1b[2m[exDEXex] ${text}\x1b[0m\r\n`);
    }

    _setState(state) {
        this.state = state;
        this.emit("connection", state);
    }

    // Waits for the user: Enter connects, Ctrl+D closes the pane
    _wait(key) {
        this._setState("waiting");
        this._status(this.t(key || "ssh.status.pressEnter"));
    }

    // silent: an automatic attempt, which must not ask the user anything
    async start(silent = false) {
        const p = this.profile;
        const name = p.label || p.hostname;
        this._setState("connecting");
        this._status(this.t("ssh.status.connecting", { host: name, address: `${p.username ? p.username + "@" : ""}${p.hostname}:${p.port || 22}` }));
        const flags = { needsUser: false };
        const options = extra => ({ extra, flags: silent ? flags : null });
        let conn = null;
        try {
            conn = this.conn = this.pool.get(p, text => this._status(text), options(false));
            await conn.connect();
            this.stream = await this._openShell(conn).catch(async err => {
                // The server may limit channels per connection (sshd MaxSessions)
                if (!/open failure|administratively prohibited/i.test(err.message)) throw err;
                conn.release();
                conn = this.conn = this.pool.get(p, text => this._status(text), options(true));
                await conn.connect();
                return this._openShell(conn);
            });
        } catch (err) {
            if (conn) conn.release();
            this.conn = null;
            if (this.closed) return;
            this._status(`\x1b[31m${this.t("ssh.status.failed", { error: plain(err.message || err) })}\x1b[0m`);
            if (silent && !flags.needsUser && this.attempt < RETRY_SECONDS.length) this._scheduleRetry();
            else this._wait(flags.needsUser ? "ssh.status.needsUser" : null);
            return;
        }
        const stream = this.stream;
        if (this.closed) { stream.close(); return; }
        this.attempt = 0;
        let exitCode;
        let done = false;
        // The connection drops without an exit status; a shell that ends reports one
        const ended = connectionClosed => {
            if (done || this.stream !== stream) return;
            if (exitCode === undefined && !connectionClosed) {
                // Some servers close the channel without a status: the connection tells
                setTimeout(() => ended(conn.closed), 500);
                return;
            }
            done = true;
            if (exitCode === undefined && conn.closed) this._lost();
            else this._end(exitCode === undefined ? null : exitCode);
        };
        stream.setEncoding("utf8");
        stream.on("data", d => this.emit("data", d));
        stream.stderr.on("data", d => this.emit("data", String(d)));
        stream.on("exit", code => { exitCode = code === undefined ? null : code; });
        stream.on("close", () => ended(conn.closed));
        conn.once("close", () => { if (!done && this.stream === stream) { done = true; exitCode === undefined ? this._lost() : this._end(exitCode); } });
        stream.setWindow(this.size.rows, this.size.cols, 0, 0);
        this._setState("connected");
        this.emit("ready");
    }

    _openShell(conn) {
        const window = { term: "xterm-256color", cols: this.size.cols, rows: this.size.rows };
        const env = { LC_EXDEXEX_TUI: "0" };
        return new Promise((resolve, reject) => {
            const opened = (err, stream) => err ? reject(err) : resolve(stream);
            if (this.multiplexer) conn.client.exec(multiplexerCommand(this.multiplexer.kind, this.multiplexer.name), { pty: window, env }, opened);
            else conn.client.shell(window, { env }, opened);
        });
    }

    _lost() {
        if (this.closed) return;
        this.stream = null;
        if (this.conn) this.conn.release();
        this.conn = null;
        this._setState("lost");
        this.emit("data", SCREEN_RESET);
        this._status(`\x1b[33m${this.t("ssh.status.lost")}\x1b[0m`);
        this._scheduleRetry();
    }

    _scheduleRetry() {
        const seconds = RETRY_SECONDS[this.attempt++];
        this._status(this.t("ssh.status.retry", { seconds }));
        this._setState("lost");
        this._retry = setTimeout(() => { this._retry = null; this.start(true); }, seconds * 1000);
    }

    _end(code) {
        if (this.closed) return;
        this.closed = true;
        clearTimeout(this._retry);
        if (this.conn) this.conn.release();
        this.emit("exit", code, null);
    }

    // The ssh2 client of this shell's connection (for telemetry, SFTP, tunnels), once the
    // connection is authenticated and the shell is open. Opening a channel earlier would
    // break the connection: servers drop clients that open channels before signing in.
    get client() {
        return this.stream && this.conn && !this.conn.closed ? this.conn.client : null;
    }

    write(data) {
        if (this.closed) return;
        if (this.stream) { this.stream.write(data); return; }
        if (this.state !== "lost" && this.state !== "waiting") return;
        if (data === "\x04") { this._end(null); return; }
        if (!data.includes("\r")) return;
        clearTimeout(this._retry);
        this._retry = null;
        this.attempt = 0;
        this.start();
    }

    pause() { if (this.stream) this.stream.pause(); }
    resume() { if (this.stream) this.stream.resume(); }

    resize(cols, rows) {
        this.size = { cols, rows };
        if (this.stream && !this.closed) this.stream.setWindow(rows, cols, 0, 0);
    }

    close() {
        if (this.closed) return;
        if (this.stream) this.stream.close();
        this._end(null);
    }
}

module.exports = { SshConnection, ConnectionPool, SshShell, connectionKey, multiplexerCommand, LEGACY_ALGORITHMS };
