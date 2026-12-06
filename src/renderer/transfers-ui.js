// Progress of file transfers (SFTP downloads and uploads), shown above the file panel
// while there are transfers, with a button to cancel each one.
const bytes = require("pretty-bytes");

class TransfersUi {
    constructor() {
        this.el = document.createElement("div");
        this.el.id = "transfers";
        document.body.append(this.el);
        window.exdex.transfers.onUpdate(list => this.render(list));
        window.exdex.sftp.onBackups(report => this.showBackups(report));
    }

    // Backups that a dropped connection left on a server: where the original and the new
    // content are, so the user can put them back
    showBackups({ host, items }) {
        const esc = window._escapeHtml;
        const rows = items.map(i => {
            const vars = { target: `<b>${esc(i.target)}</b>`, backup: `<b>${esc(i.backup)}</b>`, temp: i.temp ? `<b>${esc(i.temp)}</b>` : "" };
            const key = i.replaced ? "replaced" : i.kind === "upload" ? "missingUpload" : i.temp ? "missingSaveTemp" : "missingSave";
            return `<li>${_t(`sftpBackup.${key}`, vars)}</li>`;
        }).join("");
        new Modal({ type: "custom", title: esc(_t("sftpBackup.title", { host })), html: `<ul class="sftp_backups">${rows}</ul>` });
    }

    render(list) {
        this.el.classList.toggle("open", list.length > 0);
        if (!list.length) { this.el.innerHTML = ""; return; }
        const rows = list.map(j => {
            const pct = j.size ? Math.floor(100 * j.done / j.size) : 0;
            const state = j.status === "running" ? `${pct}% · ${bytes(j.rate)}/s`
                : _t(`transfers.${j.status}`) + (j.error ? `: ${j.error}` : "");
            return `<li class="${j.status}">
                <span class="dir">${j.direction === "download" ? "↓" : "↑"}</span>
                <span class="name">${window._escapeHtml(j.name)}</span>
                <progress max="100" value="${j.status === "done" ? 100 : pct}"></progress>
                <span class="state">${window._escapeHtml(state)}</span>
                ${["queued", "running"].includes(j.status) ? `<button data-id="${j.id}">${_t("transfers.cancel")}</button>` : ""}
            </li>`;
        }).join("");
        const finished = list.some(j => !["queued", "running"].includes(j.status));
        this.el.innerHTML = `<h4>${_t("transfers.title")}${finished ? `<button class="clear">${_t("transfers.clear")}</button>` : ""}</h4><ul>${rows}</ul>`;
        this.el.querySelectorAll("li button").forEach(b => b.addEventListener("click", () => window.exdex.transfers.cancel(b.dataset.id)));
        const clear = this.el.querySelector("button.clear");
        if (clear) clear.addEventListener("click", () => window.exdex.transfers.clear());
    }
}

module.exports = { TransfersUi };
