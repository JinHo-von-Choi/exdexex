// Settings sync through a folder the user shares between computers (Syncthing, a cloud
// drive, a Git working copy). Each computer writes only its own file there, so the sync
// service never sees two versions of one file; every computer reads all files and takes the
// newest version of each entry.
//
// Synced: saved hosts, snippets and runbooks. Not synced: passwords and passphrases, key file
// paths, known hosts, agent forwarding and tunnels that start by themselves.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PREFIX = "exdexex-";
const MAX_FILE = 8 * 1024 * 1024;
const FUTURE_MS = 24 * 60 * 60 * 1000;
const KINDS = ["hosts", "snippets", "runbooks"];
const ID = /^[\w-]{1,64}$/;

// Same text for the same content, whatever the order of the keys
const stable = v => Array.isArray(v) ? `[${v.map(stable).join()}]`
    : v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}` : JSON.stringify(v === undefined ? null : v);
const hash = value => crypto.createHash("sha256").update(stable(value)).digest("hex");

function writeAtomic(file, text) {
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
}

class Sync {
    // stores: { hosts: { list(): [value with id], put(value), remove(id) }, snippets..., runbooks... }
    // list() returns what is shared; put() checks a value from another computer
    constructor({ dir, stores, now = () => Date.now() }) {
        this.stateFile = path.join(dir, "sync-state.json");
        this.conflictDir = path.join(dir, "sync-conflicts");
        this.stores = stores;
        this.now = now;
        this.state = { device: crypto.randomUUID(), entries: {} };
        try { Object.assign(this.state, JSON.parse(fs.readFileSync(this.stateFile, "utf8"))); } catch (e) { /* first time */ }
        for (const k of KINDS) this.state.entries[k] = this.state.entries[k] || {};
    }

    // Notes what changed here since the last time: new content gets the current time, an entry
    // that is gone a mark that it was deleted
    _scan() {
        for (const kind of KINDS) {
            const entries = this.state.entries[kind];
            const list = this.stores[kind].list();
            const present = new Set(list.map(v => v.id));
            for (const value of list) {
                const h = hash(value);
                const e = entries[value.id];
                if (!e || e.deleted || e.hash !== h) entries[value.id] = { updatedAt: this.now(), hash: h, changedHere: true };
            }
            for (const [id, e] of Object.entries(entries)) {
                if (!present.has(id) && !e.deleted) entries[id] = { updatedAt: this.now(), deleted: true, changedHere: true };
            }
        }
    }

    _own() {
        const items = {};
        for (const kind of KINDS) {
            const values = new Map(this.stores[kind].list().map(v => [v.id, v]));
            items[kind] = Object.fromEntries(Object.entries(this.state.entries[kind]).map(([id, e]) =>
                [id, e.deleted ? { updatedAt: e.updatedAt, deleted: true } : { updatedAt: e.updatedAt, value: values.get(id) }]));
        }
        return { version: 1, device: this.state.device, items };
    }

    _others(folder) {
        const out = [];
        for (const name of fs.readdirSync(folder)) {
            if (!name.startsWith(PREFIX) || !name.endsWith(".json") || name === `${PREFIX}${this.state.device}.json`) continue;
            try {
                const file = path.join(folder, name);
                if (fs.statSync(file).size > MAX_FILE) continue;
                const data = JSON.parse(fs.readFileSync(file, "utf8"));
                if (data.version === 1 && typeof data.device === "string" && data.items) out.push(data);
            } catch (e) {
                // being written by the sync service, or not ours
            }
        }
        return out;
    }

    // Returns { applied, removed, conflicts: [{ kind, name, file }], rejected }
    run(folder) {
        const result = { applied: 0, removed: 0, conflicts: [], rejected: 0 };
        if (!fs.statSync(folder).isDirectory()) throw new Error("The sync folder is not a folder");
        this._scan();
        const newest = {};
        for (const other of this._others(folder)) {
            for (const kind of KINDS) {
                for (const [id, e] of Object.entries(other.items[kind] || {})) {
                    if (!ID.test(id) || !e || !Number.isSafeInteger(e.updatedAt) || e.updatedAt > this.now() + FUTURE_MS) continue;
                    const key = `${kind}/${id}`;
                    const best = newest[key];
                    if (!best || e.updatedAt > best.updatedAt || (e.updatedAt === best.updatedAt && other.device > best.device)) {
                        newest[key] = { kind, id, updatedAt: e.updatedAt, deleted: e.deleted === true, value: e.value, device: other.device };
                    }
                }
            }
        }
        for (const e of Object.values(newest)) {
            const store = this.stores[e.kind];
            const mine = this.state.entries[e.kind][e.id];
            if (mine && mine.updatedAt >= e.updatedAt) continue;
            const current = store.list().find(v => v.id === e.id);
            // Changed here and there since the computers last saw each other: the newer one
            // wins, the other is kept in a file
            if (mine && mine.changedHere && current && (e.deleted || hash(current) !== hash(e.value))) {
                fs.mkdirSync(this.conflictDir, { recursive: true, mode: 0o700 });
                const file = path.join(this.conflictDir, `${e.kind}-${e.id}-${this.now()}.json`);
                writeAtomic(file, JSON.stringify(current, null, 2));
                result.conflicts.push({ kind: e.kind, name: current.label || current.name || e.id, file });
            }
            if (e.deleted) {
                if (current) { store.remove(e.id); result.removed++; }
                this.state.entries[e.kind][e.id] = { updatedAt: e.updatedAt, deleted: true };
                continue;
            }
            try {
                if (!e.value || e.value.id !== e.id) throw new Error("wrong id");
                if (!current || hash(current) !== hash(e.value)) { store.put(e.value); result.applied++; }
            } catch (err) {
                result.rejected++;
                continue;
            }
            const stored = store.list().find(v => v.id === e.id);
            this.state.entries[e.kind][e.id] = { updatedAt: e.updatedAt, hash: hash(stored) };
        }
        // What is now in the folder is known to the others
        const own = JSON.stringify(this._own());
        const file = path.join(folder, `${PREFIX}${this.state.device}.json`);
        let before = null;
        try { before = fs.readFileSync(file, "utf8"); } catch (e) { /* first time */ }
        if (before !== own) writeAtomic(file, own);
        for (const kind of KINDS) for (const e of Object.values(this.state.entries[kind])) delete e.changedHere;
        writeAtomic(this.stateFile, JSON.stringify(this.state));
        return result;
    }

    // Takes this computer's file out of the folder
    leave(folder) {
        fs.rmSync(path.join(folder, `${PREFIX}${this.state.device}.json`), { force: true });
    }
}

module.exports = { Sync, hash };
