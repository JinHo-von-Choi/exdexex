// Requests of the window about extensions
const { app, ipcMain, dialog } = require("electron");
const fs = require("fs");
const path = require("path");
const { fromWindow } = require("../sender.js");
const { ExtensionManager } = require("./manager.js");
const { Catalog } = require("./catalog.js");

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
    const refresh = async () => {
        const index = await catalog.fetchIndex(manager.state.catalogSerial);
        const revoked = manager.acceptIndex(index);
        const win = getWindow();
        if (revoked.length && win && !win.isDestroyed()) win.webContents.send("extensions:revoked", revoked.map(r => ({ id: r.id, name: r.name, reason: r.revoked })));
        return index;
    };

    handle("list", () => ({ disabled: manager.disabled, installed: manager.list() }));
    handle("enable", (id, on) => manager.setEnabled(String(id), on));
    handle("remove", id => manager.remove(String(id)));
    handle("catalog", async () => {
        const index = await refresh();
        return index.packages.map(p => ({ ...p, url: undefined, installed: (manager.state.installed[p.id] || {}).version || null, revoked: index.revoked.some(r => r.id === p.id && (!r.versions || r.versions.includes(p.version))) }));
    });
    // Choosing a package: the window shows what it contains and asks, then calls "install"
    handle("open-file", async () => {
        const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), { properties: ["openFile"], filters: [{ name: "exDEXex extension", extensions: ["exdexext"] }] });
        if (canceled || !filePaths.length) return null;
        if (fs.statSync(filePaths[0]).size > MAX_FILE) throw new Error("The file is too large");
        return offer(fs.readFileSync(filePaths[0]));
    });
    handle("open-catalog", async id => {
        const entry = (manager.catalog || await refresh()).packages.find(p => p.id === id);
        if (!entry) throw new Error("The catalog has no such package");
        return offer(await catalog.fetchPackage(entry));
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
