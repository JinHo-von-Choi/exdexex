// Pages of HUD widgets. Each widget is served under its own host name of the exdexext:
// scheme, so Chromium runs it in its own process, with a policy that allows its own files
// and nothing else: no network, no other pages.
const { app, protocol, ipcMain } = require("electron");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { fromWindow } = require("../sender.js");

const SCHEME = "exdexext";
const SDK = path.join(__dirname, "..", "..", "assets", "widget-sdk", "exdexex-widget.js");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; form-action 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-DNS-Prefetch-Control": "off",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=(), usb=(), serial=(), hid=()",
    "Cache-Control": "no-store"
};

// Before the app is ready
function registerScheme() {
    protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
    // The window and the widgets make no network requests: the main process does. Names are
    // not even looked up, so data cannot leave through them (for example as a host name in a
    // preconnect hint).
    app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
    app.commandLine.appendSwitch("dns-prefetch-disable");
}

// One label, so every widget is a site of its own
const hostOf = (extension, id) => `w${crypto.createHash("sha256").update(`${extension}/${id}`).digest("hex").slice(0, 24)}`;

function setup({ getWindow, manager, signale }) {
    const find = host => manager.widgets().find(w => hostOf(w.extension, w.id) === host);

    protocol.handle(SCHEME, req => {
        const url = new URL(req.url);
        const widget = find(url.hostname);
        const name = decodeURIComponent(url.pathname.slice(1));
        let data = null;
        if (widget && req.method === "GET") data = name === "exdexex-widget.js" ? fs.readFileSync(SDK) : manager.widgetFile(widget.extension, name);
        if (!data) return new Response("", { status: 404, headers: HEADERS });
        return new Response(data, { headers: Object.assign({ "Content-Type": TYPES[path.extname(name)] || "application/octet-stream" }, HEADERS) });
    });

    const frames = () => {
        const win = getWindow();
        if (!win || win.isDestroyed()) return [];
        const main = win.webContents.mainFrame;
        return main.framesInSubtree.filter(f => f !== main && f.url.startsWith(`${SCHEME}:`)).map(f => ({ host: new URL(f.url).hostname, pid: f.osProcessId, isolated: f.osProcessId !== main.osProcessId }));
    };

    ipcMain.handle("widgets:list", e => fromWindow(e) ? manager.widgets().map(w => Object.assign({ url: `${SCHEME}://${hostOf(w.extension, w.id)}/${w.entry}`, host: hostOf(w.extension, w.id) }, w)) : []);
    // Memory of the widget processes, and whether each really has its own process
    ipcMain.handle("widgets:stats", e => {
        if (!fromWindow(e)) return [];
        const metrics = new Map(app.getAppMetrics().map(m => [m.pid, m.memory.workingSetSize / 1024]));
        const all = frames();
        return all.map(f => ({ host: f.host, memory: metrics.get(f.pid) || 0, isolated: f.isolated && all.filter(x => x.pid === f.pid).length === 1 }));
    });
    // Ends the process of a widget that does not answer. The window takes the frame away when
    // this returns; the process ends a moment later, if Chromium has not ended it by then.
    ipcMain.handle("widgets:kill", (e, host) => {
        if (!fromWindow(e)) return false;
        const f = frames().find(x => x.host === host);
        if (!f || !f.isolated) return false;
        signale.warn(`Widget ${host}: ending its process`);
        setTimeout(() => {
            if (!app.getAppMetrics().some(m => m.pid === f.pid)) return;
            try { process.kill(f.pid, "SIGKILL"); } catch (err) { /* already gone */ }
        }, 300);
        return true;
    });

    // A widget stays on its own pages
    app.on("web-contents-created", (e, contents) => {
        contents.on("will-frame-navigate", details => {
            if (details.isMainFrame) return;
            let to, from;
            try {
                to = new URL(details.url);
                from = details.frame && details.frame.url && details.frame.url !== "about:blank" ? new URL(details.frame.url) : null;
            } catch (err) {
                return details.preventDefault();
            }
            if (to.protocol !== `${SCHEME}:` || !find(to.hostname) || (from && from.hostname !== to.hostname)) details.preventDefault();
        });
    });
}

module.exports = { SCHEME, registerScheme, setup, hostOf };
