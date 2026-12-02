// Window for the sync folder, opened from the settings
const cleanError = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

window.exdex.sync.onChange(r => {
    if (r.applied || r.removed) window.notice(_t("sync.changed", { applied: r.applied, removed: r.removed }), _t("sync.title"));
    for (const c of r.conflicts) window.notice(_t("sync.conflict", { name: c.name, file: c.file }), _t("sync.title"));
    if (window.sshUi.panel) window.sshUi.refresh().then(() => window.sshUi._renderList(window.sshUi.panel.querySelector("input").value));
});

window.openSync = async () => {
    const status = await window.exdex.sync.status();
    const apply = async folder => {
        try {
            await window.exdex.sync.set(folder);
            window.settings.syncFolder = folder;
        } catch (e) {
            window.notice(cleanError(e), _t("sync.title"));
        }
        modal.close();
        window.openSync();
    };
    const choose = async () => {
        const folder = await window.exdex.sync.choose();
        if (!folder) return;
        // The addresses of the servers leave this computer: said before it happens
        const ask = new Modal({
            type: "custom",
            title: _t("sync.title"),
            html: `<h5>${_t("sync.warning", { folder: window._escapeHtml(folder) })}</h5>`,
            buttons: [{ label: _t("sync.start"), action: () => { ask.close(); apply(folder); } }]
        });
    };
    const buttons = [{ label: _t("sync.choose"), action: choose }];
    if (status.folder) {
        buttons.push({ label: _t("sync.now"), action: async () => { await window.exdex.sync.run(); modal.close(); window.openSync(); } });
        buttons.push({ label: _t("sync.stop"), action: () => apply("") });
    }
    const modal = new Modal({
        type: "custom",
        title: _t("sync.title"),
        html: `<h5>${_t("sync.about")}</h5><p class="link_address">${window._escapeHtml(status.folder || _t("sync.off"))}</p>
            <p>${status.error ? window._escapeHtml(status.error) : status.at ? _t("sync.last", { time: new Date(status.at).toLocaleTimeString(_t.locale) }) : ""}</p>`,
        buttons
    });
};
