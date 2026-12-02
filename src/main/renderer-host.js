// Services of the main process for the window, which runs without Node.js access
// (contextIsolation, sandbox). The window asks through the preload bridge; every request is
// checked here: it must come from the app window, and file writes are limited to the
// settings folder and to files the user opened in the window's editor.
//
// Every operation the window may ask for is a key of `sync` or `calls` below; requests for
// other names are refused and logged.
const { app, ipcMain, shell, clipboard, screen, session, globalShortcut } = require("electron");
const fs = require("fs");
const os = require("os");
const net = require("net");
const dns = require("dns");
const path = require("path");
const { bytes } = require("../shared/fetch.js");
const { fromWindow } = require("./sender.js");

const MAX_TEXT_BYTES = 16 * 1024 * 1024;

function setup({ getWindow, getSettings, extensions, signale }) {
    const userData = app.getPath("userData");
    // Files the window may write besides the settings folder: those it read for editing
    const writable = new Set();
    const inside = (dir, p) => {
        const rel = path.relative(dir, p);
        return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    };
    const mayWrite = p => inside(userData, path.resolve(p)) || writable.has(path.resolve(p));
    const str = v => {
        if (typeof v !== "string" || !v) throw new Error("Bad path");
        return v;
    };

    // ---- Synchronous requests (startup data, small reads) ----
    const sync = {
        info: () => ({
            version: app.getVersion(),
            locale: app.getLocale(),
            platform: process.platform,
            arch: process.arch,
            isPackaged: app.isPackaged,
            appPath: __dirname.replace(/[\\/]main$/, ""),
            userData,
            downloads: app.getPath("downloads"),
            home: os.homedir(),
            sep: path.sep,
            argv: process.argv,
            env: { APPIMAGE: process.env.APPIMAGE || null },
            versions: process.versions,
            hostname: os.hostname(),
            osType: os.type(),
            osRelease: os.release()
        }),
        uptime: () => os.uptime(),
        readFile: p => {
            p = path.resolve(str(p));
            if (fs.statSync(p).size > MAX_TEXT_BYTES) throw new Error("The file is too large to open");
            return fs.readFileSync(p, "utf-8");
        },
        writeFile: (p, text) => {
            p = str(p);
            if (!mayWrite(p)) throw new Error(`Writing ${p} is not allowed`);
            fs.writeFileSync(p, String(text));
            return true;
        },
        exists: p => fs.existsSync(str(p)),
        readdir: p => fs.readdirSync(str(p)),
        mkdir: p => {
            if (!mayWrite(str(p))) throw new Error(`Creating ${p} is not allowed`);
            fs.mkdirSync(p, { recursive: true });
            return true;
        },
        displays: () => screen.getAllDisplays().length,
        isFullScreen: () => getWindow().isFullScreen(),
        // Themes and keyboard layouts of extensions ("<extension id>/<name>")
        extensionNames: kind => ["themes", "keyboards"].includes(kind) ? extensions.names(kind) : [],
        extensionTheme: name => extensions.theme(str(name)),
        extensionKeyboard: name => extensions.keyboard(str(name)),
        geoip: ip => geo ? geo.get(String(ip)) : null
    };
    const refuse = (kind, op) => signale.warn(`Refused ${kind} request "${String(op).slice(0, 40)}" from the window`);
    ipcMain.on("host:sync", (e, op, ...args) => {
        if (!fromWindow(e) || !Object.hasOwn(sync, op)) {
            refuse("host:sync", op);
            e.returnValue = { error: "Not allowed" };
            return;
        }
        try {
            e.returnValue = { value: sync[op](...args) };
        } catch (err) {
            e.returnValue = { error: err.message, code: err.code };
        }
    });

    // ---- Asynchronous requests ----
    const watchers = new Map();
    let shortcutTriggers = [];
    const calls = {
        // Directory listing with the type, size and date of each entry (one request per folder)
        list: async dir => {
            dir = str(dir);
            const names = await fs.promises.readdir(dir);
            return Promise.all(names.map(async name => {
                try {
                    const st = await fs.promises.lstat(path.join(dir, name));
                    return { name, dir: st.isDirectory(), file: st.isFile(), symlink: st.isSymbolicLink(), size: st.size, mtimeMs: st.mtimeMs };
                } catch (err) {
                    return { name, error: err.code || err.message };
                }
            }));
        },
        // The editor may save the files it opened
        readForEdit: async p => {
            const text = sync.readFile(p);
            writable.add(path.resolve(p));
            return text;
        },
        writeFile: async (p, text) => sync.writeFile(p, text),
        rename: async (from, to) => {
            if (!mayWrite(str(from)) || !mayWrite(str(to))) throw new Error("Not allowed");
            await fs.promises.rename(from, to);
            return true;
        },
        watch: async dir => {
            const id = `${Date.now()}-${Math.random()}`;
            const w = fs.watch(str(dir), (eventType, filename) => {
                const win = getWindow();
                if (win && !win.isDestroyed()) win.webContents.send("host:watch", id, eventType, filename);
            });
            w.on("error", err => {
                const win = getWindow();
                if (win && !win.isDestroyed()) win.webContents.send("host:watch-error", id, err.message);
                w.close();
                watchers.delete(id);
            });
            watchers.set(id, w);
            return id;
        },
        unwatch: async id => {
            const w = watchers.get(id);
            if (w) { w.close(); watchers.delete(id); }
            return true;
        },
        openPath: async p => shell.openPath(str(p)),
        openExternal: async url => {
            if (!/^https?:\/\//i.test(String(url))) throw new Error("Only web addresses can be opened");
            return shell.openExternal(url);
        },
        clipboardRead: async () => clipboard.readText(),
        clipboardWrite: async text => { clipboard.writeText(String(text)); return true; },
        minimize: async () => getWindow().minimize(),
        focus: async () => { app.focus(); return true; },
        setFullScreen: async on => getWindow().setFullScreen(Boolean(on)),
        getBounds: async () => getWindow().getBounds(),
        toggleDevTools: async () => getWindow().webContents.toggleDevTools(),
        relaunch: async () => { app.relaunch(); app.quit(); },
        quit: async () => app.quit(),
        // App shortcuts are global shortcuts while the window has the focus; a press is
        // reported back with the index of the trigger in the list
        registerShortcuts: async triggers => {
            globalShortcut.unregisterAll();
            shortcutTriggers = Array.isArray(triggers) ? triggers.map(String) : [];
            shortcutTriggers.forEach((t, i) => {
                try {
                    globalShortcut.register(t, () => {
                        const win = getWindow();
                        if (win && !win.isDestroyed()) win.webContents.send("host:shortcut", i);
                    });
                } catch (err) {
                    signale.warn(`Shortcut ${t} could not be registered: ${err.message}`);
                }
            });
            return true;
        },
        unregisterShortcuts: async () => { globalShortcut.unregisterAll(); return true; },
        // Time to open a TCP connection, in ms (the network widget's latency)
        ping: (target, port, local) => new Promise((resolve, reject) => {
            const s = new net.Socket();
            const start = process.hrtime.bigint();
            s.connect({ port: Number(port), host: String(target), localAddress: local || undefined, family: 4 }, () => {
                resolve(Number(process.hrtime.bigint() - start) / 1e6);
                s.destroy();
            });
            s.on("error", err => { s.destroy(); reject(err); });
            s.setTimeout(1900, () => { s.destroy(); reject(new Error("Socket timeout")); });
        }),
        lookup: name => new Promise(resolve => dns.lookup(String(name), { family: 4 }, (err, address) => resolve(err ? null : address))),
        // Follows the proxy of the system settings, as the window's own requests would
        externalIp: async timeoutMs => {
            const url = "https://myexternalip.com/json";
            const proxy = /^(?:PROXY|HTTPS) ([\w.:[\]-]+)/.exec(await session.defaultSession.resolveProxy(url));
            const data = await bytes(url, u => u === url, 10000, {
                timeoutMs: Math.min(Number(timeoutMs) || 10000, 30000),
                proxyEnv: proxy ? { HTTPS_PROXY: `http://${proxy[1]}` } : undefined
            });
            const ip = String(JSON.parse(data.toString("utf8")).ip);
            if (!net.isIP(ip)) throw new Error("No address in the answer");
            return { ip };
        },
        username: async () => require("username")(),
        geoipReady: async () => geoReady
    };
    ipcMain.handle("host:call", async (e, op, ...args) => {
        if (!fromWindow(e) || !Object.hasOwn(calls, op)) {
            refuse("host:call", op);
            throw new Error("Not allowed");
        }
        return calls[op](...args);
    });

    // ---- GeoIP database (for the globe and the network widget) ----
    let geo = null;
    const geoReady = (async () => {
        const maxmind = require("maxmind");
        const { updateDatabase } = require("../shared/geoip.js");
        // Stored in the config folder: the package folder is read-only in installed builds
        const geoDir = path.join(userData, "geoIPcache");
        try {
            await updateDatabase(geoDir);
        } catch (err) {
            // An older copy still works
            signale.note(`GeoIP database not updated: ${err.message}`);
        }
        try {
            geo = await maxmind.open(path.join(geoDir, "GeoLite2-City.mmdb"));
            return true;
        } catch (err) {
            signale.note(`GeoIP database not available: ${err.message}`);
            return false;
        }
    })();

    return {
        // Keeps the window at 16:9 when the "keepGeometry" setting is on (see #413), and
        // goes back to the default size when it leaves full screen
        watchWindow(win) {
            // A reload of the interface starts over: its watchers and shortcuts go away
            win.webContents.on("did-start-loading", () => {
                watchers.forEach(w => w.close());
                watchers.clear();
                globalShortcut.unregisterAll();
            });
            let timer = null;
            win.on("resize", () => {
                clearTimeout(timer);
                timer = setTimeout(() => {
                    if (win.isDestroyed() || win.isFullScreen()) return;
                    if (getSettings().keepGeometry === false) return;
                    if (win.isMaximized()) {
                        win.unmaximize();
                        win.setFullScreen(true);
                        return;
                    }
                    const [w, h] = win.getSize();
                    const side = Math.max(w, h);
                    win.setSize(side, Math.round(side * 9 / 16));
                }, 100);
            });
            win.on("leave-full-screen", () => win.setSize(960, 540));
        }
    };
}

module.exports = { setup };
