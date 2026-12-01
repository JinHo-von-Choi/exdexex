const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { hostKeyName, parseKnownHosts, verify } = require("../main/sessions/host-key-verifier.js");

// An SSH public key blob: string type, then key bytes
const blob = (type, fill) => {
    const t = Buffer.from(type);
    const len = Buffer.alloc(4); len.writeUInt32BE(t.length);
    return Buffer.concat([len, t, Buffer.alloc(32, fill)]);
};
const hashed = name => {
    const salt = crypto.randomBytes(20);
    return `|1|${salt.toString("base64")}|${crypto.createHmac("sha1", salt).update(name).digest("base64")}`;
};

test("host keys are found by plain, hashed and [host]:port names", () => {
    const k1 = blob("ssh-ed25519", 1), k2 = blob("ssh-ed25519", 2), k3 = blob("ssh-rsa", 3);
    const entries = parseKnownHosts([
        `${hashed("[db.example]:2222")} ssh-ed25519 ${k1.toString("base64")}`,
        `web.example,10.0.0.5 ssh-ed25519 ${k2.toString("base64")}`,
        `@revoked * ssh-rsa ${k3.toString("base64")}`
    ].join("\n"));
    assert.strictEqual(hostKeyName("DB.example", 2222), "[db.example]:2222");
    assert.strictEqual(verify(hostKeyName("db.example", 2222), k1, entries).status, "known");
    assert.strictEqual(verify(hostKeyName("db.example", 22), k1, entries).status, "unknown", "the port is part of the name");
    assert.strictEqual(verify("10.0.0.5", k2, entries).status, "known");
    assert.strictEqual(verify("web.example", k1, entries).status, "changed");
    assert.strictEqual(verify("other.example", k3, entries).status, "revoked");
    assert.match(verify("web.example", k2, entries).fingerprint, /^SHA256:[A-Za-z0-9+/]{43}$/);
});
