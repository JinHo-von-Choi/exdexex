// Extensions window (Ctrl+Shift+A): installed packages, the catalog, and sharing one's own
// themes and snippets. All text of packages is shown as text, never as HTML.
const cleanError = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const TRIAL_KEY = "exdexexThemeTrial";
const TRIAL_MS = 15000;

const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === "onclick") node.addEventListener("click", v);
        else if (k in node) node[k] = v;
        else node.setAttribute(k, v);
    }
    node.append(...children.filter(c => c !== null && c !== undefined));
    return node;
};

class ExtensionsUi {
    constructor() {
        this.modal = null;
        window.exdex.extensions.onRevoked(list => {
            for (const r of list) window.notice(_t("ext.revokedNotice", { name: r.name, reason: r.reason }), _t("ext.title"));
            this._refreshOpen();
        });
        window.exdex.extensions.onUpdates(list => window.notice(_t("ext.updatesNotice", { names: list.map(u => `${u.name} ${u.version}`).join(", ") }), _t("ext.title")));
    }

    async open(tab = "installed") {
        if (this.modal) return;
        window.keyboard.detach();
        this.modal = new Modal({
            type: "custom",
            title: _t("ext.title"),
            html: `<div id="extensions"><div class="ext_tabs"></div><div class="ext_body"></div></div>`
        }, () => {
            this.modal = null;
            window.keyboard.attach();
            if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
        });
        const root = document.getElementById("extensions");
        root.addEventListener("keydown", e => { if (e.key !== "Tab" && e.key !== "Escape" && e.target.tagName === "INPUT") e.stopPropagation(); });
        this.body = root.querySelector(".ext_body");
        root.querySelector(".ext_tabs").append(...["installed", "browse", "share"].map(id =>
            el("button", { textContent: _t(`ext.tab.${id}`), onclick: () => this.show(id) })));
        await this.show(tab);
    }

    _refreshOpen() {
        if (this.modal && this.tab !== "share") this.show(this.tab);
    }

    async show(tab) {
        this.tab = tab;
        document.querySelectorAll("#extensions .ext_tabs button").forEach((b, i) => b.classList.toggle("active", ["installed", "browse", "share"][i] === tab));
        this.body.replaceChildren(el("p", { textContent: _t("ext.loading") }));
        try {
            const nodes = await this[`_${tab}`]();
            if (this.tab === tab && this.modal) this.body.replaceChildren(...nodes);
        } catch (e) {
            if (this.tab === tab && this.modal) this.body.replaceChildren(el("p", { className: "ssh_warning", textContent: cleanError(e) }));
        }
    }

    _row(x, buttons, notes = []) {
        const about = [_t("ext.by", { publisher: x.publisher }), x.license, x.contents.map(c => _t(`ext.kind.${c}`)).join(", ")].filter(Boolean).join(" · ");
        return el("div", { className: "ext_row" },
            el("div", { className: "ext_text" },
                el("b", { textContent: `${x.name} ${x.version}` }),
                el("small", { textContent: about }),
                x.description ? el("span", { textContent: x.description }) : null,
                ...notes.filter(Boolean).map(n => el("em", { textContent: n }))),
            el("div", { className: "ext_buttons" }, ...buttons));
    }

    // ---- Installed ----

    async _installed() {
        const { disabled, installed } = await window.exdex.extensions.list();
        const widgets = await window.exdex.widgets.list();
        const { Widgets, SLOTS } = require("./widgets.js");
        // Where each widget is shown
        const places = x => widgets.filter(w => w.extension === x.id).map(w => {
            const key = Widgets.key(w);
            const select = el("select", { onchange: e => window.widgets.place(key, e.target.value) },
                ...["", ...SLOTS].map(s => el("option", { value: s, textContent: s ? _t(`widgets.slot.${s}`) : _t("widgets.off"), selected: (Widgets.places()[key] || "") === s })));
            return el("label", { textContent: `${w.name} ` }, select);
        });
        const run = fn => async () => { try { await fn(); } catch (e) { this._error(e); } this.show("installed"); };
        const rows = installed.map(x => this._row(x, [
            ...(x.enabled && !x.broken && !x.revoked ? places(x) : []),
            x.contents.includes("themes") && x.enabled && !x.broken && !x.revoked ? el("button", { textContent: _t("ext.tryTheme"), onclick: () => this._chooseTheme(x.id) }) : null,
            x.update && !x.revoked ? el("button", { textContent: _t("ext.update", { version: x.update }), onclick: () => this._install(() => window.exdex.extensions.openCatalog(x.id)) }) : null,
            !x.broken && !x.revoked ? el("button", { textContent: x.enabled ? _t("ext.disable") : _t("ext.enable"), onclick: run(() => window.exdex.extensions.enable(x.id, !x.enabled).then(() => this._changed())) }) : null,
            el("button", { textContent: _t("ext.remove"), onclick: run(() => window.exdex.extensions.remove(x.id).then(() => this._changed())) })
        ].filter(Boolean), [
            x.revoked ? _t("ext.revoked", { reason: x.revoked }) : null,
            x.broken ? _t("ext.broken") : null,
            x.signed ? null : _t("ext.unsigned"),
            x.permissions.length ? _t("ext.permissions", { list: x.permissions.map(p => _t(`ext.permission.${p}`)).join(", ") }) : null
        ]));
        return [
            disabled ? el("p", { className: "ssh_warning", textContent: _t("ext.safeMode") }) : null,
            el("div", { className: "ext_actions" }, el("button", { textContent: _t("ext.fromFile"), onclick: () => this._install(() => window.exdex.extensions.openFile()) })),
            ...(rows.length ? rows : [el("p", { textContent: _t("ext.none") })])
        ].filter(Boolean);
    }

    _changed() {
        if (window.widgets) window.widgets.reload();
    }

    _error(e) {
        window.notice(cleanError(e), _t("ext.title"));
    }

    // Shows what a package contains and may do, and installs it after a yes
    async _install(choose) {
        let info;
        try {
            info = await choose();
        } catch (e) {
            return this._error(e);
        }
        if (!info) return;
        if (!info.signed && !info.unsignedAllowed) {
            new Modal({ type: "warning", title: _t("ext.title"), message: _t("ext.unsignedRefused", { name: window._escapeHtml(info.name) }) });
            return;
        }
        const install = async () => {
            modal.close();
            try {
                await window.exdex.extensions.install(info.sha256);
                window.notice(_t("ext.installedNotice", { name: info.name, version: info.version }), _t("ext.title"));
                this._changed();
            } catch (e) {
                this._error(e);
            }
            if (this.modal) this.show("installed");
        };
        const modal = new Modal({
            type: "custom",
            title: _t("ext.installTitle"),
            html: `<div class="ext_confirm"></div>`,
            buttons: [{ label: info.replaces ? _t("ext.installUpdate") : _t("ext.install"), action: install }]
        });
        const fresh = info.replaces ? info.newPermissions : info.permissions;
        document.querySelector(`#modal_${modal.id} .ext_confirm`).append(...[
            this._row(info, [], [info.signed ? null : _t("ext.unsigned"), info.replaces ? _t("ext.replaces", { version: info.replaces }) : null]),
            info.contents.includes("widgets") ? el("p", { textContent: _t("widgets.aboutPlace") }) : null,
            el("h5", { textContent: fresh.length ? _t(info.replaces ? "ext.newPermissions" : "ext.willGet") : _t("ext.noPermissions") }),
            el("ul", {}, ...fresh.map(p => el("li", { textContent: _t(`ext.permission.${p}`) })))].filter(Boolean));
    }

    // ---- Catalog ----

    async _browse() {
        const { packages: list, errors } = await window.exdex.extensions.catalog();
        const search = el("input", { type: "text", placeholder: _t("ext.search"), spellcheck: false });
        const out = el("div", {});
        const render = () => {
            const q = search.value.toLowerCase();
            const rows = list.filter(p => !p.revoked && `${p.name} ${p.publisher} ${p.description} ${p.contents.join(" ")}`.toLowerCase().includes(q)).map(p => this._row(p, [
                p.installed === p.version
                    ? el("small", { textContent: _t("ext.isInstalled") })
                    : el("button", { textContent: p.installed ? _t("ext.update", { version: p.version }) : _t("ext.install"), onclick: () => this._install(() => window.exdex.extensions.openCatalog(p.id)) })
            ], [p.source === "team" ? _t("ext.team") : null, p.permissions.length ? _t("ext.permissions", { list: p.permissions.map(x => _t.has(`ext.permission.${x}`) ? _t(`ext.permission.${x}`) : x).join(", ") }) : null]));
            out.replaceChildren(...(rows.length ? rows : [el("p", { textContent: _t("ext.noMatch") })]));
        };
        search.addEventListener("input", render);
        render();
        return [...errors.map(e => el("p", { className: "ssh_warning", textContent: e })), el("div", { className: "ext_actions" }, search), out];
    }

    // ---- Share ----

    async _share() {
        const field = (label, input) => el("label", { className: "ext_field" }, el("span", { textContent: label }), input);
        const text = (value = "", placeholder = "") => el("input", { type: "text", value, placeholder, spellcheck: false });
        const id = text("", "com.example.my-theme"), name = text(), version = text("1.0.0"), publisher = text(), license = text("CC0-1.0"), description = text();
        const theme = el("input", { type: "checkbox", checked: true });
        const own = (await window.exdex.snippets.list()).filter(s => !s.source);
        const runbooks = (await window.exdex.runbooks.list()).filter(r => !r.source);
        const boxes = own.map(s => ({ s, box: el("input", { type: "checkbox" }) }));
        const bookBoxes = runbooks.map(r => ({ r, box: el("input", { type: "checkbox" }) }));
        const error = el("p", { className: "ssh_warning" });
        const save = async () => {
            error.textContent = "";
            try {
                const { theme: data } = host.loadTheme(window.settings.theme);
                const file = await window.exdex.extensions.exportTo({
                    id: id.value.trim(), name: name.value.trim(), version: version.value.trim(), publisher: publisher.value.trim(), license: license.value.trim(), description: description.value.trim(),
                    theme: theme.checked ? { name: window.settings.theme, data } : null,
                    snippets: boxes.filter(b => b.box.checked).map(b => b.s),
                    runbooks: bookBoxes.filter(b => b.box.checked).map(b => b.r)
                });
                if (file) window.notice(_t("ext.exported", { file }), _t("ext.title"));
            } catch (e) {
                error.textContent = cleanError(e);
            }
        };
        return [
            el("p", { textContent: _t("ext.shareAbout") }),
            field(_t("ext.field.id"), id), field(_t("ext.field.name"), name), field(_t("ext.field.version"), version),
            field(_t("ext.field.publisher"), publisher), field(_t("ext.field.license"), license), field(_t("ext.field.description"), description),
            field(_t("ext.field.theme", { name: window.settings.theme }), theme),
            ...boxes.map(b => field(_t("ext.field.snippet", { name: b.s.name }), b.box)),
            ...bookBoxes.map(b => field(_t("ext.field.runbook", { name: b.r.name }), b.box)),
            error,
            el("div", { className: "ext_actions" }, el("button", { textContent: _t("ext.export"), onclick: save }))
        ];
    }

    // ---- Trying a theme ----

    // Shows the theme; without "Keep" within 15 seconds the old one comes back
    _chooseTheme(extension) {
        const names = host.extensionNames("themes").filter(n => n.startsWith(`${extension}/`));
        if (names.length === 1) return ExtensionsUi.tryTheme(names[0]);
        const modal = new Modal({
            type: "custom",
            title: _t("ext.tryTheme"),
            html: "",
            buttons: names.map(n => ({ label: window._escapeHtml(n.slice(extension.length + 1)), action: () => { modal.close(); ExtensionsUi.tryTheme(n); } }))
        });
    }

    static tryTheme(name) {
        sessionStorage.setItem(TRIAL_KEY, JSON.stringify({ name, previous: window.settings.theme, until: Date.now() + TRIAL_MS + 8000 }));
        window.themeChanger(name);
    }

    // After the reload of a trial: asks, counting down
    static resumeTrial() {
        let trial;
        try { trial = JSON.parse(sessionStorage.getItem(TRIAL_KEY)); } catch (e) { /* none */ }
        sessionStorage.removeItem(TRIAL_KEY);
        if (!trial || trial.name !== window.settings.theme || Date.now() > trial.until + 60000) return;
        let kept = false;
        let seconds = TRIAL_MS / 1000;
        const keep = () => {
            kept = true;
            const saved = host.readJson(settingsFile);
            saved.theme = trial.name;
            fs.writeFileSync(settingsFile, JSON.stringify(saved, "", 4));
            modal.close();
        };
        const modal = new Modal({
            type: "custom",
            title: _t("ext.keepTitle"),
            html: `<h5 class="ext_countdown"></h5>`,
            buttons: [{ label: _t("ext.keep"), action: keep }]
        }, () => {
            clearInterval(timer);
            if (!kept) window.themeChanger(trial.previous);
        });
        const out = document.querySelector(`#modal_${modal.id} .ext_countdown`);
        const tick = () => {
            out.textContent = _t("ext.keepQuestion", { seconds });
            if (seconds-- <= 0) modal.close();
        };
        const timer = setInterval(tick, 1000);
        tick();
    }
}

module.exports = { ExtensionsUi };
