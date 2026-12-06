const signale = require("signale");
const {app, BrowserWindow, dialog, shell} = require("electron");

process.on("uncaughtException", e => {
    signale.fatal(e);
    dialog.showErrorBox("exDEXex crashed", e.message || "Cannot retrieve error message.");
    if (sessions) sessions.closeAll();
    process.exit(1);
});

signale.start(`Starting exDEXex v${app.getVersion()}`);
signale.info(`With Node ${process.versions.node} and Electron ${process.versions.electron}`);
signale.info(`Renderer is Chrome ${process.versions.chrome}`);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    signale.fatal("Error: Another instance of exDEXex is already running. Cannot proceed.");
    app.exit(1);
}

signale.time("Startup");

const electron = require("electron");
const ipc = electron.ipcMain;
const { useWindow, fromWindow } = require("./main/sender.js");
useWindow(() => win);
ipc.handle("get-cli-args", e => fromWindow(e) ? process.argv : []);
const path = require("path");
const url = require("url");
const fs = require("fs");
const which = require("which");
const getShellEnv = require("./shell-env.js");

const LOG_LEVELS = ["debug", "info", "note", "warn", "error", "success", "complete", "pending", "watch"];
ipc.on("log", (e, type, content) => {
    if (!fromWindow(e) || !LOG_LEVELS.includes(type)) return;
    signale[type](String(content));
});

var win, sessions, rendererHost;
const settingsFile = path.join(electron.app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(electron.app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(electron.app.getPath("userData"), "lastWindowState.json");
const themesDir = path.join(electron.app.getPath("userData"), "themes");
const innerThemesDir = path.join(__dirname, "assets/themes");
const kblayoutsDir = path.join(electron.app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(__dirname, "assets/kb_layouts");
const fontsDir = path.join(electron.app.getPath("userData"), "fonts");
const innerFontsDir = path.join(__dirname, "assets/fonts");


// Bypass GPU acceleration blocklist, trading a bit of stability for a great deal of performance, mostly on Linux
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-video-decode");

// HUD widgets: their scheme has to be known before the app is ready
require("./main/extensions/widget-host.js").registerScheme();

// Fix userData folder not setup on Windows
try {
    fs.mkdirSync(electron.app.getPath("userData"));
    signale.info(`Created config dir at ${electron.app.getPath("userData")}`);
} catch(e) {
    signale.info(`Base config dir is ${electron.app.getPath("userData")}`);
}
// Create default settings file
if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(settingsFile, JSON.stringify({
        shell: (process.platform === "win32") ? "powershell.exe" : "bash",
        shellArgs: '',
        shellIntegration: true,
        cwd: electron.app.getPath("userData"),
        keyboard: "en-US",
        theme: "tron",
        language: "auto",
        termFontSize: 15,
        audio: true,
        audioVolume: 1.0,
        disableFeedbackAudio: false,
        clockHours: 24,
        pingAddr: "1.1.1.1",
        nointro: false,
        nocursor: false,
        forceFullscreen: true,
        windowWidth: 1280,
        windowHeight: 720,
        openDevTools: false,
        allowWindowed: false,
        excludeThreadsFromToplist: true,
        hideDotfiles: false,
        reconnectOnStart: true,
        fsListView: false,
        experimentalGlobeFeatures: false,
        experimentalFeatures: false
    }, "", 4));
    signale.info(`Default settings written to ${settingsFile}`);
}
// Default shortcuts. Shortcuts added in later versions are merged into an existing
// shortcuts.json, unless the user already uses their key for something else.
const DEFAULT_SHORTCUTS = [
    { type: "app", trigger: "Ctrl+Shift+C", action: "COPY", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+V", action: "PASTE", enabled: true },
    { type: "app", trigger: "Ctrl+Tab", action: "NEXT_TAB", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Tab", action: "PREVIOUS_TAB", enabled: true },
    { type: "app", trigger: "Ctrl+X", action: "TAB_X", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+T", action: "NEW_TAB", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+W", action: "CLOSE_PANE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+D", action: "SPLIT_RIGHT", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+E", action: "SPLIT_DOWN", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+N", action: "NEXT_PANE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Z", action: "ZOOM_PANE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+B", action: "BROADCAST", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+M", action: "LAYOUT_MODE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Y", action: "KEYBOARD_PEEK", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+O", action: "QUICK_CONNECT", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+J", action: "HOSTS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+R", action: "TUNNELS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+U", action: "SNIPPETS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Up", action: "BLOCK_PREVIOUS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Down", action: "BLOCK_NEXT", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+X", action: "BLOCK_FAILED", enabled: true },
    { type: "app", trigger: "Ctrl+F6", action: "FOCUS_NEXT_AREA", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+F6", action: "FOCUS_PREVIOUS_AREA", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+Q", action: "RUNBOOKS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+A", action: "EXTENSIONS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+S", action: "SETTINGS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+K", action: "SHORTCUTS", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+F", action: "FUZZY_SEARCH", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+G", action: "TERM_SEARCH", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+L", action: "FS_LIST_VIEW", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+H", action: "FS_DOTFILES", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+P", action: "KB_PASSMODE", enabled: true },
    { type: "app", trigger: "Ctrl+Shift+I", action: "DEV_DEBUG", enabled: false },
    { type: "app", trigger: "Ctrl+Shift+F5", action: "DEV_RELOAD", enabled: true },
    { type: "shell", trigger: "Ctrl+Shift+Alt+Space", action: "neofetch", linebreak: true, enabled: false }
];
if (!fs.existsSync(shortcutsFile)) {
    fs.writeFileSync(shortcutsFile, JSON.stringify(DEFAULT_SHORTCUTS, "", 4));
    signale.info(`Default keymap written to ${shortcutsFile}`);
} else {
    try {
        const { mergeShortcuts } = require("./main/shortcuts-migration.js");
        const current = JSON.parse(fs.readFileSync(shortcutsFile, "utf-8"));
        const { list, added, skipped } = mergeShortcuts(current, DEFAULT_SHORTCUTS);
        if (added.length) {
            fs.writeFileSync(shortcutsFile, JSON.stringify(list, "", 4));
            signale.info(`Added new shortcuts: ${added.map(c => `${c.trigger} ${c.action}`).join(", ")}`);
        }
        skipped.forEach(c => signale.warn(`Shortcut ${c.action} not added: ${c.trigger} is already used`));
    } catch (e) {
        signale.warn(`Could not update ${shortcutsFile}: ${e.message}`);
    }
}
//Create default window state file
if(!fs.existsSync(lastWindowStateFile)) {
    fs.writeFileSync(lastWindowStateFile, JSON.stringify({
        useFullscreen: true
    }, "", 4));
    signale.info(`Default last window state written to ${lastWindowStateFile}`);
}

// Copy default themes & keyboard layouts & fonts
signale.pending("Mirroring internal assets...");
try {
    fs.mkdirSync(themesDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerThemesDir).forEach(e => {
    fs.writeFileSync(path.join(themesDir, e), fs.readFileSync(path.join(innerThemesDir, e), {encoding:"utf-8"}));
});
try {
    fs.mkdirSync(kblayoutsDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerKblayoutsDir).forEach(e => {
    fs.writeFileSync(path.join(kblayoutsDir, e), fs.readFileSync(path.join(innerKblayoutsDir, e), {encoding:"utf-8"}));
});
try {
    fs.mkdirSync(fontsDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerFontsDir).forEach(e => {
    fs.writeFileSync(path.join(fontsDir, e), fs.readFileSync(path.join(innerFontsDir, e)));
});

// Version history logging
const versionHistoryPath = path.join(electron.app.getPath("userData"), "versions_log.json");
var versionHistory = fs.existsSync(versionHistoryPath) ? require(versionHistoryPath) : {};
var version = app.getVersion();
if (typeof versionHistory[version] === "undefined") {
	versionHistory[version] = {
		firstSeen: Date.now(),
		lastSeen: Date.now()
	};
} else {
	versionHistory[version].lastSeen = Date.now();
}
fs.writeFileSync(versionHistoryPath, JSON.stringify(versionHistory, 0, 2), {encoding:"utf-8"});

function createWindow(settings) {
    signale.info("Creating window...");

    let display;
    if (!isNaN(settings.monitor)) {
        display = electron.screen.getAllDisplays()[settings.monitor] || electron.screen.getPrimaryDisplay();
    } else {
        display = electron.screen.getPrimaryDisplay();
    }
    let {x, y, width: displayWidth, height: displayHeight} = display.bounds;

    let winWidth, winHeight, winX, winY;
    if (settings.forceFullscreen) {
        winWidth = displayWidth + 1;
        winHeight = displayHeight + 1;
        winX = x;
        winY = y;
    } else if (settings.allowWindowed) {
        winWidth = Number(settings.windowWidth) || 1280;
        winHeight = Number(settings.windowHeight) || 720;
        if (winWidth > displayWidth) winWidth = displayWidth;
        if (winHeight > displayHeight) winHeight = displayHeight;
        winX = x + Math.floor((displayWidth - winWidth) / 2);
        winY = y + Math.floor((displayHeight - winHeight) / 2);
    } else {
        winWidth = displayWidth + 1;
        winHeight = displayHeight + 1;
        winX = x;
        winY = y;
    }

    win = new BrowserWindow({
        title: "exDEXex",
        x: winX,
        y: winY,
        width: winWidth,
        height: winHeight,
        show: false,
        resizable: true,
        movable: settings.allowWindowed || false,
        fullscreen: settings.forceFullscreen || false,
        autoHideMenuBar: true,
        frame: settings.allowWindowed || false,
        backgroundColor: '#000000',
        webPreferences: {
            preload: path.join(__dirname, "preload", "bridge.js"),
            devTools: true,
            // The window has no Node.js: it reaches this process only through the preload
            // bridge (preload/bridge.js, main/renderer-host.js)
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            backgroundThrottling: false,
            webSecurity: true,
            // The preload script also runs in widget frames, to close them off (preload/bridge.js)
            nodeIntegrationInSubFrames: true,
            allowRunningInsecureContent: false,
            experimentalFeatures: settings.experimentalFeatures || false
        }
    });

    rendererHost.watchWindow(win);
    // No direct connections through WebRTC (see also preload/bridge.js)
    win.webContents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");

    win.loadURL(url.format({
        pathname: path.join(__dirname, 'ui.html'),
        protocol: 'file:',
        slashes: true
    }));

    signale.complete("Frontend window created!");
    win.show();
    if (settings.openDevTools) {
        try {
            win.webContents.openDevTools({ mode: 'detach' });
            signale.info('Browser devtools opened (detach mode)');
        } catch (e) {
            signale.warn('Could not open devtools:', e.message || e);
        }
    }
    if (!settings.allowWindowed) {
        win.setResizable(false);
    } else if (!require(lastWindowStateFile)["useFullscreen"]) {
        win.setFullScreen(false);
    }

    signale.watch("Waiting for frontend connection...");
}

app.on('ready', async () => {
    signale.pending(`Loading settings file...`);
    let settings = require(settingsFile);
    // CLI overrides: allow starting windowed with `--windowed` or `-w`
    const cliArgs = process.argv.slice(2);
    if (cliArgs.includes('--windowed') || cliArgs.includes('-w')) {
        signale.info('CLI: --windowed detected; launching windowed');
        settings.forceFullscreen = false;
        settings.allowWindowed = true;
    }
    if (cliArgs.includes('--devtools') || cliArgs.includes('-d')) {
        signale.info('CLI: --devtools detected; opening browser devtools');
        settings.openDevTools = true;
    }
    signale.pending(`Resolving shell path...`);
    settings.shell = await which(settings.shell).catch(e => { throw(e) });
    signale.info(`Shell found at ${settings.shell}`);
    signale.success(`Settings loaded!`);

    if (!require("fs").existsSync(settings.cwd)) throw new Error("Configured cwd path does not exist.");

    // See #366
    let cleanEnv = await getShellEnv(settings.shell).catch(e => { throw e; });

    Object.assign(cleanEnv, {
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        TERM_PROGRAM: "exDEXex",
        TERM_PROGRAM_VERSION: app.getVersion()
    }, settings.env);

    const shellIntegration = require("./main/sessions/shell-integration.js");
    const integrationDir = path.join(electron.app.getPath("userData"), "shell-integration");
    if (settings.shellIntegration !== false) {
        try {
            shellIntegration.copyScripts(integrationDir);
        } catch (err) {
            signale.warn(`Shell integration not available: ${err.message}`);
            settings.shellIntegration = false;
        }
    }

    const { SessionManager } = require("./main/sessions/session-manager.js");
    const { WorkspaceStore } = require("./main/workspace-store.js");
    sessions = new SessionManager();
    const workspaceStore = new WorkspaceStore(path.join(electron.app.getPath("userData"), "workspace.json"));
    // Upper bound on shells, against a runaway loop of new panes
    const MAX_SESSIONS = 64;

    // The window asks for its shells; the app ends when the last one exits
    sessions.onexit = (session, code, signal) => {
        signale.complete(`Shell exited (${session.id.slice(0, 8)})`, code, signal);
        if (sessions.list().length === 0) app.quit();
    };

    // Support for multithreaded systeminformation calls
    signale.pending("Starting multithreaded calls controller...");
    require("./_multithread.js");

    // File, window and network services for the window, and the updater
    const getSettings = () => {
        try {
            return JSON.parse(fs.readFileSync(settingsFile, "utf-8"));
        } catch (e) {
            return {};
        }
    };
    const extensions = require("./main/extensions/service.js").setup({ getWindow: () => win, getSettings, signale, fontsDir, innerFontsDir });
    require("./main/extensions/widget-host.js").setup({ getWindow: () => win, manager: extensions, signale });
    rendererHost = require("./main/renderer-host.js").setup({ getWindow: () => win, getSettings, extensions, signale });
    require("./main/updater-service.js").setup({ getWindow: () => win, signale });

    if (settings.screenReaderMode === true) app.setAccessibilitySupportEnabled(true);
    createWindow(settings);

    let attachedOnce = false;

    ipc.handle("session:list", e => fromWindow(e) ? sessions.list() : []);

    // opts.cwd: starting directory, usually the one of the focused pane
    ipc.handle("session:create", (e, opts) => {
        if (!fromWindow(e)) return null;
        if (sessions.list().length >= MAX_SESSIONS) return null;
        let cwd = opts && typeof opts.cwd === "string" ? opts.cwd : "";
        try {
            if (!cwd || !fs.statSync(cwd).isDirectory()) cwd = settings.cwd;
        } catch (err) {
            cwd = settings.cwd;
        }
        // Arguments from the settings mean the user starts the shell their own way
        const integrated = settings.shellIntegration !== false && !settings.shellArgs
            ? shellIntegration.integrate(settings.shell, cleanEnv, integrationDir) : null;
        const session = sessions.createLocal(Object.assign({
            shell: settings.shell,
            args: settings.shellArgs || "",
            cwd,
            env: cleanEnv
        }, integrated));
        signale.success(`Shell started (${session.id.slice(0, 8)})`);
        return session.id;
    });

    ipc.handle("session:attach", (e, id) => {
        if (!fromWindow(e) || typeof id !== "string") return false;
        const ok = sessions.attach(id, e.sender);
        if (ok && !attachedOnce) {
            attachedOnce = true;
            signale.success("Connected to frontend!");
            signale.timeEnd("Startup");
        }
        return ok;
    });

    ipc.handle("session:close", (e, id) => {
        if (!fromWindow(e) || typeof id !== "string") return false;
        if (!sessions.get(id)) return false;
        sessions.close(id);
        if (sessions.list().length === 0) app.quit();
        return true;
    });

    // ---- SSH: saved hosts, their secrets, connections and remote telemetry ----
    const { HostVault } = require("./main/vault/host-vault.js");
    const { ConnectionPool } = require("./main/sessions/ssh-provider.js");
    const { RemoteCollector } = require("./main/telemetry/remote-collector.js");
    const vault = new HostVault(electron.app.getPath("userData"), electron.safeStorage);

    // Questions to the user (passwords, host keys...) are asked in the window
    const pendingPrompts = new Map();
    // Texts of the main process that the user sees in the window
    const i18n = require("./i18n/index.js");
    const tr = i18n.translator(i18n.pickLanguage(settings.language, app.getLocale()));
    const prompt = request => new Promise(resolve => {
        if (!win || win.isDestroyed()) return resolve(null);
        const id = require("crypto").randomUUID();
        pendingPrompts.set(id, resolve);
        win.webContents.send("ssh:prompt", id, request);
    });
    ipc.handle("ssh:prompt-answer", (e, id, answer) => {
        if (!fromWindow(e)) return false;
        const resolve = pendingPrompts.get(id);
        if (!resolve) return false;
        pendingPrompts.delete(id);
        resolve(answer && typeof answer === "object" ? answer : null);
        return true;
    });

    // Saved secrets need an unlocked store; asking happens only when something is saved or
    // when a store with secrets exists
    // Unlocking is asked once, when a sign-in first needs saved secrets; several panes
    // connecting at the same time share the one question, and a cancel holds for the session
    let unlocking = null, unlockDeclined = false;
    const secrets = {
        // silent: never ask; a locked store then has no secrets
        get: async (id, { silent = false } = {}) => {
            if (!silent && !unlockDeclined && await vault.status() === "locked") {
                unlocking = unlocking || (async () => {
                    const a = await prompt({ type: "vault-unlock" });
                    if (!a) { unlockDeclined = true; return; }
                    try { await vault.unlock(a.value); } catch (err) { signale.warn(err.message); }
                })().finally(() => { unlocking = null; });
                await unlocking;
            }
            return vault.getSecrets(id);
        },
        set: async (id, data) => {
            let status = await vault.status();
            if (status === "empty") {
                if (await vault.osProtectionAvailable()) {
                    await vault.create();
                } else {
                    const a = await prompt({ type: "vault-create" });
                    if (!a) return;
                    await vault.create(a.value);
                }
            } else if (status === "locked") {
                const a = await prompt({ type: "vault-unlock" });
                if (!a) return;
                try { await vault.unlock(a.value); } catch (err) { signale.warn(err.message); return; }
            } else if (status !== "unlocked") {
                signale.warn("The secret store was made with the system key store, which is not available now; the secret is not saved");
                return;
            }
            vault.setSecrets(id, data);
        }
    };
    const pool = new ConnectionPool({
        prompt,
        knownHostsFiles: [path.join(require("os").homedir(), ".ssh", "known_hosts")],
        appKnownHosts: path.join(electron.app.getPath("userData"), "known_hosts"),
        confirmAddress: id => vault.confirmAddress(id),
        secrets: { get: secrets.get, set: (id, data) => { secrets.set(id, data).catch(err => signale.warn(`Could not save the secret: ${err.message}`)); } }
    });

    ipc.handle("hosts:list", e => fromWindow(e) ? vault.list() : []);
    ipc.handle("hosts:save", (e, host) => {
        if (!fromWindow(e)) return null;
        return vault.save(host);
    });
    ipc.handle("hosts:remove", (e, id) => {
        if (!fromWindow(e) || typeof id !== "string") return false;
        vault.remove(id);
        return true;
    });
    ipc.handle("hosts:import-ssh-config", e => {
        if (!fromWindow(e)) return null;
        const { importConfig } = require("./main/vault/ssh-config-import.js");
        const { hosts, skipped } = importConfig();
        let added = 0, updated = 0;
        const byLabel = new Map(vault.list().map(h => [h.label, h]));
        const ids = new Map();
        for (const h of hosts) {
            const existing = byLabel.get(h.alias);
            const saved = vault.save(Object.assign({}, existing, {
                label: h.alias, hostname: h.hostname, port: h.port, username: h.user || "",
                identityFiles: h.identityFiles, forwardAgent: false, jumpHostId: null, jumpHostIds: [],
                group: existing ? existing.group : "ssh config"
            }));
            ids.set(h.alias, saved.id);
            existing ? updated++ : added++;
        }
        // ProxyJump names other Hosts of the file, in the order they are passed
        for (const h of hosts) {
            if (!h.proxyJump) continue;
            const hops = h.proxyJump.split(",").map(name => name.trim()).filter(Boolean).map(name => ids.get(name));
            if (hops.length && hops.every(Boolean)) {
                vault.save(Object.assign({}, vault.get(ids.get(h.alias)), hops.length > 1 ? { jumpHostIds: hops } : { jumpHostId: hops[0] }));
            } else skipped.push({ reason: "proxyjump-unknown", value: `${h.alias}: ${h.proxyJump}` });
        }
        hosts.filter(h => h.skippedKeywords.length).forEach(h => skipped.push({ reason: "command", value: `${h.alias}: ${h.skippedKeywords.join(", ")}` }));
        return { added, updated, skipped, forwardAgentRequested: hosts.filter(h => h.forwardAgentRequested).map(h => h.alias) };
    });

    // Vault files (.exdexvault): the hosts and their secrets, encrypted with a password the
    // user gives for the file. The file name is chosen in a system dialog.
    const vaultCrypto = require("./main/vault/vault-crypto.js");
    const VAULT_FILTERS = [{ name: "exDEXex vault", extensions: ["exdexvault"] }];
    ipc.handle("vault:export", async (e, password) => {
        if (!fromWindow(e) || typeof password !== "string") throw new Error("Not allowed");
        if (await vault.status() === "locked") {
            const a = await prompt({ type: "vault-unlock" });
            if (!a) return { canceled: true };
            await vault.unlock(a.value);
        }
        const data = await vault.exportData();
        const text = await vaultCrypto.encryptExport(data, password);
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
            defaultPath: path.join(electron.app.getPath("documents"), "exdexex-hosts.exdexvault"),
            filters: VAULT_FILTERS
        });
        if (canceled || !filePath) return { canceled: true };
        fs.writeFileSync(filePath, text, { mode: 0o600 });
        return { file: filePath, hosts: data.hosts.length, secrets: Object.keys(data.secrets).length };
    });
    ipc.handle("vault:import", async (e, password) => {
        if (!fromWindow(e) || typeof password !== "string") throw new Error("Not allowed");
        const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: VAULT_FILTERS });
        if (canceled || !filePaths.length) return { canceled: true };
        if (fs.statSync(filePaths[0]).size > 16 * 1024 * 1024) throw new Error("This is not an exDEXex vault file");
        const payload = await vaultCrypto.decryptExport(fs.readFileSync(filePaths[0], "utf8"), password);
        const result = vault.importHosts(payload);
        // Saving the secrets opens (or creates) the secret store, asking the user if needed
        let saved = 0;
        for (const [id, data] of result.secrets) {
            await secrets.set(id, data);
            if (vault.getSecrets(id)) saved++;
        }
        return { hosts: result.hosts, secrets: saved, secretsInFile: result.secrets.length };
    });

    ipc.handle("session:create-ssh", async (e, hostId, wait) => {
        if (!fromWindow(e) || typeof hostId !== "string") return null;
        if (sessions.list().length >= MAX_SESSIONS) return null;
        const profile = vault.profile(hostId);
        if (!profile) return null;
        const session = sessions.createSsh({ profile, pool, t: tr, wait: wait === true });
        signale.success(`SSH session to ${profile.label} (${session.id.slice(0, 8)})`);
        let first = true;
        session.provider.on("ready", () => {
            if (telemetryFocus === session.id) startTelemetry(session);
            reportBackups(hostId, profile.label, session.provider.client);
            if (!first) {
                // A new connection: the tunnels the lost one carried are opened again
                tunnels.takeLost(hostId).forEach(id => startTunnel(hostId, id).catch(err => signale.warn(`Tunnel of ${profile.label}: ${err.message}`)));
                return;
            }
            first = false;
            transfers.cleanLeftovers(hostId, session.provider.client).catch(err => signale.warn(`Upload leftovers on ${profile.label}: ${err.message}`));
            // Saved tunnels marked to start with the connection (only those listening on 127.0.0.1)
            const host = vault.get(hostId);
            (host ? host.tunnels : []).filter(t => t.autoStart && isLoopback(t.bindHost) && !tunnels.list().some(x => x.id === t.id && x.active)).forEach(t => {
                startTunnel(hostId, t.id).catch(err => signale.warn(`Tunnel ${t.bindPort} of ${profile.label}: ${err.message}`));
            });
        });
        return session.id;
    });

    // ---- SFTP and file transfers of SSH panes ----
    const { SftpService, sftpOf } = require("./main/sftp/sftp-service.js");
    const { TransferQueue } = require("./main/sftp/transfer-queue.js");
    const { BackupJournal } = require("./main/sftp/backup-journal.js");
    const backups = new BackupJournal(path.join(electron.app.getPath("userData"), "sftp-backups.json"));
    const transfers = new TransferQueue(path.join(electron.app.getPath("userData"), "transfer-leftovers.json"), backups);
    // Backups that a dropped connection left on the server (see backup-journal.js)
    const reportBackups = (hostId, label, client) => backups.has(hostId) && sftpOf(client)
        .then(sftp => backups.check(hostId, sftp))
        .then(items => {
            if (items.length && win && !win.isDestroyed()) win.webContents.send("sftp:backups", { host: label, items });
        })
        .catch(err => signale.warn(`SFTP backups on ${label}: ${err.message}`));
    transfers.on("update", list => { if (win && !win.isDestroyed()) win.webContents.send("transfers", list); });

    const sshClientOf = sessionId => {
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : null;
        if (!session || session.kind !== "ssh" || !session.provider.client) throw new Error("The SSH session is not connected");
        return session;
    };
    const sftpHandler = (name, fn) => ipc.handle(name, async (e, sessionId, ...args) => {
        if (!fromWindow(e)) throw new Error("Not allowed");
        const session = sshClientOf(sessionId);
        return fn(new SftpService(session.provider.client, backups.forHost(session.meta.hostId, "save")), ...args.map(a => {
            if (typeof a !== "string" && typeof a !== "number") throw new Error("Bad argument");
            return a;
        }));
    });
    sftpHandler("sftp:home", s => s.home());
    sftpHandler("sftp:list", (s, dir) => s.list(dir));
    sftpHandler("sftp:disk", (s, dir) => s.diskUsage(dir));
    sftpHandler("sftp:read", (s, file) => s.readText(file));
    sftpHandler("sftp:write", (s, file, text) => s.writeTextAtomic(file, text));
    sftpHandler("sftp:mkdir", (s, dir) => s.mkdir(dir));
    sftpHandler("sftp:rename", (s, from, to) => s.rename(from, to));
    sftpHandler("sftp:remove", (s, target) => s.remove(target));
    sftpHandler("sftp:chmod", (s, file, mode) => s.chmod(file, Number(mode) & 0o7777));

    // Shell integration on the server of an SSH session
    const remoteIntegration = require("./main/sessions/remote-integration.js");
    for (const action of ["plan", "install", "remove"]) sftpHandler(`shell-integration:${action}`, s => remoteIntegration[action](s));

    // A free name in the downloads folder: "name", then "name (1)", ...
    const freeDownloadPath = name => {
        const dir = electron.app.getPath("downloads");
        const ext = path.extname(name), base = path.basename(name, ext);
        let candidate = path.join(dir, name);
        for (let i = 1; fs.existsSync(candidate) || fs.existsSync(`${candidate}.part`); i++) candidate = path.join(dir, `${base} (${i})${ext}`);
        return candidate;
    };
    ipc.handle("transfer:download", (e, sessionId, remotePaths) => {
        if (!fromWindow(e) || !Array.isArray(remotePaths)) return [];
        const session = sshClientOf(sessionId);
        return remotePaths.filter(p => typeof p === "string").map(remote => transfers.add({
            direction: "download", client: session.provider.client, hostId: session.meta.hostId,
            remote, local: freeDownloadPath(path.posix.basename(remote))
        }));
    });
    ipc.handle("transfer:upload", (e, sessionId, localPaths, remoteDir) => {
        if (!fromWindow(e) || !Array.isArray(localPaths) || typeof remoteDir !== "string") return [];
        const session = sshClientOf(sessionId);
        return localPaths.filter(p => typeof p === "string" && fs.existsSync(p) && fs.statSync(p).isFile()).map(local => transfers.add({
            direction: "upload", client: session.provider.client, hostId: session.meta.hostId,
            local, remote: path.posix.join(remoteDir, path.basename(local))
        }));
    });
    ipc.handle("transfer:cancel", (e, id) => fromWindow(e) && typeof id === "string" ? transfers.cancel(id) : false);
    ipc.handle("transfer:clear", e => { if (fromWindow(e)) transfers.clear(); return true; });
    ipc.handle("transfer:list", e => fromWindow(e) ? transfers.list() : []);

    // ---- Port forwarding ----
    const { TunnelManager } = require("./main/tunnels/tunnel-manager.js");
    const tunnels = new TunnelManager();
    tunnels.on("change", list => { if (win && !win.isDestroyed()) win.webContents.send("tunnels", list); });
    const isLoopback = h => !h || h === "127.0.0.1" || h === "::1" || h === "localhost";
    const startTunnel = async (hostId, tunnelId) => {
        const host = vault.get(hostId);
        const spec = host && host.tunnels.find(t => t.id === tunnelId);
        if (!spec) throw new Error("No such tunnel");
        const profile = vault.profile(hostId);
        const conn = pool.get(profile, text => signale.info(`[${profile.label}] ${text}`));
        try {
            await conn.connect();
        } catch (err) {
            conn.release();
            throw err;
        }
        await tunnels.start(hostId, spec, conn);
    };
    ipc.handle("tunnels:list", e => fromWindow(e) ? tunnels.list() : []);
    // allowExternal: the user confirmed a listener on an address other than 127.0.0.1
    ipc.handle("tunnels:start", async (e, hostId, tunnelId, allowExternal) => {
        if (!fromWindow(e) || typeof hostId !== "string" || typeof tunnelId !== "string") return false;
        const host = vault.get(hostId);
        const spec = host && host.tunnels.find(t => t.id === tunnelId);
        if (spec && !isLoopback(spec.bindHost) && allowExternal !== true) throw new Error("This tunnel listens on a network address and needs confirmation");
        await startTunnel(hostId, tunnelId);
        return true;
    });
    ipc.handle("tunnels:stop", (e, tunnelId) => {
        if (!fromWindow(e) || typeof tunnelId !== "string") return false;
        tunnels.stop(tunnelId);
        return true;
    });

    // ---- Snippets ----
    const snippetsFile = path.join(electron.app.getPath("userData"), "snippets.json");
    const readSnippets = () => { try { return JSON.parse(fs.readFileSync(snippetsFile, "utf-8")); } catch (err) { return []; } };
    const writeSnippets = list => {
        const tmp = `${snippetsFile}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
        fs.renameSync(tmp, snippetsFile);
    };
    ipc.handle("snippets:list", e => fromWindow(e) ? [...readSnippets(), ...extensions.snippets()] : []);
    ipc.handle("snippets:save", (e, snippet) => {
        if (!fromWindow(e) || !snippet || typeof snippet.command !== "string" || !snippet.command.trim()) return null;
        const clean = {
            id: typeof snippet.id === "string" && /^[\w-]{1,64}$/.test(snippet.id) ? snippet.id : `snip-${require("crypto").randomUUID()}`,
            name: String(snippet.name || snippet.command).slice(0, 80),
            command: snippet.command.slice(0, 4000),
            tags: Array.isArray(snippet.tags) ? snippet.tags.map(t => String(t).slice(0, 30)).slice(0, 20) : [],
            autoEnter: snippet.autoEnter === true
        };
        const list = readSnippets().filter(x => x.id !== clean.id);
        list.push(clean);
        writeSnippets(list);
        return clean;
    });
    ipc.handle("snippets:remove", (e, id) => {
        if (!fromWindow(e) || typeof id !== "string") return false;
        writeSnippets(readSnippets().filter(x => x.id !== id));
        return true;
    });

    // ---- Runbooks: commands run step by step (see renderer/runbooks.js) ----
    const { checkRunbook } = require("./main/extensions/package.js");
    const runbooksFile = path.join(electron.app.getPath("userData"), "runbooks.json");
    const readRunbooks = () => { try { return JSON.parse(fs.readFileSync(runbooksFile, "utf-8")); } catch (err) { return []; } };
    const writeRunbooks = list => {
        fs.writeFileSync(`${runbooksFile}.tmp`, JSON.stringify(list, null, 2));
        fs.renameSync(`${runbooksFile}.tmp`, runbooksFile);
    };
    ipc.handle("runbooks:list", e => fromWindow(e) ? [...readRunbooks(), ...extensions.runbooks()] : []);
    ipc.handle("runbooks:save", (e, runbook) => {
        if (!fromWindow(e) || !runbook) return null;
        const { id, ...rest } = runbook;
        const clean = Object.assign({ id: typeof id === "string" && /^[\w-]{1,64}$/.test(id) ? id : `run-${require("crypto").randomUUID()}` }, checkRunbook(rest));
        writeRunbooks([...readRunbooks().filter(x => x.id !== clean.id), clean]);
        return clean;
    });
    // ---- Settings sync through a folder ----
    const { Sync } = require("./main/sync.js");
    const { checkSnippets } = require("./main/extensions/package.js");
    const sharedSnippet = ({ unreviewed, ...s }) => s;
    const sync = new Sync({
        dir: electron.app.getPath("userData"),
        stores: {
            hosts: { list: () => vault.sharedList(), put: v => vault.putShared(v), remove: id => vault.remove(id) },
            snippets: {
                list: () => readSnippets().map(sharedSnippet),
                // Shown before its first run, like a snippet of an extension
                put: v => {
                    checkSnippets([v]);
                    const clean = { id: v.id, name: String(v.name).slice(0, 80), command: v.command, tags: Array.isArray(v.tags) ? v.tags.map(t => String(t).slice(0, 30)).slice(0, 20) : [], autoEnter: v.autoEnter === true, unreviewed: true };
                    writeSnippets([...readSnippets().filter(x => x.id !== v.id), clean]);
                },
                remove: id => writeSnippets(readSnippets().filter(x => x.id !== id))
            },
            runbooks: {
                list: () => readRunbooks(),
                put: ({ id, ...v }) => writeRunbooks([...readRunbooks().filter(x => x.id !== id), Object.assign({ id }, checkRunbook(v))]),
                remove: id => writeRunbooks(readRunbooks().filter(x => x.id !== id))
            }
        }
    });
    let syncStatus = { folder: null, at: null, error: null };
    const runSync = () => {
        const folder = getSettings().syncFolder;
        syncStatus.folder = typeof folder === "string" && folder ? folder : null;
        if (!syncStatus.folder) return null;
        try {
            const r = sync.run(syncStatus.folder);
            syncStatus = { folder: syncStatus.folder, at: Date.now(), error: null };
            if ((r.conflicts.length || r.applied || r.removed) && win && !win.isDestroyed()) win.webContents.send("sync", r);
            return r;
        } catch (err) {
            syncStatus.error = err.message;
            return null;
        }
    };
    setTimeout(runSync, 3000);
    setInterval(runSync, 30000);
    ipc.handle("sync:status", e => fromWindow(e) ? syncStatus : null);
    ipc.handle("sync:run", e => { if (fromWindow(e)) runSync(); return syncStatus; });
    ipc.handle("sync:choose", async e => {
        if (!fromWindow(e)) return null;
        const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"] });
        return canceled || !filePaths.length ? null : filePaths[0];
    });
    // folder: "" stops the sync and takes this computer's file out of the folder
    ipc.handle("sync:set", (e, folder) => {
        if (!fromWindow(e) || typeof folder !== "string") return null;
        const saved = getSettings();
        if (!folder && saved.syncFolder) { try { sync.leave(saved.syncFolder); } catch (err) { /* the folder is gone */ } }
        saved.syncFolder = folder;
        fs.writeFileSync(settingsFile, JSON.stringify(saved, "", 4));
        runSync();
        return syncStatus;
    });
    ipc.handle("snippets:reviewed", (e, id) => {
        if (!fromWindow(e)) return false;
        writeSnippets(readSnippets().map(s => s.id === id ? sharedSnippet(s) : s));
        return true;
    });

    ipc.handle("runbooks:remove", (e, id) => {
        if (!fromWindow(e) || typeof id !== "string") return false;
        writeRunbooks(readRunbooks().filter(x => x.id !== id));
        return true;
    });

    // Remote telemetry of the focused SSH pane (one collector at a time)
    let collector = null;
    let telemetryFocus = null;      // session id the window shows
    const startTelemetry = session => {
        if (collector) { collector.stop(); collector = null; }
        const send = data => { if (win && !win.isDestroyed()) win.webContents.send("telemetry", session.id, data); };
        const host = vault.get(session.meta.hostId);
        if (host && host.telemetry === false) { send({ unavailable: "disabled" }); return false; }
        if (!session.provider.client) return false;   // starts when the connection is ready
        const c = new RemoteCollector(session.provider.client);
        collector = c;
        c.on("snapshot", snap => { if (collector === c) send(snap); });
        c.on("unsupported", system => send({ unavailable: system }));
        c.on("error", err => { if (collector === c) send({ unavailable: err.message }); });
        c.start();
        return true;
    };
    ipc.handle("telemetry:focus", (e, sessionId) => {
        if (!fromWindow(e)) return false;
        if (collector) { collector.stop(); collector = null; }
        const session = typeof sessionId === "string" ? sessions.get(sessionId) : null;
        telemetryFocus = session && session.kind === "ssh" ? session.id : null;
        return telemetryFocus ? startTelemetry(session) : false;
    });

    // Tabs and panes of the window: kept in memory across UI reloads, and in
    // workspace.json for the next start
    ipc.handle("workspace:get", e => fromWindow(e) ? workspaceStore.get() : null);
    ipc.handle("workspace:save", (e, layout) => fromWindow(e) ? workspaceStore.set(layout) : false);

    // Backend support for theme and keyboard hotswitch
    let themeOverride = null;
    let kbOverride = null;
    ipc.on("getThemeOverride", e => {
        if (fromWindow(e)) e.sender.send("getThemeOverride", themeOverride);
    });
    ipc.on("getKbOverride", e => {
        if (fromWindow(e)) e.sender.send("getKbOverride", kbOverride);
    });
    ipc.on("setThemeOverride", (e, arg) => {
        if (fromWindow(e)) themeOverride = arg;
    });
    ipc.on("setKbOverride", (e, arg) => {
        if (fromWindow(e)) kbOverride = arg;
    });
});

app.on('web-contents-created', (e, contents) => {
    // Prevent creating more than one window: web links open in the system browser
    contents.setWindowOpenHandler(({url}) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return {action: "deny"};
    });

    // Prevent loading something else than the UI
    contents.on('will-navigate', (e, url) => {
        if (url !== contents.getURL()) e.preventDefault();
    });
});

app.on('window-all-closed', () => {
    signale.info("All windows closed");
    app.quit();
});

app.on('before-quit', () => {
    if (sessions) sessions.closeAll();
    signale.complete("Shutting down...");
});
