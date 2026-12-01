// Looks for a newer release at startup (and on demand from the settings editor) and can
// download and install it. The release logic itself lives in update.js.
class UpdateChecker {
    constructor() {
        this._update = require("./update.js");
        this._remote = require("@electron/remote");
        this._ipc = require("electron").ipcRenderer;
        this._busy = false;
        this.result = null;
        this.run(false);
    }

    _log(level, text) {
        this._ipc.send("log", level, `UpdateChecker: ${text}`);
    }

    // manual: the user asked, so "no update" and errors are shown instead of only logged
    async run(manual) {
        const app = this._remote.app;
        const current = app.getVersion();
        let result;
        try {
            result = await this._update.check(current, { packaged: app.isPackaged });
        } catch (e) {
            this._log("note", `Could not fetch the latest release from GitHub: ${e.message}`);
            if (manual) new Modal({ type: "warning", title: _t("update.failedTitle"), message: _t("update.checkFailed", { error: window._escapeHtml(e.message) }) });
            return;
        }
        this.result = result;
        if (!result.newer) {
            const dev = this._update.compareVersions(current, result.latest.version) > 0;
            this._log("info", dev ? "Running an unreleased, development version." : "Running latest version.");
            if (manual) new Modal({ type: "info", title: _t("update.upToDateTitle"), message: _t("update.upToDate", { version: window._escapeHtml(current) }) });
            return;
        }
        this._log("info", `New version ${result.latest.tag} available.`);
        this._offer(result);
    }

    _offer(result) {
        const canInstall = Boolean(result.kind && result.asset);
        const how = canInstall ? _t("update.how." + result.kind) : _t("update.how.manual");
        const buttons = [];
        if (canInstall) buttons.push({ label: _t("update.install"), action: "window.updateCheck.install(this)" });
        buttons.push({ label: _t("update.notes"), action: "require('electron').shell.openExternal(window.updateCheck.result.latest.url)" });
        new Modal({
            type: "custom",
            title: _t("update.title"),
            html: `<h5>${_t("update.available", {
                latest: `<strong>${window._escapeHtml(result.latest.version)}</strong>`,
                current: window._escapeHtml(result.current)
            })}<br>${how}</h5>`,
            buttons
        });
    }

    async install(button) {
        if (this._busy || !this.result || !this.result.asset) return;
        this._busy = true;
        // Close the offer, then show progress in a modal of its own
        const offer = button && button.closest(".modal_popup");
        if (offer) {
            const id = offer.id.replace(/^modal_/, "");
            if (window.modals[id]) window.modals[id].close();
        }
        const { asset, kind, latest } = this.result;
        const name = window._escapeHtml(asset.name);
        const statusId = `updateProgress_${Date.now()}`;
        const progress = new Modal({ type: "custom", title: _t("update.progressTitle"), html: `<h5 id="${statusId}"></h5>` });
        const status = html => {
            const el = document.getElementById(statusId);
            if (el) el.innerHTML = html;
        };
        const bytes = require("pretty-bytes");
        try {
            let last = 0;
            const file = await this._update.download(asset, (received, total) => {
                const now = Date.now();
                if (now - last < 200 && received < total) return;
                last = now;
                status(_t("update.downloading", {
                    name,
                    percent: total ? Math.floor(received * 100 / total) : 0,
                    received: bytes(received),
                    total: bytes(total)
                }));
            });
            this._log("info", `Downloaded ${asset.name}, digest ${asset.sha256 ? "verified" : "not published"}.`);
            status(_t("update.installing", { name }));
            await this._apply(kind, file, latest, status);
        } catch (e) {
            this._log("note", `Update failed: ${e.message}`);
            if (window.modals[progress.id]) progress.close();
            new Modal({ type: "warning", title: _t("update.failedTitle"), message: e.html || _t("update.installFailed", { error: window._escapeHtml(e.message) }) });
        } finally {
            this._busy = false;
        }
    }

    async _apply(kind, file, latest, status) {
        const app = this._remote.app;
        const cleanup = () => require("fs").rmSync(require("path").dirname(file), { recursive: true, force: true });
        const restart = execPath => {
            cleanup();
            status(_t("update.restarting", { version: window._escapeHtml(latest.version) }));
            setTimeout(() => {
                app.relaunch(execPath ? { execPath, args: this._remote.process.argv.slice(1) } : undefined);
                app.quit();
            }, 1500);
        };
        switch (kind) {
            case "appimage": {
                const target = this._remote.process.env.APPIMAGE;
                this._update.replaceAppImage(file, target);
                restart(target);
                return;
            }
            case "deb": {
                await this._pkexecDpkg(file);
                restart();
                return;
            }
            case "nsis": {
                status(_t("update.installerOpened"));
                require("child_process").spawn(file, [], { detached: true, stdio: "ignore" }).unref();
                setTimeout(() => app.quit(), 1500);
                return;
            }
            case "dmg": {
                const err = await this._remote.shell.openPath(file);
                if (err) throw new Error(err);
                status(_t("update.dmgOpened"));
                return;
            }
            default:
                throw new Error(`Unsupported installation type: ${kind}`);
        }
    }

    // Installs the .deb with the desktop's authentication prompt (polkit)
    _pkexecDpkg(file) {
        const command = `sudo dpkg -i '${file.replace(/'/g, "'\\''")}'`;
        const manual = message => {
            const e = new Error(message);
            e.html = `${window._escapeHtml(message)}<br><br>${_t("update.manualCommand", { command: `<code>${window._escapeHtml(command)}</code>` })}`;
            return e;
        };
        return new Promise((resolve, reject) => {
            require("child_process").execFile("pkexec", ["dpkg", "-i", file], (err, stdout, stderr) => {
                if (!err) return resolve();
                if (err.code === "ENOENT") return reject(manual(_t("update.noPkexec")));
                // pkexec exits with 126 when the authentication dialog was dismissed
                if (err.code === 126) return reject(manual(_t("update.cancelled")));
                reject(manual(String(stderr || err.message).trim().split("\n").slice(-3).join(" ")));
            });
        });
    }
}

module.exports = {
    UpdateChecker
};
