// window.exdex: sessions, SSH, files and tools of the main process, for the interface code.
// Built on the preload bridge (preload/bridge.js).
const bridge = window.exdexBridge;

// Session id -> callback waiting for that session's MessagePort. The preload hands each port
// to the page as a "message" event, since ports cannot pass through contextBridge.
const portWaiters = new Map();
window.addEventListener("message", e => {
    if (e.source !== window || !e.data || typeof e.data.exdexSessionPort !== "string" || !e.ports[0]) return;
    const callback = portWaiters.get(e.data.exdexSessionPort);
    if (callback) callback(e.ports[0]);
});

window.exdex = {
    sessions: {
        // [{ id, kind, cwd, meta }] of the running sessions
        list: () => bridge.sessions.list(),
        // Starts a local shell in `cwd` (the configured directory when missing); resolves
        // with its id, or null when no more shells may be started
        create: cwd => bridge.sessions.create(cwd),
        close: id => bridge.sessions.close(id),
        // Connects to a saved host; resolves with the session id (the connection is made in
        // the background and shown in the pane)
        // wait: connect only when the user presses Enter in the pane
        createSsh: (hostId, wait = false) => bridge.sessions.createSsh(hostId, wait),
        // Asks for a port to `id`; onPort(port) runs now and again after every re-attach
        attach: (id, onPort) => {
            portWaiters.set(id, onPort);
            return bridge.sessions.attach(id);
        },
        // Stops waiting for ports of `id` (the session ended)
        forget: id => {
            portWaiters.delete(id);
        }
    },
    ssh: bridge.ssh,
    hosts: bridge.hosts,
    vault: bridge.vault,
    // Files of the server of an SSH session (paths are server paths)
    sftp: bridge.sftp,
    shellIntegration: bridge.shellIntegration,
    transfers: bridge.transfers,
    tunnels: bridge.tunnels,
    snippets: bridge.snippets,
    runbooks: bridge.runbooks,
    sync: bridge.sync,
    extensions: bridge.extensions,
    widgets: bridge.widgets,
    // The SSH session whose server the HUD shows, or null for this computer
    telemetry: bridge.telemetry,
    update: bridge.update,
    workspace: bridge.workspace,
    log: (level, text) => bridge.ipcSend("log", level, String(text))
};
