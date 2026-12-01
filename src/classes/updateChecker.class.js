// Looks for a newer release at startup (and on demand from the settings editor) and offers
// to install it. Checking, downloading and installing happen in the main process
// (main/updater-service.js); this shows the offer and the progress.

// "0.1.10" > "0.1.9"; -1, 0 or 1
function compareVersionNumbers(a, b) {
    const x = String(a).split("-")[0].split(".").map(n => parseInt(n, 10) || 0);
    const y = String(b).split("-")[0].split(".").map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] || 0) - (y[i] || 0);
        if (d !== 0) return Math.sign(d);
    }
    return 0;
}

const cleanError = msg => String(msg).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

class UpdateChecker {
    constructor() {
        this._busy = false;
        this.result = null;
        this.run(false);
    }

    _log(level, text) {
        window.exdex.log(level, `UpdateChecker: ${text}`);
    }

    // manual: the user asked, so "no update" and errors are shown instead of only logged
    async run(manual) {
        let result;
        try {
            result = await window.exdex.update.check();
        } catch (e) {
            this._log("note", `Could not fetch the latest release from GitHub: ${cleanError(e.message)}`);
            if (manual) new Modal({ type: "warning", title: _t("update.failedTitle"), message: _t("update.checkFailed", { error: window._escapeHtml(cleanError(e.message)) }) });
            return;
        }
        this.result = result;
        if (!result.newer) {
            const dev = compareVersionNumbers(result.current, result.latest.version) > 0;
            this._log("info", dev ? "Running an unreleased, development version." : "Running latest version.");
            if (manual) new Modal({ type: "info", title: _t("update.upToDateTitle"), message: _t("update.upToDate", { version: window._escapeHtml(result.current) }) });
            return;
        }
        this._log("info", `New version ${result.latest.tag} available.`);
        this._offer(result);
    }

    _offer(result) {
        const how = result.canInstall ? _t("update.how." + result.kind) : _t("update.how.manual");
        const buttons = [];
        if (result.canInstall) buttons.push({ label: _t("update.install"), action: () => this.install(offer) });
        buttons.push({ label: _t("update.notes"), action: () => window.exdex.update.openNotes() });
        const offer = new Modal({
            type: "custom",
            title: _t("update.title"),
            html: `<h5>${_t("update.available", {
                latest: `<strong>${window._escapeHtml(result.latest.version)}</strong>`,
                current: window._escapeHtml(result.current)
            })}<br>${how}</h5>`,
            buttons
        });
    }

    async install(offer) {
        if (this._busy || !this.result || !this.result.canInstall) return;
        this._busy = true;
        if (offer && window.modals[offer.id]) offer.close();
        const statusId = `updateProgress_${Date.now()}`;
        const progress = new Modal({ type: "custom", title: _t("update.progressTitle"), html: `<h5 id="${statusId}"></h5>` });
        const status = html => {
            const el = document.getElementById(statusId);
            if (el) el.innerHTML = html;
        };
        const bytes = require("pretty-bytes");
        const stop = window.exdex.update.onProgress(({ received, total }) => {
            status(_t("update.downloading", {
                name: window._escapeHtml(this.result.latest.tag),
                percent: total ? Math.floor(received * 100 / total) : 0,
                received: bytes(received),
                total: bytes(total)
            }));
        });
        try {
            const { done } = await window.exdex.update.install();
            if (done === "restart") status(_t("update.restarting", { version: window._escapeHtml(this.result.latest.version) }));
            if (done === "installer") status(_t("update.installerOpened"));
            if (done === "dmg") status(_t("update.dmgOpened"));
        } catch (e) {
            let info = { message: cleanError(e.message), file: null };
            try { info = JSON.parse(cleanError(e.message)); } catch (err) { /* a plain message */ }
            this._log("note", `Update failed: ${info.message}`);
            if (window.modals[progress.id]) progress.close();
            const message = info.message === "cancelled" ? _t("update.cancelled") : info.message === "no-pkexec" ? _t("update.noPkexec") : window._escapeHtml(info.message);
            const manual = info.file ? `<br><br>${_t("update.manualCommand", { command: `<code>${window._escapeHtml(`sudo dpkg -i '${info.file.replace(/'/g, "'\\''")}'`)}</code>` })}` : "";
            new Modal({ type: "warning", title: _t("update.failedTitle"), message: message + manual });
        } finally {
            stop();
            this._busy = false;
        }
    }
}

module.exports = {
    UpdateChecker
};
