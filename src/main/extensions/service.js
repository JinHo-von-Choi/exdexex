// Requests of the window about extensions
const { app, ipcMain, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const { fromWindow } = require("../sender.js");
const { ExtensionManager } = require("./manager.js");
const { Catalog, TeamCatalog } = require("./catalog.js");

const MAX_FILE = 8 * 1024 * 1024;

function setup({ getWindow, getSettings, signale, fontsDir, innerFontsDir }) {
    const manager = new ExtensionManager({
        dir: app.getPath("userData"),
        appVersion: app.getVersion(),
        builtinFonts: fs.readdirSync(innerFontsDir),
        disabled: process.argv.includes("--disable-extensions"),
        log: text => signale.warn(text)
    });
    // A local index can be used from the source tree only, for the integration test
    const catalog = new Catalog({ testIndex: !app.isPackaged && process.env.EXDEXEX_CATALOG || null });
    const pending = new Map();     // sha256 -> package file the user is asked about

    const handle = (name, fn) => ipcMain.handle(`extensions:${name}`, async (e, ...args) => {
        if (!fromWindow(e)) throw new Error("Not allowed");
        return fn(...args);
    });
    const unsignedAllowed = () => getSettings().developerExtensions === true;

    const offer = data => {
        const info = manager.inspect(data);
        pending.clear();
        pending.set(info.sha256, data);
        return Object.assign({ unsignedAllowed: unsignedAllowed() }, info);
    };
    // The team's catalog from the settings (teamFolder, teamKey); another one starts over
    const teamCatalog = () => {
        const { teamFolder, teamKey } = getSettings();
        const used = teamFolder && teamKey ? `${teamFolder}\n${teamKey}` : null;
        if ((manager.state.team || null) !== used) {
            manager.forgetCatalog("team");
            manager.state.team = used;
        }
        return used ? new TeamCatalog(String(teamFolder), teamKey) : null;
    };
    // Each catalog on its own: one that cannot be read does not hide the other
    const refresh = async () => {
        const sources = { main: catalog, team: teamCatalog() };
        const errors = [];
        const revoked = [];
        for (const [source, c] of Object.entries(sources)) {
            if (!c) continue;
            try {
                revoked.push(...manager.acceptIndex(await c.fetchIndex(manager.state.serials[source] || 0), source));
            } catch (err) {
                delete manager.catalogs[source];
                errors.push(`${source}: ${err.message}`);
            }
        }
        const win = getWindow();
        if (revoked.length && win && !win.isDestroyed()) win.webContents.send("extensions:revoked", revoked.map(r => ({ id: r.id, name: r.name, reason: r.revoked })));
        return errors;
    };
    const entryOf = id => manager._listed().find(p => p.id === id);

    handle("list", () => ({ disabled: manager.disabled, installed: manager.list() }));
    handle("enable", (id, on) => manager.setEnabled(String(id), on));
    handle("remove", id => manager.remove(String(id)));
    handle("catalog", async () => {
        const errors = await refresh();
        return {
            errors,
            packages: manager._listed().map(p => ({ ...p, url: undefined, installed: (manager.state.installed[p.id] || {}).version || null, revoked: Boolean(manager._revoked(p.id, p.version)) }))
        };
    });
    // Choosing a package: the window shows what it contains and asks, then calls "install"
    handle("open-file", async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { properties: ["openFile"], filters: [{ name: "exDEXex extension", extensions: ["exdexext"] }] });
        if (canceled || !filePaths.length) return null;
        if (fs.statSync(filePaths[0]).size > MAX_FILE) throw new Error("The file is too large");
        return offer(fs.readFileSync(filePaths[0]));
    });
    handle("open-catalog", async id => {
        if (!entryOf(id)) await refresh();
        const entry = entryOf(id);
        if (!entry) throw new Error("The catalog has no such package");
        return offer(await (entry.source === "team" ? teamCatalog() : catalog).fetchPackage(entry));
    });
    handle("install", sha256 => {
        const data = pending.get(sha256);
        if (!data) throw new Error("No package to install");
        pending.clear();
        const info = manager.install(data, sha256, unsignedAllowed());
        signale.success(`Extension ${info.id} ${info.version} installed`);
        return info;
    });
    handle("approve", id => manager.approve(String(id)));
    handle("runbooks", () => manager.runbooks());
    handle("widgets", () => manager.widgets());
    handle("export", async spec => {
        const fontPath = file => [path.join(fontsDir, file), ...Object.values((spec.theme && manager.theme(spec.theme.name) || { fonts: {} }).fonts).filter(f => path.basename(f) === file)].find(f => fs.existsSync(f)) || null;
        const data = manager.exportPackage(spec, fontPath);
        const { canceled, filePath } = await dialog.showSaveDialog(getWindow(), {
            defaultPath: path.join(app.getPath("documents"), `${spec.id}-${spec.version}.exdexext`),
            filters: [{ name: "exDEXex extension", extensions: ["exdexext"] }]
        });
        if (canceled || !filePath) return null;
        fs.writeFileSync(filePath, data);
        return filePath;
    });

    // With extensions installed, updates and withdrawn packages are looked up after the start
    if (Object.keys(manager.state.installed).length && !manager.disabled) {
        setTimeout(() => refresh().then(() => {
            const updates = manager.list().filter(e => e.update);
            const win = getWindow();
            if (updates.length && win && !win.isDestroyed()) win.webContents.send("extensions:updates", updates.map(u => ({ name: u.name, version: u.update })));
        }).catch(err => signale.note(`Extension catalog: ${err.message}`)), 15000).unref();
    }
    return manager;
}

module.exports = { setup };
