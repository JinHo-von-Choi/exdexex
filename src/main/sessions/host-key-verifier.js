// Checks a server's host key against known_hosts files (OpenSSH format, see sshd(8),
// "SSH_KNOWN_HOSTS FILE FORMAT"). The user's ~/.ssh/known_hosts is only read; keys the
// user accepts in exDEXex are written to exDEXex's own known_hosts file.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Name a host is stored under: "host" on port 22, "[host]:port" otherwise
function hostKeyName(host, port = 22) {
    host = String(host).toLowerCase();
    return Number(port) === 22 ? host : `[${host}]:${port}`;
}

// Key type and SHA-256 fingerprint ("SHA256:..." without padding, as ssh-keygen -l shows)
function keyInfo(keyBlob) {
    const len = keyBlob.readUInt32BE(0);
    const type = keyBlob.subarray(4, 4 + len).toString("ascii");
    const fingerprint = "SHA256:" + crypto.createHash("sha256").update(keyBlob).digest("base64").replace(/=+$/, "");
    return { type, fingerprint };
}

function parseKnownHosts(text) {
    const entries = [];
    for (const raw of String(text).split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const f = line.split(/\s+/);
        let marker = null;
        if (f[0].startsWith("@")) marker = f.shift();
        if (f.length < 3) continue;
        let key;
        try { key = Buffer.from(f[2], "base64"); } catch (e) { continue; }
        if (key.length < 8) continue;
        entries.push({ marker, hosts: f[0], type: f[1], key });
    }
    return entries;
}

function patternMatch(pattern, name) {
    const re = new RegExp("^" + pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
    return re.test(name);
}

// Does the host field of an entry name `name`? Handles hashed names (|1|salt|hash) and
// comma-separated patterns with negation (!pattern)
function hostFieldMatches(field, name) {
    if (field.startsWith("|1|")) {
        const [, , salt, hash] = field.split("|");
        if (!salt || !hash) return false;
        const expected = Buffer.from(hash, "base64");
        const actual = crypto.createHmac("sha1", Buffer.from(salt, "base64")).update(name).digest();
        return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    }
    let matched = false;
    for (const p of field.split(",")) {
        if (p.startsWith("!")) {
            if (patternMatch(p.slice(1), name)) return false;
        } else if (patternMatch(p, name)) {
            matched = true;
        }
    }
    return matched;
}

// Result for a host key: { status, type, fingerprint }
//   "known"    a stored key of the same type equals it
//   "revoked"  the key is marked @revoked: never accept
//   "changed"  keys of this type are stored for the host, but not this one: refuse
//   "unknown"  no key of this type is stored: ask the user
function verify(name, keyBlob, entries) {
    const { type, fingerprint } = keyInfo(keyBlob);
    const result = status => ({ status, type, fingerprint });
    if (entries.some(e => e.marker === "@revoked" && e.key.equals(keyBlob))) return result("revoked");
    const forHost = entries.filter(e => !e.marker && hostFieldMatches(e.hosts, name));
    if (forHost.some(e => e.type === type && e.key.equals(keyBlob))) return result("known");
    if (forHost.some(e => e.type === type)) return result("changed");
    return result("unknown");
}

function readEntries(files) {
    const all = [];
    for (const f of files) {
        try { all.push(...parseKnownHosts(fs.readFileSync(f, "utf8"))); } catch (e) { /* missing */ }
    }
    return all;
}

// Stores an accepted key in exDEXex's known_hosts. replace: drop the earlier keys of that
// type for the host first (the user confirmed a changed key)
function addKnownHost(file, name, keyBlob, replace = false) {
    const { type } = keyInfo(keyBlob);
    let lines = [];
    try { lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean); } catch (e) { /* new file */ }
    if (replace) {
        lines = lines.filter(l => {
            const e = parseKnownHosts(l)[0];
            return !(e && !e.marker && e.type === type && hostFieldMatches(e.hosts, name));
        });
    }
    lines.push(`${name} ${type} ${keyBlob.toString("base64")}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, lines.join("\n") + "\n", { mode: 0o600 });
    fs.renameSync(tmp, file);
}

module.exports = { hostKeyName, keyInfo, parseKnownHosts, hostFieldMatches, verify, readEntries, addKnownHost };
