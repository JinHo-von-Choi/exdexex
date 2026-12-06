// Preload bridge: the only way the window reaches the main process. The window runs with
// context isolation and the sandbox, so this script hands it plain functions through
// contextBridge (window.exdexBridge); renderer/exdex.js and renderer/host.js build the
// interface's APIs on top of them.
//
// Every channel is named here, and the main process checks each request again.
const { contextBridge, ipcRenderer, webFrame, webUtils } = require("electron");

// HUD widgets (frames of the exdexext: scheme) get no bridge. What could reach the network in
// spite of their policy is taken out of their page before its own scripts run.
const isWidget = location.protocol === "exdexext:";
if (isWidget) {
    contextBridge.executeInMainWorld({
        func: () => {
            for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "WebTransport", "WebSocketStream"]) {
                try {
                    Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false });
                } catch (e) {
                    delete window[name];
                }
            }
        }
    });
}

// Pinch zoom would scale the whole interface (see #223 in the original project)
webFrame.setVisualZoomLevelLimits(1, 1);

// MessagePorts cannot pass through contextBridge: session ports are handed to the page with
// window.postMessage, as the Electron documentation describes
ipcRenderer.on("session-port", (e, meta) => {
    if (!meta || typeof meta.id !== "string" || !e.ports || !e.ports[0]) return;
    window.postMessage({ exdexSessionPort: meta.id }, "*", [e.ports[0]]);
});

// Older plain IPC messages of the interface (logging, system information, theme switch)
const SEND = ["log", "systeminformation-call", "getThemeOverride", "getKbOverride", "setThemeOverride", "setKbOverride"];
const RECEIVE = [/^systeminformation-reply-[\w-]+$/, /^getThemeOverride$/, /^getKbOverride$/];
const receivable = channel => typeof channel === "string" && RECEIVE.some(re => re.test(channel));
const HOST_EVENTS = ["watch", "watch-error", "shortcut"];

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
// A request for a channel that is not listed here is refused and logged by the main process
const refuse = (kind, channel) => {
    ipcRenderer.send("log", "warn", `Refused ${kind} for IPC channel "${String(channel).slice(0, 60)}" from the window`);
    throw new Error(`Channel ${channel} is not allowed`);
};
const listen = (channel, callback) => {
    const handler = (e, ...args) => callback(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
};

const bridge = {
    // Requests to main/renderer-host.js: hostSync for startup data and small reads
    hostSync: (op, ...args) => {
        const r = ipcRenderer.sendSync("host:sync", op, ...args);
        if (!r || r.error) throw new Error(r ? r.error : "No answer");
        return r.value;
    },
    hostCall: (op, ...args) => invoke("host:call", op, ...args),
    onHost: (event, callback) => {
        if (!HOST_EVENTS.includes(event)) refuse("listening", `host:${event}`);
        return listen(`host:${event}`, callback);
    },
    // Path of a file dropped on the window
    pathForFile: file => webUtils.getPathForFile(file),
    cliArgs: () => invoke("get-cli-args"),

    ipcSend: (channel, ...args) => {
        if (!SEND.includes(channel)) refuse("a message", channel);
        ipcRenderer.send(channel, ...args);
    },
    ipcOn: (channel, callback, once = false) => {
        if (!receivable(channel)) refuse("listening", channel);
        const handler = (e, ...args) => callback(...args);
        if (once) ipcRenderer.once(channel, handler); else ipcRenderer.on(channel, handler);
        return () => ipcRenderer.removeListener(channel, handler);
    },
    ipcRemoveAll: channel => {
        if (receivable(channel)) ipcRenderer.removeAllListeners(channel);
    },

    sessions: {
        list: () => invoke("session:list"),
        create: cwd => invoke("session:create", { cwd }),
        close: id => invoke("session:close", id),
        createSsh: (hostId, wait = false) => invoke("session:create-ssh", hostId, wait),
        // The port arrives as a "message" event of the page (see above)
        attach: id => invoke("session:attach", id)
    },
    ssh: {
        onPrompt: callback => listen("ssh:prompt", callback),
        answer: (id, answer) => invoke("ssh:prompt-answer", id, answer)
    },
    hosts: {
        list: () => invoke("hosts:list"),
        save: host => invoke("hosts:save", host),
        remove: id => invoke("hosts:remove", id),
        importSshConfig: () => invoke("hosts:import-ssh-config")
    },
    vault: {
        exportTo: password => invoke("vault:export", password),
        importFrom: password => invoke("vault:import", password)
    },
    // Shell integration on the server of an SSH session
    shellIntegration: {
        plan: s => invoke("shell-integration:plan", s),
        install: s => invoke("shell-integration:install", s),
        remove: s => invoke("shell-integration:remove", s)
    },
    sftp: {
        home: s => invoke("sftp:home", s),
        list: (s, dir) => invoke("sftp:list", s, dir),
        disk: (s, dir) => invoke("sftp:disk", s, dir),
        read: (s, file) => invoke("sftp:read", s, file),
        write: (s, file, text) => invoke("sftp:write", s, file, text),
        mkdir: (s, dir) => invoke("sftp:mkdir", s, dir),
        rename: (s, from, to) => invoke("sftp:rename", s, from, to),
        remove: (s, target) => invoke("sftp:remove", s, target),
        chmod: (s, file, mode) => invoke("sftp:chmod", s, file, mode),
        onBackups: callback => listen("sftp:backups", callback)
    },
    transfers: {
        download: (s, remotePaths) => invoke("transfer:download", s, remotePaths),
        upload: (s, localPaths, remoteDir) => invoke("transfer:upload", s, localPaths, remoteDir),
        cancel: id => invoke("transfer:cancel", id),
        clear: () => invoke("transfer:clear"),
        list: () => invoke("transfer:list"),
        onUpdate: callback => listen("transfers", callback)
    },
    tunnels: {
        list: () => invoke("tunnels:list"),
        start: (hostId, tunnelId, allowExternal = false) => invoke("tunnels:start", hostId, tunnelId, allowExternal),
        stop: tunnelId => invoke("tunnels:stop", tunnelId),
        onUpdate: callback => listen("tunnels", callback)
    },
    snippets: {
        list: () => invoke("snippets:list"),
        save: snippet => invoke("snippets:save", snippet),
        remove: id => invoke("snippets:remove", id),
        reviewed: id => invoke("snippets:reviewed", id)
    },
    runbooks: {
        list: () => invoke("runbooks:list"),
        save: runbook => invoke("runbooks:save", runbook),
        remove: id => invoke("runbooks:remove", id)
    },
    sync: {
        status: () => invoke("sync:status"),
        run: () => invoke("sync:run"),
        choose: () => invoke("sync:choose"),
        set: folder => invoke("sync:set", folder),
        onChange: callback => listen("sync", callback)
    },
    extensions: {
        list: () => invoke("extensions:list"),
        enable: (id, on) => invoke("extensions:enable", id, on),
        remove: id => invoke("extensions:remove", id),
        catalog: () => invoke("extensions:catalog"),
        openFile: () => invoke("extensions:open-file"),
        openCatalog: id => invoke("extensions:open-catalog", id),
        install: sha256 => invoke("extensions:install", sha256),
        approve: id => invoke("extensions:approve", id),
        widgets: () => invoke("extensions:widgets"),
        exportTo: spec => invoke("extensions:export", spec),
        onRevoked: callback => listen("extensions:revoked", callback),
        onUpdates: callback => listen("extensions:updates", callback)
    },
    widgets: {
        list: () => invoke("widgets:list"),
        stats: () => invoke("widgets:stats"),
        kill: host => invoke("widgets:kill", host)
    },
    telemetry: {
        focus: sessionId => invoke("telemetry:focus", sessionId),
        onData: callback => listen("telemetry", callback)
    },
    update: {
        check: () => invoke("update:check"),
        install: () => invoke("update:install"),
        openNotes: () => invoke("update:open-notes"),
        onProgress: callback => listen("update:progress", callback)
    },
    workspace: {
        get: () => invoke("workspace:get"),
        save: layout => invoke("workspace:save", layout)
    }
};

if (!isWidget && window.top === window) contextBridge.exposeInMainWorld("exdexBridge", bridge);
