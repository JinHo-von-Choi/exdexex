// SSH screens of the window: questions from the main process during a connection
// (passwords, passphrases, one-time codes, host keys), the host list (quick connect with
// Ctrl+Shift+O, or docked on the left), and the host editor.
// Secrets typed here go straight back to the main process and are not kept in the page.

const esc = v => window._escapeHtml(String(v === undefined || v === null ? "" : v));

class SshUi {
    constructor() {
        this.hosts = [];
        this.panel = null;
        window.exdex.ssh.onPrompt((id, request) => this.prompt(id, request));
    }

    // ---- Questions during a connection ----

    prompt(id, req) {
        const answer = value => {
            window.exdex.ssh.answer(id, value);
            window.keyboard.attach();
        };
        window.keyboard.detach();
        const fieldId = i => `ssh_prompt_${id}_${i}`;
        let title, html, fields = [], remember = false, accept = null;
        switch (req.type) {
            case "password":
                title = _t("ssh.passwordTitle");
                html = `<h5>${_t("ssh.passwordFor", { user: esc(req.username), host: esc(req.host) })}</h5>`;
                fields = [{ secret: true }];
                remember = true;
                break;
            case "passphrase":
                title = _t("ssh.passphraseTitle");
                html = `<h5>${req.retry ? _t("ssh.passphraseWrong") + "<br>" : ""}${_t("ssh.passphraseFor", { file: esc(req.file) })}</h5>`;
                fields = [{ secret: true }];
                remember = true;
                break;
            case "interactive":
                title = esc(req.name) || _t("ssh.interactiveTitle", { host: esc(req.host) });
                html = req.instructions ? `<h5>${esc(req.instructions)}</h5>` : "";
                fields = req.prompts.map(p => ({ label: p.text, secret: !p.echo }));
                break;
            case "hostkey":
                title = _t("ssh.hostkeyTitle");
                html = `<h5>${_t("ssh.hostkeyNew", { host: esc(req.host) })}<br><br><code>${esc(req.keyType)} ${esc(req.fingerprint)}</code><br><br>${_t("ssh.hostkeyCheck")}</h5>`;
                accept = _t("ssh.hostkeyAccept");
                break;
            case "address-changed":
                title = _t("ssh.addressChangedTitle");
                html = `<h5 class="ssh_warning">${_t("ssh.addressChanged", { host: esc(req.host), from: esc(req.from), to: esc(req.to) })}</h5>`;
                accept = _t("ssh.addressAccept");
                break;
            case "hostkey-changed":
                title = _t("ssh.hostkeyChangedTitle");
                html = `<h5 class="ssh_warning">${_t("ssh.hostkeyChanged", { host: esc(req.host) })}<br><br><code>${esc(req.keyType)} ${esc(req.fingerprint)}</code></h5>
                        <h5>${_t("ssh.hostkeyChangedConfirm")}</h5>`;
                fields = [{ label: _t("ssh.hostkeyChangedType"), secret: false }];
                accept = _t("ssh.hostkeyReplace");
                break;
            case "vault-unlock":
                title = _t("ssh.vaultUnlockTitle");
                html = `<h5>${_t("ssh.vaultUnlock")}</h5>`;
                fields = [{ secret: true }];
                break;
            case "vault-create":
                title = _t("ssh.vaultCreateTitle");
                html = `<h5>${_t("ssh.vaultCreate")}</h5>`;
                fields = [{ label: _t("ssh.vaultNewPassword"), secret: true }, { label: _t("ssh.vaultRepeatPassword"), secret: true }];
                break;
            default:
                answer(null);
                return;
        }
        html += fields.map((f, i) => `<div class="ssh_field">${f.label ? `<label for="${fieldId(i)}">${esc(f.label)}</label>` : ""}
            <input id="${fieldId(i)}" type="${f.secret ? "password" : "text"}" autocomplete="off" spellcheck="false"></div>`).join("");
        if (remember) html += `<div class="ssh_field"><label><input type="checkbox" id="${fieldId("remember")}"> ${_t("ssh.remember")}</label></div>`;

        let done = false;
        const finish = ok => {
            if (done) return;
            done = true;
            if (!ok) return answer(null);
            const values = fields.map((f, i) => document.getElementById(fieldId(i)).value);
            if (req.type === "hostkey-changed" && values[0].trim().toLowerCase() !== "yes") return answer(null);
            if (req.type === "vault-create" && (values[0] !== values[1] || values[0].length < 8)) {
                done = false;
                document.getElementById(fieldId(1)).value = "";
                document.getElementById(fieldId(1)).placeholder = _t("ssh.vaultPasswordRule");
                return;
            }
            const rememberBox = document.getElementById(fieldId("remember"));
            answer({ accept: true, value: values[0], values, remember: Boolean(rememberBox && rememberBox.checked) });
            modal.close();
        };
        const modal = new Modal({
            type: "custom",
            title,
            html: `<div class="ssh_prompt">${html}</div>`,
            buttons: [{ label: accept || _t("ssh.ok"), action: () => finish(true) }]
        }, () => finish(false));
        setTimeout(() => {
            const first = document.getElementById(fieldId(0));
            if (first) first.focus();
            document.querySelectorAll(`[id^="ssh_prompt_${id}_"]`).forEach(input => input.addEventListener("keydown", e => {
                e.stopPropagation();
                if (e.key === "Enter") finish(true);
            }));
        }, 50);
    }

    // ---- Host list ----

    async refresh() {
        this.hosts = await window.exdex.hosts.list();
    }

    // mode "palette": centered, closes after connecting; "drawer": docked on the left
    async open(mode = "palette") {
        await this.refresh();
        if (this.panel) this.close();
        const panel = document.createElement("div");
        panel.id = "host_panel";
        panel.className = mode;
        panel.innerHTML = `<div class="host_panel_head">
                <input type="text" spellcheck="false" placeholder="${esc(_t("ssh.searchHosts"))}">
                <button data-act="add">${_t("ssh.addHost")}</button>
                <button data-act="import">${_t("ssh.importConfig")}</button>
                <button data-act="vault-export">${_t("ssh.vaultExportButton")}</button>
                <button data-act="vault-import">${_t("ssh.vaultImportButton")}</button>
                <button data-act="close">×</button>
            </div>
            <ul class="host_list"></ul>
            <p class="host_panel_hint">${_t("ssh.panelHint")}</p>`;
        document.body.append(panel);
        this.panel = panel;
        this.mode = mode;
        window.keyboard.detach();
        const input = panel.querySelector("input");
        input.addEventListener("input", () => this._renderList(input.value));
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            const items = [...panel.querySelectorAll(".host_list li[data-id]")];
            let i = items.findIndex(li => li.classList.contains("selected"));
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (items[i]) items[i].classList.remove("selected");
                i = e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
                if (items[i]) { items[i].classList.add("selected"); items[i].scrollIntoView({ block: "nearest" }); }
            } else if (e.key === "Enter" && items[Math.max(0, i)]) {
                this.connect(items[Math.max(0, i)].dataset.id, e.shiftKey ? "split" : "tab");
            } else if (e.key === "Escape") {
                this.close();
            }
        });
        panel.querySelector("[data-act=add]").addEventListener("click", () => this.edit(null));
        panel.querySelector("[data-act=import]").addEventListener("click", () => this.importConfig());
        panel.querySelector("[data-act=vault-export]").addEventListener("click", () => this.vaultFile("export"));
        panel.querySelector("[data-act=vault-import]").addEventListener("click", () => this.vaultFile("import"));
        panel.querySelector("[data-act=close]").addEventListener("click", () => this.close());
        this._renderList("");
        input.focus();
    }

    close() {
        if (!this.panel) return;
        this.panel.remove();
        this.panel = null;
        window.keyboard.attach();
        if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
    }

    // Fuzzy match: the letters of the query appear in order
    _matches(host, query) {
        const text = `${host.label} ${host.username}@${host.hostname} ${host.group} ${host.tags.join(" ")}`.toLowerCase();
        let i = 0;
        for (const ch of query.toLowerCase().replace(/\s+/g, "")) {
            i = text.indexOf(ch, i);
            if (i < 0) return false;
            i++;
        }
        return true;
    }

    _renderList(query) {
        const list = this.panel.querySelector(".host_list");
        const hosts = this.hosts.filter(h => this._matches(h, query));
        const groups = new Map();
        hosts.forEach(h => {
            const g = h.group || "";
            if (!groups.has(g)) groups.set(g, []);
            groups.get(g).push(h);
        });
        list.innerHTML = hosts.length ? "" : `<li class="host_empty">${this.hosts.length ? _t("ssh.noMatch") : _t("ssh.noHosts")}</li>`;
        [...groups.keys()].sort().forEach(g => {
            if (g) list.insertAdjacentHTML("beforeend", `<li class="host_group">${esc(g)}</li>`);
            groups.get(g).forEach(h => {
                const li = document.createElement("li");
                li.dataset.id = h.id;
                li.innerHTML = `<span class="host_color"${h.color ? ` style="background:${esc(h.color)}"` : ""}></span>
                    <span class="host_label">${esc(h.label)}</span>
                    <span class="host_addr">${esc(h.username ? h.username + "@" : "")}${esc(h.hostname)}${h.port !== 22 ? ":" + h.port : ""}</span>
                    <span class="host_tags">${h.tags.map(t => `<i>${esc(t)}</i>`).join("")}</span>
                    <button data-act="shell">${_t("ssh.shellIntegration")}</button>
                    <button data-act="edit">${_t("ssh.edit")}</button>
                    <button data-act="delete">${_t("ssh.delete")}</button>`;
                li.addEventListener("click", e => {
                    const act = e.target.dataset && e.target.dataset.act;
                    if (act === "edit") return this.edit(h.id);
                    if (act === "shell") return this.shellIntegration(h);
                    if (act === "delete") return this.remove(h.id);
                    this.connect(h.id, e.shiftKey ? "split" : "tab");
                });
                list.append(li);
            });
        });
        const first = list.querySelector("li[data-id]");
        if (first) first.classList.add("selected");
    }

    // where: "tab" (new tab) or "split" (next to the focused pane)
    async connect(hostId, where = "tab") {
        if (this.mode === "palette") this.close();
        await window.workspace.openSsh(hostId, where);
    }

    async remove(hostId) {
        const h = this.hosts.find(x => x.id === hostId);
        if (!h) return;
        await window.exdex.hosts.remove(hostId);
        await this.refresh();
        if (this.panel) this._renderList(this.panel.querySelector("input").value);
    }

    // Installs or removes the shell integration on a host that has a connected pane
    async shellIntegration(h) {
        const clean = e => e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
        const warn = message => new Modal({ type: "warning", title: _t("ssh.shellIntegration"), message });
        const session = window.workspace.sessionOfHost(h.id);
        if (!session) return warn(_t("ssh.shellConnectFirst", { host: esc(h.label) }));
        let plan;
        try {
            plan = await window.exdex.shellIntegration.plan(session);
        } catch (e) {
            return warn(esc(clean(e)));
        }
        const run = async action => {
            modal.close();
            try {
                await window.exdex.shellIntegration[action](session);
                window.notice(_t(action === "install" ? "ssh.shellInstalled" : "ssh.shellRemoved", { host: h.label }));
            } catch (e) {
                warn(esc(clean(e)));
            }
        };
        const buttons = [{ label: _t("ssh.shellInstall"), action: () => run("install") }];
        if (plan.installed) buttons.push({ label: _t("ssh.shellRemove"), action: () => run("remove") });
        const modal = new Modal({
            type: "custom",
            title: `${_t("ssh.shellIntegration")} — ${esc(h.label)}`,
            html: `<h5>${_t("ssh.shellAbout")}</h5><ul class="ssh_skipped">${plan.files.map(f => `<li>${esc(f)}</li>`).join("")}</ul>`,
            buttons
        });
    }

    async importConfig() {
        const result = await window.exdex.hosts.importSshConfig();
        await this.refresh();
        if (this.panel) this._renderList("");
        const skipped = result.skipped.map(s => `<li>${esc(s.value || s.file || "")} — ${esc(_t("ssh.skip." + s.reason))}</li>`).join("");
        const agent = result.forwardAgentRequested.length ? `<p>${_t("ssh.importAgent", { hosts: esc(result.forwardAgentRequested.join(", ")) })}</p>` : "";
        new Modal({
            type: "custom",
            title: _t("ssh.importTitle"),
            html: `<h5>${_t("ssh.importResult", { added: result.added, updated: result.updated })}</h5>${agent}${skipped ? `<h5>${_t("ssh.importSkipped")}</h5><ul class="ssh_skipped">${skipped}</ul>` : ""}`
        });
    }

    // Asks for the password of a .exdexvault file, then the main process asks for the file.
    // kind: "export" or "import"
    vaultFile(kind) {
        const id = `vault_file_${Date.now()}`;
        const exporting = kind === "export";
        const modal = new Modal({
            type: "custom",
            title: _t(exporting ? "ssh.vaultExportTitle" : "ssh.vaultImportTitle"),
            html: `<div class="ssh_prompt"><h5>${_t(exporting ? "ssh.vaultExport" : "ssh.vaultImport")}</h5>
                <div class="ssh_field"><label for="${id}_1">${_t("ssh.vaultFilePassword")}</label><input id="${id}_1" type="password" autocomplete="off"></div>
                ${exporting ? `<div class="ssh_field"><label for="${id}_2">${_t("ssh.vaultRepeatPassword")}</label><input id="${id}_2" type="password" autocomplete="off"></div>` : ""}
                <p id="${id}_error" class="ssh_warning"></p></div>`,
            buttons: [{ label: _t("ssh.ok"), action: () => submit() }]
        });
        let busy = false;
        const submit = async () => {
            if (busy) return;
            const password = document.getElementById(`${id}_1`).value;
            const error = document.getElementById(`${id}_error`);
            if (password.length < 8 || (exporting && password !== document.getElementById(`${id}_2`).value)) {
                error.textContent = _t("ssh.vaultPasswordRule");
                return;
            }
            busy = true;
            error.textContent = "";
            try {
                const r = exporting ? await window.exdex.vault.exportTo(password) : await window.exdex.vault.importFrom(password);
                if (r.canceled) return;
                modal.close();
                if (!exporting) {
                    await this.refresh();
                    if (this.panel) this._renderList(this.panel.querySelector("input").value);
                }
                new Modal({
                    type: "info",
                    title: _t(exporting ? "ssh.vaultExportTitle" : "ssh.vaultImportTitle"),
                    message: exporting
                        ? _t("ssh.vaultExportDone", { hosts: r.hosts, secrets: r.secrets, file: esc(r.file) })
                        : _t("ssh.vaultImportDone", { hosts: r.hosts, secrets: r.secrets, inFile: r.secretsInFile })
                });
            } catch (e) {
                error.textContent = _t("ssh.vaultFileFailed", { error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") });
            } finally {
                busy = false;
            }
        };
        setTimeout(() => {
            const inputs = document.querySelectorAll(`[id^="${id}_"]`);
            inputs.forEach(input => input.addEventListener("keydown", e => {
                e.stopPropagation();
                if (e.key === "Enter") submit();
            }));
            if (inputs[0]) inputs[0].focus();
        }, 50);
    }

    // ---- Host editor ----

    async edit(hostId) {
        await this.refresh();
        const h = this.hosts.find(x => x.id === hostId) || { port: 22, useAgent: true, telemetry: true, tags: [], identityFiles: [] };
        const others = this.hosts.filter(x => x.id !== hostId);
        const jumpIds = h.jumpHostIds && h.jumpHostIds.length ? h.jumpHostIds : h.jumpHostId ? [h.jumpHostId] : [];
        const colors = [null, "#ff5c5c", "#ffb84d", "#5cd65c", "#4dc3ff", "#c77dff"];
        const id = `host_edit_${Date.now()}`;
        const row = (key, label, input) => `<tr><td>${label}</td><td>${input}</td></tr>`;
        const text = (key, value, extra = "") => `<input type="text" id="${id}_${key}" value="${esc(value)}" spellcheck="false" ${extra}>`;
        const check = (key, value) => `<input type="checkbox" id="${id}_${key}" ${value ? "checked" : ""}>`;
        window.keyboard.detach();
        const saveHost = async () => {
            const v = key => document.getElementById(`${id}_${key}`);
            // Jump hosts are typed as labels, separated by commas
            const hopNames = v("jumpHosts").value.split(",").map(s => s.trim()).filter(Boolean);
            const hops = hopNames.map(name => (others.find(o => o.label === name) || {}).id);
            if (hops.includes(undefined)) {
                document.getElementById(`${id}_error`).textContent = _t("ssh.jumpHostUnknown", { name: hopNames[hops.indexOf(undefined)] });
                return;
            }
            try {
                await window.exdex.hosts.save({
                    id: h.id,
                    label: v("label").value,
                    hostname: v("hostname").value,
                    port: Number(v("port").value) || 22,
                    username: v("username").value,
                    identityFiles: v("identityFiles").value.split(",").map(s => s.trim()).filter(Boolean),
                    useAgent: v("useAgent").checked,
                    forwardAgent: v("forwardAgent").checked,
                    jumpHostId: hops.length === 1 ? hops[0] : null,
                    jumpHostIds: hops.length > 1 ? hops : [],
                    multiplexer: v("multiplexer").value || null,
                    multiplexerSession: v("multiplexerSession").value.trim(),
                    group: v("group").value,
                    tags: v("tags").value.split(",").map(s => s.trim()).filter(Boolean),
                    color: v("color").value || null,
                    telemetry: v("telemetry").checked,
                    legacyAlgorithms: v("legacyAlgorithms").checked
                });
            } catch (e) {
                document.getElementById(`${id}_error`).textContent = e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
                return;
            }
            modal.close();
            await this.refresh();
            if (this.panel) this._renderList(this.panel.querySelector("input").value);
        };
        const modal = new Modal({
            type: "custom",
            title: hostId ? _t("ssh.editTitle") : _t("ssh.addTitle"),
            html: `<table class="host_editor">
                ${row("label", _t("ssh.field.label"), text("label", h.label))}
                ${row("hostname", _t("ssh.field.hostname"), text("hostname", h.hostname))}
                ${row("port", _t("ssh.field.port"), `<input type="number" id="${id}_port" value="${esc(h.port)}" min="1" max="65535">`)}
                ${row("username", _t("ssh.field.username"), text("username", h.username))}
                ${row("identityFiles", _t("ssh.field.identityFiles"), text("identityFiles", (h.identityFiles || []).join(", "), `placeholder="~/.ssh/id_ed25519"`))}
                ${row("useAgent", _t("ssh.field.useAgent"), check("useAgent", h.useAgent !== false))}
                ${row("forwardAgent", _t("ssh.field.forwardAgent"), check("forwardAgent", h.forwardAgent))}
                ${row("jumpHosts", _t("ssh.field.jumpHost"), text("jumpHosts", jumpIds.map(x => (others.find(o => o.id === x) || { label: "" }).label).filter(Boolean).join(", "), `list="${id}_labels" placeholder="bastion, inner"`) + `<datalist id="${id}_labels">${others.map(o => `<option value="${esc(o.label)}">`).join("")}</datalist>`)}
                ${row("multiplexer", _t("ssh.field.multiplexer"), `<select id="${id}_multiplexer">${["", "tmux", "zellij"].map(m => `<option value="${m}" ${m === (h.multiplexer || "") ? "selected" : ""}>${m || _t("ssh.none")}</option>`).join("")}</select> ` + text("multiplexerSession", h.multiplexerSession || "exdexex", `maxlength="32" title="${esc(_t("ssh.field.multiplexerSession"))}"`))}
                ${row("group", _t("ssh.field.group"), text("group", h.group))}
                ${row("tags", _t("ssh.field.tags"), text("tags", (h.tags || []).join(", "), `placeholder="production, db"`))}
                ${row("color", _t("ssh.field.color"), `<select id="${id}_color">${colors.map(c => `<option value="${c || ""}" ${c === (h.color || null) ? "selected" : ""}>${c ? c : _t("ssh.none")}</option>`).join("")}</select>`)}
                ${row("telemetry", _t("ssh.field.telemetry"), check("telemetry", h.telemetry !== false))}
                ${row("legacyAlgorithms", _t("ssh.field.legacyAlgorithms"), check("legacyAlgorithms", h.legacyAlgorithms))}
            </table><h5 id="${id}_error" class="ssh_warning"></h5>`,
            buttons: [{ label: _t("button.saveToDisk"), action: () => saveHost() }]
        }, () => {
            window.keyboard.attach();
            if (this.panel) this.panel.querySelector("input").focus();
        });
        document.querySelectorAll(`.host_editor input, .host_editor select`).forEach(el => el.addEventListener("keydown", e => e.stopPropagation()));
    }
}

module.exports = { SshUi };
