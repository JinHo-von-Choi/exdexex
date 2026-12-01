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
        this.ready = this._connect();
        return this.ready;
    }

    async _connect() {
        const { Client } = require("ssh2");
        const p = this.profile;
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
                fail(new Error("The connection was closed"));
                this.closed = true;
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
                        return next({
                            type: "keyboard-interactive",
                            username,
                            prompt: (name, instructions, lang, prompts, finish) => {
                                if (!prompts.length) return finish([]);
                                this.deps.prompt({ type: "interactive", host: p.label || p.hostname, name, instructions, prompts: prompts.map(x => ({ text: x.prompt, echo: x.echo })) })
                                    .then(a => finish(a && Array.isArray(a.values) ? a.values.map(String) : []));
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

// Connections shared by panes with the same host, user and route
class ConnectionPool {
    constructor(deps) {
        this.deps = deps;
        this.connections = new Map();   // key -> [SshConnection]
    }

    // A connection with room for another channel. extra: open a new connection even if one
    // exists (the server refused another channel on it)
    get(profile, log, extra = false) {
        const key = connectionKey(profile);
        const list = this.connections.get(key) || [];
        let conn = extra ? null : list.find(c => !c.closed && !c.ending);
        if (!conn) {
            conn = new SshConnection(profile, this.deps, log);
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

// A shell on an SSH server, with the same events and methods as LocalPty
class SshShell extends EventEmitter {
    // opts: { profile, pool, cols, rows }
    constructor(opts) {
        super();
        this.profile = opts.profile;
        this.pool = opts.pool;
        this.closed = false;
        this.stream = null;
        this.conn = null;
        this.cwd = null;
        this.size = { cols: opts.cols || 80, rows: opts.rows || 24 };
        this.failed = false;
        // After the caller has attached its listeners
        setImmediate(() => this.start());
    }

    _status(text) {
        this.emit("data", `\x1b[2m[exDEXex] ${text}\x1b[0m\r\n`);
    }

    async start() {
        const p = this.profile;
        this._status(`connecting to ${p.label || p.hostname} (${p.username ? p.username + "@" : ""}${p.hostname}:${p.port || 22})`);
        try {
            this.conn = this.pool.get(p, text => this._status(text));
            await this.conn.connect();
            this.stream = await this._openShell(this.conn).catch(async err => {
                // The server may limit channels per connection (sshd MaxSessions)
                if (!/open failure|administratively prohibited/i.test(err.message)) throw err;
                this.conn.release();
                this.conn = this.pool.get(p, text => this._status(text), true);
                await this.conn.connect();
                return this._openShell(this.conn);
            });
        } catch (err) {
            this.failed = true;
            this._status(`\x1b[31mconnection failed: ${err.message || err}\x1b[0m`);
            this._status("press any key to close this pane");
            if (this.conn) this.conn.release();
            this.conn = null;
            return;
        }
        if (this.closed) { this.stream.close(); return; }
        this.stream.setEncoding("utf8");
        this.stream.on("data", d => this.emit("data", d));
        this.stream.stderr.on("data", d => this.emit("data", String(d)));
        this.stream.on("exit", code => { this.exitCode = code; });
        this.stream.on("close", () => this._end(this.exitCode === undefined ? null : this.exitCode));
        this.conn.on("close", () => this._end(null));
        this.emit("ready");
    }

    _openShell(conn) {
        return new Promise((resolve, reject) => {
            conn.client.shell(
                { term: "xterm-256color", cols: this.size.cols, rows: this.size.rows },
                { env: { LC_EXDEXEX_TUI: "0" } },
                (err, stream) => err ? reject(err) : resolve(stream)
            );
        });
    }

    _end(code) {
        if (this.closed) return;
        this.closed = true;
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
        if (this.failed) { this.failed = false; this._end(null); return; }
        if (this.stream && !this.closed) this.stream.write(data);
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

module.exports = { SshConnection, ConnectionPool, SshShell, connectionKey, LEGACY_ALGORITHMS };
