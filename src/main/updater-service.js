// Checks for and installs updates for the window (see update.js). The window only shows the
// offer and the progress; downloading, checking the digest and installing happen here.
const { app, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");
const update = require("../update.js");

function setup({ getWindow, signale }) {
    const isAppWindow = sender => {
        const win = getWindow();
        return win && !win.isDestroyed() && sender === win.webContents;
    };
    let result = null;
    let busy = false;

    ipcMain.handle("update:check", async e => {
        if (!isAppWindow(e.sender)) throw new Error("Not allowed");
        result = await update.check(app.getVersion(), { packaged: app.isPackaged });
        return {
            current: result.current,
            latest: { version: result.latest.version, tag: result.latest.tag, url: result.latest.url },
            newer: result.newer,
            kind: result.kind,
            canInstall: Boolean(result.kind && result.asset)
        };
    });

    ipcMain.handle("update:open-notes", e => {
        if (!isAppWindow(e.sender) || !result) return false;
        shell.openExternal(result.latest.url);
        return true;
    });

    // Resolves with { done: "restart" | "installer" | "dmg" }; progress goes to "update:progress"
    ipcMain.handle("update:install", async e => {
        if (!isAppWindow(e.sender) || !result || !result.asset) throw new Error("No update to install");
        if (busy) throw new Error("An update is already being installed");
        busy = true;
        const send = (channel, data) => { if (!e.sender.isDestroyed()) e.sender.send(channel, data); };
        try {
            let last = 0;
            const file = await update.download(result.asset, (received, total) => {
                const now = Date.now();
                if (now - last < 200 && received < total) return;
                last = now;
                send("update:progress", { received, total });
            });
            signale.info(`UpdateChecker: downloaded ${result.asset.name}, digest verified`);
            const cleanup = () => fs.rmSync(path.dirname(file), { recursive: true, force: true });
            switch (result.kind) {
                case "appimage": {
                    const target = process.env.APPIMAGE;
                    update.replaceAppImage(file, target);
                    cleanup();
                    setTimeout(() => { app.relaunch({ execPath: target, args: process.argv.slice(1) }); app.quit(); }, 1500);
                    return { done: "restart" };
                }
                case "deb": {
                    await new Promise((resolve, reject) => execFile("pkexec", ["dpkg", "-i", file], (err, stdout, stderr) => {
                        if (!err) return resolve();
                        const e2 = new Error(err.code === "ENOENT" ? "no-pkexec" : err.code === 126 ? "cancelled" : String(stderr || err.message).trim().split("\n").slice(-3).join(" "));
                        e2.file = file;
                        reject(e2);
                    }));
                    cleanup();
                    setTimeout(() => { app.relaunch(); app.quit(); }, 1500);
                    return { done: "restart" };
                }
                case "nsis":
                    spawn(file, [], { detached: true, stdio: "ignore" }).unref();
                    setTimeout(() => app.quit(), 1500);
                    return { done: "installer" };
                case "dmg": {
                    const err = await shell.openPath(file);
                    if (err) throw new Error(err);
                    return { done: "dmg" };
                }
                default:
                    throw new Error(`Unsupported installation type: ${result.kind}`);
            }
        } catch (err) {
            // The message carries the downloaded file so the window can show the manual command
            throw new Error(JSON.stringify({ message: err.message, file: err.file || null }));
        } finally {
            busy = false;
        }
    });
}

module.exports = { setup };
