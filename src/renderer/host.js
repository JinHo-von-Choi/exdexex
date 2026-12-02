// What the window may do on this computer. The window has no Node.js (context isolation and
// the sandbox); every request goes through the preload bridge (preload/bridge.js) to the main
// process (main/renderer-host.js), which checks it.
const bridge = window.exdexBridge;
const info = bridge.hostSync("info");
const path = require("./shims/path.js").forPlatform(info.platform, info.home);

const sync = (op, ...args) => bridge.hostSync(op, ...args);
// Errors keep only the main process's message, without Electron's "Error invoking remote method"
const call = (op, ...args) => bridge.hostCall(op, ...args).catch(err => {
    throw new Error(String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
});

const settingsDir = info.userData;

// The subset of Node's "fs" the interface code uses, with the same results
const fs = {
    readFileSync: p => sync("readFile", p),
    writeFileSync: (p, text) => { sync("writeFile", p, String(text)); },
    existsSync: p => sync("exists", p),
    readdirSync: p => sync("readdir", p)
};

// Older plain IPC messages: listeners get (event, ...args) as with ipcRenderer
const ipc = {
    send: (channel, ...args) => bridge.ipcSend(channel, ...args),
    on: (channel, listener) => bridge.ipcOn(channel, (...args) => listener(null, ...args)),
    once: (channel, listener) => bridge.ipcOn(channel, (...args) => listener(null, ...args), true),
    removeAllListeners: channel => bridge.ipcRemoveAll(channel)
};

const host = {
    info,
    path,
    fs,
    ipc,
    call,
    dirs: {
        app: info.appPath,
        settings: settingsDir,
        themes: path.join(settingsDir, "themes"),
        keyboards: path.join(settingsDir, "keyboards"),
        fonts: path.join(settingsDir, "fonts")
    },
    files: {
        settings: path.join(settingsDir, "settings.json"),
        shortcuts: path.join(settingsDir, "shortcuts.json"),
        lastWindowState: path.join(settingsDir, "lastWindowState.json")
    },
    // Themes and keyboard layouts by name: files of the settings folder, or of an extension
    // ("<extension id>/<name>"). A theme that is gone (extension removed) becomes the default.
    extensionNames: kind => sync("extensionNames", kind),
    loadTheme: name => {
        const found = name.includes("/") ? sync("extensionTheme", name) : null;
        if (found) return found;
        const file = path.join(settingsDir, "themes", `${name}.json`);
        return { theme: JSON.parse(sync("readFile", name.includes("/") || !sync("exists", file) ? path.join(settingsDir, "themes", "tron.json") : file)), fonts: {} };
    },
    loadKeyboard: name => {
        const found = name.includes("/") ? sync("extensionKeyboard", name) : null;
        if (found) return found;
        const file = path.join(settingsDir, "keyboards", `${name}.json`);
        return JSON.parse(sync("readFile", name.includes("/") || !sync("exists", file) ? path.join(settingsDir, "keyboards", "en-US.json") : file));
    },
    readJson: p => JSON.parse(sync("readFile", p)),
    // Text of a file the user opens in the editor; the editor may then save it
    openForEdit: p => call("readForEdit", p),
    writeText: (p, text) => call("writeFile", p, String(text)),
    list: dir => call("list", dir),
    rename: (from, to) => call("rename", from, to),
    // Calls onChange(eventType, filename) on changes in `dir`; resolves with a stop function
    watch: async (dir, onChange, onError) => {
        const id = await call("watch", dir);
        const stopChange = bridge.onHost("watch", (watchId, eventType, filename) => { if (watchId === id) onChange(eventType, filename); });
        const stopError = bridge.onHost("watch-error", (watchId, message) => { if (watchId === id && onError) onError(new Error(message)); });
        return () => { stopChange(); stopError(); call("unwatch", id); };
    },
    pathForFile: file => bridge.pathForFile(file),
    openPath: p => call("openPath", p),
    openExternal: url => call("openExternal", url),
    clipboardRead: () => call("clipboardRead"),
    clipboardWrite: text => call("clipboardWrite", text),
    uptime: () => sync("uptime"),
    displays: () => sync("displays"),
    geoip: ip => sync("geoip", ip),
    geoipReady: () => call("geoipReady"),
    ping: (target, port, local) => call("ping", target, port, local),
    lookup: name => call("lookup", name),
    // { ip } of this computer as seen from the internet
    externalIp: timeoutMs => call("externalIp", timeoutMs),
    username: () => call("username"),
    cliArgs: () => bridge.cliArgs(),
    log: (level, text) => bridge.ipcSend("log", level, text),
    window: {
        minimize: () => call("minimize"),
        isFullScreen: () => sync("isFullScreen"),
        setFullScreen: on => call("setFullScreen", on),
        toggleDevTools: () => call("toggleDevTools"),
        focus: () => call("focus"),
        relaunch: () => call("relaunch"),
        quit: () => call("quit")
    },
    shortcuts: {
        // Registers the triggers; onPress(index) runs when one of them is pressed
        register: triggers => call("registerShortcuts", triggers),
        unregisterAll: () => call("unregisterShortcuts"),
        onPress: callback => bridge.onHost("shortcut", callback)
    },
    // Parts of Node's "process" the interface code reads
    process: {
        platform: info.platform,
        arch: info.arch,
        versions: info.versions,
        env: info.env,
        argv: info.argv
    }
};

module.exports = host;
