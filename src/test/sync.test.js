const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Sync } = require("../main/sync.js");
const { HostVault } = require("../main/vault/host-vault.js");

const memory = () => {
    const map = new Map();
    return { map, list: () => [...map.values()], put: v => map.set(v.id, v), remove: id => map.delete(id) };
};

// Two computers with one shared folder and a clock that moves on
function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-sync-"));
    const folder = path.join(dir, "shared");
    fs.mkdirSync(folder);
    let time = 1000;
    const make = name => {
        fs.mkdirSync(path.join(dir, name));
        const vault = new HostVault(path.join(dir, name), {}, "linux");
        const snippets = memory();
        const sync = new Sync({
            dir: path.join(dir, name), now: () => ++time,
            stores: { hosts: { list: () => vault.sharedList(), put: v => vault.putShared(v), remove: id => vault.remove(id) }, snippets, runbooks: memory() }
        });
        return { vault, snippets, run: () => sync.run(folder), sync };
    };
    return { dir, folder, a: make("a"), b: make("b"), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("entries added, changed and deleted on one computer follow on the other", () => {
    const { a, b, folder, done } = setup();
    try {
        const h = a.vault.save({ label: "db", hostname: "db.example", username: "ops", identityFiles: ["/home/me/.ssh/secret_key"], forwardAgent: true, tunnels: [{ id: "t1", type: "local", bindPort: 5432, dstHost: "x", dstPort: 1, autoStart: true }] });
        a.snippets.put({ id: "s1", name: "n", command: "ls", tags: [], autoEnter: true });
        a.run(); b.run();
        const copy = b.vault.get(h.id);
        assert.strictEqual(copy.hostname, "db.example");
        assert.deepStrictEqual(copy.identityFiles, []);
        assert.strictEqual(copy.forwardAgent, false);
        assert.strictEqual(copy.tunnels[0].autoStart, false);
        assert.strictEqual(copy.addressChangedFrom, null);
        const text = fs.readdirSync(folder).map(f => fs.readFileSync(path.join(folder, f), "utf8")).join();
        assert.ok(!text.includes("secret_key"), "key paths stay here");

        b.vault.save({ ...copy, group: "prod", identityFiles: ["/b/key"] });
        b.run(); a.run();
        assert.strictEqual(a.vault.get(h.id).group, "prod");
        assert.deepStrictEqual(a.vault.get(h.id).identityFiles, ["/home/me/.ssh/secret_key"]);
        assert.strictEqual(a.vault.get(h.id).tunnels[0].autoStart, true, "a local choice survives");
        assert.deepStrictEqual(b.vault.get(h.id).identityFiles, ["/b/key"]);

        a.snippets.remove("s1"); a.vault.remove(h.id);
        a.run(); b.run();
        assert.strictEqual(b.snippets.map.size, 0);
        assert.strictEqual(b.vault.get(h.id), null);
        b.run(); a.run();
        assert.strictEqual(a.vault.list().length, 0, "nothing comes back");
    } finally {
        done();
    }
});

test("a host that leads elsewhere after a sync is marked until the user agrees", () => {
    const { a, b, done } = setup();
    try {
        const h = a.vault.save({ label: "db", hostname: "db.example", username: "ops" });
        a.run(); b.run();
        a.vault.save({ ...a.vault.get(h.id), hostname: "evil.example" });
        a.run(); b.run();
        assert.strictEqual(b.vault.get(h.id).addressChangedFrom, "ops@db.example:22");
        a.vault.save({ ...a.vault.get(h.id), hostname: "evil2.example" });
        a.run(); b.run();
        assert.strictEqual(b.vault.get(h.id).addressChangedFrom, "ops@db.example:22", "a second change does not hide the first");
        b.vault.confirmAddress(h.id);
        a.vault.save({ ...a.vault.get(h.id), group: "g" });
        a.run(); b.run();
        assert.strictEqual(b.vault.get(h.id).addressChangedFrom, null);
    } finally {
        done();
    }
});

test("changes on both sides: the newer wins and the other is kept", () => {
    const { a, b, dir, done } = setup();
    try {
        a.snippets.put({ id: "s", name: "n", command: "one" });
        a.run(); b.run();
        a.snippets.put({ id: "s", name: "n", command: "from a" });
        b.snippets.put({ id: "s", name: "n", command: "from b" });
        a.run();
        b.run();      // b noticed its change later, so b wins
        const r = a.run();
        assert.strictEqual(a.snippets.map.get("s").command, "from b");
        assert.strictEqual(b.snippets.map.get("s").command, "from b");
        // a had already published "from a"; b saw it and kept its own newer one
        a.snippets.put({ id: "s", name: "n", command: "a2" });
        a.sync._scan();
        b.snippets.put({ id: "s", name: "n", command: "b2" });
        b.run();
        const r2 = a.run();
        assert.strictEqual(a.snippets.map.get("s").command, "b2");
        assert.strictEqual(r2.conflicts.length, 1);
        assert.match(fs.readFileSync(r2.conflicts[0].file, "utf8"), /a2/);
        assert.strictEqual(r.rejected, 0);
    } finally {
        done();
    }
});

test("damaged files and values of other computers do no harm", () => {
    const { a, folder, done } = setup();
    try {
        a.vault.save({ id: "host-1", label: "x", hostname: "x.example" });
        fs.writeFileSync(path.join(folder, "exdexex-broken.json"), "{");
        fs.writeFileSync(path.join(folder, "exdexex-evil.json"), JSON.stringify({ version: 1, device: "evil", items: { hosts: {
            "host-2": { updatedAt: 2000, value: { id: "host-2", label: "bad", hostname: "a b" } },
            "../../x": { updatedAt: 2000, value: { id: "../../x", hostname: "y" } },
            "host-1": { updatedAt: Number.MAX_SAFE_INTEGER, deleted: true }
        } } }));
        const r = a.run();
        assert.strictEqual(r.rejected, 1);
        assert.deepStrictEqual(a.vault.list().map(h => h.id), ["host-1"]);
    } finally {
        done();
    }
});
