// Saved SSH hosts (hosts.json, no secrets) and their secrets (vault.secrets.enc).
//
// The secrets are encrypted with a random data key (see vault-crypto.js). The data key is
// protected by the OS key store (Electron safeStorage) where it is trustworthy, otherwise
// by a master password the user types once per session. On Linux, safeStorage without a
// keyring falls back to a "basic_text" backend that does not protect anything, so it only
// counts with GNOME Keyring/libsecret or KWallet.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const vc = require("./vault-crypto.js");

const LINUX_SECURE_BACKENDS = ["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"];
const IDLE_LOCK_MS = 30 * 60 * 1000;
const COLORS = [null, "#ff5c5c", "#ffb84d", "#5cd65c", "#4dc3ff", "#c77dff"];

function writeAtomic(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
}

// A port forwarding of a host; null when it is not usable
function cleanTunnel(t) {
    if (!t || !["local", "remote", "dynamic"].includes(t.type)) return null;
    const port = v => Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 65536 ? Number(v) : null;
    const tunnel = {
        id: typeof t.id === "string" && /^[\w-]{1,64}$/.test(t.id) ? t.id : `tun-${crypto.randomUUID()}`,
        type: t.type,
        bindHost: typeof t.bindHost === "string" && t.bindHost.trim() ? t.bindHost.trim().slice(0, 255) : "127.0.0.1",
        bindPort: port(t.bindPort),
        dstHost: t.type === "dynamic" ? null : (typeof t.dstHost === "string" ? t.dstHost.trim().slice(0, 255) : ""),
        dstPort: t.type === "dynamic" ? null : port(t.dstPort),
        autoStart: t.autoStart === true
    };
    if (!tunnel.bindPort || (t.type !== "dynamic" && (!tunnel.dstHost || !tunnel.dstPort))) return null;
    return tunnel;
}

// A host as the user may edit it; anything else in the input is dropped
function cleanHost(h) {
    const str = (v, max = 255) => typeof v === "string" ? v.trim().slice(0, max) : "";
    const host = {
        id: typeof h.id === "string" && /^[\w-]{1,64}$/.test(h.id) ? h.id : `host-${crypto.randomUUID()}`,
        label: str(h.label, 80),
        hostname: str(h.hostname),
        port: Number.isInteger(Number(h.port)) && h.port > 0 && h.port < 65536 ? Number(h.port) : 22,
        username: str(h.username, 64),
        identityFiles: Array.isArray(h.identityFiles) ? h.identityFiles.map(f => str(f, 1024)).filter(Boolean).slice(0, 8) : [],
        useAgent: h.useAgent !== false,
        forwardAgent: h.forwardAgent === true,
        jumpHostId: str(h.jumpHostId, 64) || null,
        group: str(h.group, 60),
        tags: Array.isArray(h.tags) ? h.tags.map(t => str(t, 30)).filter(Boolean).slice(0, 20) : [],
        color: COLORS.includes(h.color) ? h.color : null,
        telemetry: h.telemetry !== false,
        legacyAlgorithms: h.legacyAlgorithms === true,
        tunnels: Array.isArray(h.tunnels) ? h.tunnels.map(cleanTunnel).filter(Boolean).slice(0, 32) : []
    };
    if (!host.hostname) throw new Error("A host needs a host name or address");
    if (/[\s@]/.test(host.hostname)) throw new Error("The host name cannot contain spaces or @");
    if (!host.label) host.label = host.hostname;
    return host;
}

class HostVault {
    // safeStorage: Electron's safeStorage (injected for tests); platform: process.platform
    constructor(dir, safeStorage, platform = process.platform) {
        this.hostsFile = path.join(dir, "hosts.json");
        this.secretsFile = path.join(dir, "vault.secrets.enc");
        this.safeStorage = safeStorage;
        this.platform = platform;
        this.hosts = [];
        this.dataKey = null;
        this.secrets = null;
        this.file = null;
        this._idle = null;
        try {
            const data = JSON.parse(fs.readFileSync(this.hostsFile, "utf8"));
            this.hosts = (Array.isArray(data.hosts) ? data.hosts : []).map(h => {
                try {
                    return cleanHost(h);
                } catch (e) {
                    console.warn(`hosts.json: skipped an entry (${e.message})`);
                    return null;
                }
            }).filter(Boolean);
        } catch (e) {
            // no hosts yet
        }
        try {
            this.file = JSON.parse(fs.readFileSync(this.secretsFile, "utf8"));
        } catch (e) {
            this.file = null;
        }
    }

    // ---- Hosts ----

    list() {
        return this.hosts.map(h => Object.assign({}, h, { hasSecrets: Boolean(this.secrets && this.secrets[h.id]) }));
    }

    get(id) {
        return this.hosts.find(h => h.id === id) || null;
    }

    save(input) {
        const host = cleanHost(input);
        if (host.jumpHostId === host.id) host.jumpHostId = null;
        const i = this.hosts.findIndex(h => h.id === host.id);
        if (i >= 0) this.hosts[i] = host;
        else this.hosts.push(host);
        this._writeHosts();
        return host;
    }

    remove(id) {
        this.hosts = this.hosts.filter(h => h.id !== id);
        this.hosts.forEach(h => { if (h.jumpHostId === id) h.jumpHostId = null; });
        this._writeHosts();
        if (this.secrets && this.secrets[id]) {
            delete this.secrets[id];
            this._writeSecrets();
        }
    }

    // Host profile for a connection, with its jump hosts resolved
    profile(id, seen = new Set()) {
        const h = this.get(id);
        if (!h || seen.has(id)) return null;
        seen.add(id);
        return Object.assign({}, h, { jump: h.jumpHostId ? this.profile(h.jumpHostId, seen) : null });
    }

    _writeHosts() {
        writeAtomic(this.hostsFile, JSON.stringify({ version: 1, hosts: this.hosts }, null, 2));
    }

    // ---- Export and import (.exdexvault, see vault-crypto.js) ----

    // Hosts and their secrets for an export; the secrets must be readable
    async exportData() {
        const status = await this.status();
        if (status === "locked") throw new Error("The secret store is locked");
        if (status === "os-unavailable") throw new Error("The saved secrets are protected by the system keyring, which this session cannot use");
        return { hosts: this.hosts, secrets: this.secrets || {} };
    }

    // Adds the hosts of an export; a host with the same id is replaced. Returns the secrets
    // of the imported hosts as [hostId, secrets] pairs, which the caller saves once the
    // secret store is open. Nothing is written when a host of the file is not valid.
    importHosts(payload) {
        if (!payload || !Array.isArray(payload.hosts)) throw new Error("The vault file has no hosts");
        const hosts = payload.hosts.map(h => cleanHost(h));
        for (const host of hosts) {
            const i = this.hosts.findIndex(h => h.id === host.id);
            if (i >= 0) this.hosts[i] = host;
            else this.hosts.push(host);
        }
        this._writeHosts();
        const secrets = payload.secrets && typeof payload.secrets === "object" ? payload.secrets : {};
        return { hosts: hosts.length, secrets: hosts.filter(h => secrets[h.id]).map(h => [h.id, secrets[h.id]]) };
    }

    // ---- Secrets ----

    async osProtectionAvailable() {
        const ss = this.safeStorage;
        if (!ss || typeof ss.isAsyncEncryptionAvailable !== "function") return false;
        if (!(await ss.isAsyncEncryptionAvailable())) return false;
        if (this.platform === "linux") {
            const backend = typeof ss.getSelectedStorageBackend === "function" ? ss.getSelectedStorageBackend() : "unknown";
            return LINUX_SECURE_BACKENDS.includes(backend);
        }
        return true;
    }

    // "unlocked", "locked" (master password needed), "os-unavailable" (made with the OS key
    // store, which this session cannot use) or "empty" (no secrets saved yet)
    async status() {
        if (this.dataKey) return "unlocked";
        if (!this.file) return "empty";
        if (this.file.keyWrap === "os") {
            return (await this._unlockWithOs()) ? "unlocked" : "os-unavailable";
        }
        return "locked";
    }

    async _unlockWithOs() {
        if (!(await this.osProtectionAvailable())) return false;
        try {
            const { result, shouldReEncrypt } = await this.safeStorage.decryptStringAsync(Buffer.from(this.file.wrappedKey, "base64"));
            this.dataKey = Buffer.from(result, "base64");
            this.secrets = vc.decryptFile(this.file, this.dataKey);
            if (shouldReEncrypt) {
                this.file.wrappedKey = (await this.safeStorage.encryptStringAsync(this.dataKey.toString("base64"))).toString("base64");
                this._writeSecrets();
            }
            return true;
        } catch (e) {
            this.dataKey = null;
            return false;
        }
    }

    async unlock(password) {
        if (!this.file || this.file.keyWrap !== "password") throw new Error("No password-protected secrets to unlock");
        const header = { version: this.file.version, keyWrap: this.file.keyWrap, kdf: this.file.kdf };
        const passwordKey = await vc.deriveKey(password, this.file.kdf);
        const dataKey = vc.unwrapWithPassword(this.file.wrappedKey, passwordKey, header);
        passwordKey.fill(0);
        this.secrets = vc.decryptFile(this.file, dataKey);
        this.dataKey = dataKey;
        this._touch();
    }

    // First secret: the OS key store when trustworthy, otherwise `password` (required then)
    async create(password) {
        this.dataKey = crypto.randomBytes(32);
        this.secrets = {};
        if (!password && await this.osProtectionAvailable()) {
            const wrapped = await this.safeStorage.encryptStringAsync(this.dataKey.toString("base64"));
            this.file = { version: vc.VERSION, keyWrap: "os", kdf: null, wrappedKey: wrapped.toString("base64") };
        } else {
            if (!password) throw new Error("A master password is needed to protect saved secrets");
            const kdf = vc.newKdf();
            const header = { version: vc.VERSION, keyWrap: "password", kdf };
            const passwordKey = await vc.deriveKey(password, kdf);
            this.file = { version: vc.VERSION, keyWrap: "password", kdf, wrappedKey: vc.wrapWithPassword(this.dataKey, passwordKey, header) };
            passwordKey.fill(0);
        }
        this._writeSecrets();
        this._touch();
    }

    // Secrets of a host ({ password, passphrases: { file: passphrase } }), or null when locked
    getSecrets(hostId) {
        if (!this.secrets) return null;
        this._touch();
        return this.secrets[hostId] ? JSON.parse(JSON.stringify(this.secrets[hostId])) : null;
    }

    setSecrets(hostId, data) {
        if (!this.secrets) throw new Error("The secret store is locked");
        this.secrets[hostId] = data;
        this._writeSecrets();
        this._touch();
    }

    lock() {
        if (this.dataKey) this.dataKey.fill(0);
        this.dataKey = null;
        this.secrets = null;
        clearTimeout(this._idle);
    }

    _writeSecrets() {
        const header = { keyWrap: this.file.keyWrap, kdf: this.file.kdf };
        const sealed = vc.encryptFile(this.secrets, this.dataKey, header);
        this.file = Object.assign({}, sealed, { wrappedKey: this.file.wrappedKey });
        writeAtomic(this.secretsFile, JSON.stringify(this.file));
    }

    // Password-protected secrets lock again after 30 minutes without use
    _touch() {
        clearTimeout(this._idle);
        if (this.file && this.file.keyWrap === "password") {
            this._idle = setTimeout(() => this.lock(), IDLE_LOCK_MS);
            if (this._idle.unref) this._idle.unref();
        }
    }
}

module.exports = { HostVault, cleanHost, cleanTunnel, LINUX_SECURE_BACKENDS };
