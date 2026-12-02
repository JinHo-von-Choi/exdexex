// Installed extensions: userData/extensions/<id>/<version>/ with the files of the package,
// and extensions.json with their state.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { readPackage, checkFiles, checkTheme, checkKeyboard, fontFile, themeFonts, MANIFEST } = require("./package.js");
const { revokedReason, newer } = require("./catalog.js");
const { zip } = require("../../shared/zip.js");

const CONTENT_KINDS = ["themes", "keyboards", "snippets", "runbooks", "widgets"];

class ExtensionManager {
    // disabled: started with --disable-extensions
    constructor({ dir, appVersion, builtinFonts = [], disabled = false, log = () => {} }) {
        this.dir = path.join(dir, "extensions");
        this.stateFile = path.join(dir, "extensions.json");
        this.appVersion = appVersion;
        this.builtinFonts = builtinFonts;
        this.disabled = disabled;
        this.log = log;
        this.loaded = new Map();      // id -> checked package
        // Last accepted index of this run, by source ("main", "team")
        this.catalogs = {};
        this.state = { installed: {}, serials: {}, approved: [], revoked: {} };
        try {
            Object.assign(this.state, JSON.parse(fs.readFileSync(this.stateFile, "utf8")));
        } catch (e) {
            // nothing installed yet
        }
        fs.rmSync(path.join(this.dir, ".staging"), { recursive: true, force: true });
        for (const id of Object.keys(this.state.installed)) this._load(id);
    }

    _save() {
        const tmp = `${this.stateFile}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, this.stateFile);
    }

    _folder(id, version) {
        return path.join(this.dir, id, version);
    }

    // The files on disk are checked again at every start
    _load(id) {
        const entry = this.state.installed[id];
        try {
            const root = this._folder(id, entry.version);
            const files = new Map();
            const walk = rel => {
                for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
                    const name = rel ? `${rel}/${e.name}` : e.name;
                    if (e.isDirectory()) walk(name);
                    else if (e.isFile()) files.set(name, fs.readFileSync(path.join(root, name)));
                    else throw new Error(`${name} is not a regular file`);
                }
            };
            walk("");
            const pkg = checkFiles(files, this.appVersion);
            if (pkg.manifest.id !== id || pkg.manifest.version !== entry.version) throw new Error("The files belong to another package");
            this.loaded.set(id, pkg);
        } catch (e) {
            this.log(`Extension ${id}: ${e.message}`);
            this.loaded.delete(id);
        }
    }

    _active(id) {
        const entry = this.state.installed[id];
        return !this.disabled && entry && entry.enabled && !this._revoked(id, entry.version) ? this.loaded.get(id) || null : null;
    }

    _revoked(id, version) {
        return Object.values(this.state.revoked).map(list => revokedReason(list, id, version)).find(Boolean) || null;
    }

    // Packages of all accepted catalogs; source: "main" or "team"
    _listed() {
        return Object.entries(this.catalogs).flatMap(([source, index]) => index.packages.map(p => Object.assign({ source }, p)));
    }

    list() {
        return Object.entries(this.state.installed).map(([id, entry]) => {
            const pkg = this.loaded.get(id);
            const update = this._listed().find(p => p.id === id && newer(p.version, entry.version));
            return {
                id, version: entry.version, enabled: entry.enabled, signed: entry.signed,
                name: pkg ? pkg.manifest.name : id, publisher: pkg ? pkg.manifest.publisher : entry.publisher,
                description: pkg ? pkg.manifest.description : "", license: pkg ? pkg.manifest.license : "",
                permissions: pkg ? pkg.permissions : [],
                contents: pkg ? CONTENT_KINDS.filter(k => pkg.content[k].length) : [],
                broken: !pkg, revoked: this._revoked(id, entry.version),
                update: update ? update.version : null
            };
        });
    }

    // Reads a package file. Returns what the user has to confirm before install():
    // { manifest fields, contents, permissions, newPermissions, replaces, signed }
    inspect(data) {
        const pkg = readPackage(data, this.appVersion);
        const { id, version, publisher } = pkg.manifest;
        const sha256 = crypto.createHash("sha256").update(data).digest("hex");
        const listed = this._listed().some(p => p.id === id && p.version === version && p.sha256 === sha256);
        const revoked = this._revoked(id, version);
        if (revoked) throw new Error(`This package was withdrawn: ${revoked}`);
        const current = this.state.installed[id];
        if (current && current.publisher !== publisher) throw new Error(`${id} is already installed from another publisher (${current.publisher})`);
        const old = current && this.loaded.get(id) ? this.loaded.get(id).permissions : [];
        return {
            id, version, publisher, name: pkg.manifest.name, description: pkg.manifest.description, license: pkg.manifest.license,
            contents: CONTENT_KINDS.filter(k => pkg.content[k].length),
            permissions: pkg.permissions, newPermissions: pkg.permissions.filter(p => !old.includes(p)),
            replaces: current ? current.version : null, signed: Boolean(listed), sha256
        };
    }

    // Unpacks next to the installed packages and moves the folder into place in one step
    install(data, expectedSha256, allowUnsigned) {
        const info = this.inspect(data);
        if (info.sha256 !== expectedSha256) throw new Error("The file changed after it was checked");
        if (!info.signed && !allowUnsigned) throw new Error("unsigned");
        const pkg = readPackage(data, this.appVersion);
        const staging = path.join(this.dir, ".staging", `${info.id}-${crypto.randomUUID()}`);
        const target = this._folder(info.id, info.version);
        try {
            for (const [name, content] of pkg.files) {
                const file = path.join(staging, ...name.split("/"));
                fs.mkdirSync(path.dirname(file), { recursive: true });
                fs.writeFileSync(file, content, { mode: 0o644, flag: "wx" });
            }
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.rmSync(target, { recursive: true, force: true });
            fs.renameSync(staging, target);
        } finally {
            fs.rmSync(staging, { recursive: true, force: true });
        }
        const old = this.state.installed[info.id];
        this.state.installed[info.id] = { version: info.version, publisher: info.publisher, enabled: true, signed: info.signed, sha256: info.sha256 };
        this._save();
        if (old && old.version !== info.version) fs.rmSync(this._folder(info.id, old.version), { recursive: true, force: true });
        this._load(info.id);
        return info;
    }

    // The team's catalog was changed or taken away in the settings
    forgetCatalog(source) {
        delete this.catalogs[source];
        delete this.state.serials[source];
        delete this.state.revoked[source];
        this._save();
    }

    setEnabled(id, on) {
        if (!Object.hasOwn(this.state.installed, id)) return false;
        this.state.installed[id].enabled = Boolean(on);
        this._save();
        return true;
    }

    remove(id) {
        if (!Object.hasOwn(this.state.installed, id)) return false;
        delete this.state.installed[id];
        this._save();
        this.loaded.delete(id);
        fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
        return true;
    }

    // Takes a new index: remembers its serial and withdrawn packages. Returns the installed
    // packages that are withdrawn now and were not before.
    acceptIndex(index, source = "main") {
        const before = new Set(this.list().filter(e => e.revoked).map(e => e.id));
        this.catalogs[source] = index;
        this.state.serials[source] = index.serial;
        this.state.revoked[source] = index.revoked;
        this._save();
        return this.list().filter(e => e.revoked && !before.has(e.id));
    }

    // ---- What the window uses. Names are "<extension id>/<name>". ----

    _find(kind, name) {
        const i = String(name).indexOf("/");
        const id = String(name).slice(0, i);
        const pkg = i > 0 ? this._active(id) : null;
        return pkg ? { id, pkg, item: pkg.content[kind].find(x => x.name === name.slice(i + 1)) } : null;
    }

    names(kind) {
        return Object.keys(this.state.installed).flatMap(id => {
            const pkg = this._active(id);
            return pkg ? pkg.content[kind].map(x => `${id}/${x.name}`) : [];
        });
    }

    // { theme, fonts: { file name: path } } or null
    theme(name) {
        const f = this._find("themes", name);
        if (!f || !f.item) return null;
        const root = this._folder(f.id, f.pkg.manifest.version);
        const fonts = {};
        for (const font of f.pkg.manifest.contributes.fonts) fonts[path.posix.basename(font)] = path.join(root, font);
        return { theme: f.item.theme, fonts };
    }

    keyboard(name) {
        const f = this._find("keyboards", name);
        return f && f.item ? f.item.keyboard : null;
    }

    _all(kind) {
        return Object.keys(this.state.installed).flatMap(id => {
            const pkg = this._active(id);
            return pkg ? pkg.content[kind].map((x, i) => Object.assign({ id: `${id}:${kind}:${i}`, source: { id, name: pkg.manifest.name } }, x)) : [];
        });
    }

    // Snippets and runbooks of extensions are shown in full before their first run
    _approvalKey(x) {
        const { approved, ...content } = x;
        return crypto.createHash("sha256").update(JSON.stringify(content)).digest("hex");
    }

    snippets() { return this._all("snippets").map(s => Object.assign({}, s, { approved: this.state.approved.includes(this._approvalKey(s)) })); }
    runbooks() { return this._all("runbooks").map(r => Object.assign({}, r, { approved: this.state.approved.includes(this._approvalKey(r)) })); }

    approve(itemId) {
        const item = [...this._all("snippets"), ...this._all("runbooks")].find(x => x.id === itemId);
        if (!item) return false;
        const key = this._approvalKey(item);
        if (!this.state.approved.includes(key)) {
            this.state.approved = [...this.state.approved.slice(-499), key];
            this._save();
        }
        return true;
    }

    widgets() {
        return Object.keys(this.state.installed).flatMap(id => {
            const pkg = this._active(id);
            return pkg ? pkg.content.widgets.map(w => Object.assign({ extension: id, extensionName: pkg.manifest.name }, w)) : [];
        });
    }

    // File of an active extension's widget folder, for the exdexext: protocol
    widgetFile(id, name) {
        const pkg = this._active(id);
        return pkg && name.startsWith("widgets/") && pkg.files.has(name) ? pkg.files.get(name) : null;
    }

    // ---- Export ----

    // Package with a theme, keyboard layout, snippets or runbooks of this user.
    // fontPath(file): path of a font file, or null
    exportPackage({ id, name, version, publisher, license, description, theme, keyboard, snippets, runbooks }, fontPath) {
        const files = new Map();
        const contributes = {};
        const json = v => Buffer.from(JSON.stringify(v, null, 2) + "\n");
        if (theme) {
            checkTheme(theme.data, theme.name);
            files.set("themes/theme.json", json(theme.data));
            contributes.themes = [{ name: theme.name.replace(/^.*\//, "").replace(/[^\w -]/g, "-"), file: "themes/theme.json" }];
            for (const font of themeFonts(theme.data)) {
                const file = fontFile(font);
                if (this.builtinFonts.includes(file)) continue;
                const source = fontPath(file);
                if (!source) throw new Error(`The font ${font} of the theme was not found`);
                files.set(`fonts/${file}`, fs.readFileSync(source));
                contributes.fonts = [...(contributes.fonts || []), `fonts/${file}`];
            }
        }
        if (keyboard) {
            checkKeyboard(keyboard.data, keyboard.name);
            files.set("keyboards/keyboard.json", json(keyboard.data));
            contributes.keyboards = [{ name: keyboard.name.replace(/^.*\//, "").replace(/[^\w -]/g, "-"), file: "keyboards/keyboard.json" }];
        }
        if (snippets && snippets.length) {
            files.set("snippets.json", json(snippets.map(s => ({ name: s.name, command: s.command, tags: s.tags || [] }))));
            contributes.snippets = ["snippets.json"];
        }
        (runbooks || []).forEach((r, i) => {
            files.set(`runbooks/${i + 1}.json`, json({ name: r.name, description: r.description || undefined, tags: r.tags, inputs: r.inputs, steps: r.steps }));
            contributes.runbooks = [...(contributes.runbooks || []), `runbooks/${i + 1}.json`];
        });
        const manifest = { id, name, version, publisher, description: description || undefined, license, engines: { exdexex: `>=${this.appVersion.split("-")[0]}` }, contributes };
        const data = zip(new Map([[MANIFEST, json(manifest)], ...files]));
        readPackage(data, this.appVersion);   // what is exported can be installed
        return data;
    }
}

module.exports = { ExtensionManager };
