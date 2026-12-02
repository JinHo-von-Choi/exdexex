const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { HostVault } = require("../main/vault/host-vault.js");

// safeStorage that reports the given Linux backend and "encrypts" by base64 only
const fakeSafeStorage = backend => ({
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: async s => Buffer.from(Buffer.from(s).toString("base64")),
    decryptStringAsync: async b => ({ result: Buffer.from(b.toString(), "base64").toString(), shouldReEncrypt: false })
});

test("without a real keyring, secrets need the master password and are never stored in clear", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-vault-"));
    try {
        const v = new HostVault(dir, fakeSafeStorage("basic_text"), "linux");
        assert.strictEqual(await v.osProtectionAvailable(), false);
        await assert.rejects(v.create(), /master password/);
        const host = v.save({ label: "db", hostname: "db.example", username: "ops" });
        v.save({ label: "web", hostname: "web.example" });
        assert.strictEqual(v.list().length, 2, "hosts saved without an id get their own id");
        await v.create("master pw");
        v.setSecrets(host.id, { password: "hunter2-secret" });
        for (const f of fs.readdirSync(dir)) {
            assert.ok(!fs.readFileSync(path.join(dir, f), "utf8").includes("hunter2-secret"), f);
            // Windows has no POSIX permission bits; the files are private through the profile folder
            if (process.platform !== "win32") assert.strictEqual(fs.statSync(path.join(dir, f)).mode & 0o077, 0, `${f} is private`);
        }

        const again = new HostVault(dir, fakeSafeStorage("basic_text"), "linux");
        assert.strictEqual(await again.status(), "locked");
        assert.strictEqual(again.getSecrets(host.id), null);
        await assert.rejects(again.unlock("wrong"), /Wrong password/);
        await again.unlock("master pw");
        assert.deepStrictEqual(again.getSecrets(host.id), { password: "hunter2-secret" });
        assert.strictEqual(again.list()[0].hostname, "db.example");
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("with a real keyring the OS protects the key and no password is asked", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-vault-"));
    try {
        const v = new HostVault(dir, fakeSafeStorage("gnome_libsecret"), "linux");
        await v.create();
        v.setSecrets("host-1", { password: "x" });
        const again = new HostVault(dir, fakeSafeStorage("gnome_libsecret"), "linux");
        assert.strictEqual(await again.status(), "unlocked");
        const offline = new HostVault(dir, fakeSafeStorage("basic_text"), "linux");
        assert.strictEqual(await offline.status(), "os-unavailable");
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("jump hosts are followed in order, and a route that cannot be followed is an error", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-vault-"));
    try {
        const v = new HostVault(dir, fakeSafeStorage("basic_text"), "linux");
        const save = (id, extra) => v.save(Object.assign({ id, label: id, hostname: `${id}.example` }, extra));
        save("a"); save("b", { jumpHostId: "x" }); save("x");
        save("t", { jumpHostIds: ["a", "b"] });
        const route = p => (p ? [p.label, ...route(p.jump)] : []);
        assert.deepStrictEqual(route(v.profile("t")), ["t", "b", "a"]);
        assert.deepStrictEqual(route(v.profile("b")), ["b", "x"], "a host used as a hop keeps its own route");
        save("x", { jumpHostId: "b" });
        assert.match(v.profile("b").jumpError, /loop/);
        save("gone", { jumpHostId: "nobody" });
        assert.match(v.profile("gone").jumpError, /does not exist/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
