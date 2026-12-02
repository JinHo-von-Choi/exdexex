// Port forwarding (Ctrl+Shift+R) and command snippets (Ctrl+Shift+U)
const bytes = require("pretty-bytes");
const esc = v => window._escapeHtml(String(v === undefined || v === null ? "" : v));
const clean = msg => String(msg).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const { deliver } = require("./paste.js");
const LOOPBACK = ["127.0.0.1", "::1", "localhost"];

class ToolsUi {
    constructor() {
        this.tunnelState = [];
        window.exdex.tunnels.onUpdate(list => {
            this.tunnelState = list;
            if (document.getElementById("tunnel_table")) this._renderTunnelRows();
        });
    }

    // ---- Tunnels ----

    async openTunnels() {
        if (document.getElementById("tunnel_table")) return;
        this.hosts = await window.exdex.hosts.list();
        this.tunnelState = await window.exdex.tunnels.list();
        const focused = window.workspace.focusedNode();
        const hostOptions = this.hosts.map(h => `<option value="${esc(h.id)}" ${focused && focused.hostId === h.id ? "selected" : ""}>${esc(h.label)}</option>`).join("");
        window.keyboard.detach();
        new Modal({
            type: "custom",
            title: _t("tunnels.title"),
            html: `<table id="tunnel_table" class="tool_table"></table>
                <h5>${_t("tunnels.add")}</h5>
                <div class="tool_form">
                    <select id="tun_host">${hostOptions}</select>
                    <select id="tun_type">
                        <option value="local">${_t("tunnels.type.local")}</option>
                        <option value="remote">${_t("tunnels.type.remote")}</option>
                        <option value="dynamic">${_t("tunnels.type.dynamic")}</option>
                    </select>
                    <input id="tun_bindHost" value="127.0.0.1" title="${esc(_t("tunnels.bindHost"))}">
                    <input id="tun_bindPort" type="number" placeholder="${esc(_t("tunnels.bindPort"))}">
                    <input id="tun_dstHost" placeholder="${esc(_t("tunnels.dstHost"))}">
                    <input id="tun_dstPort" type="number" placeholder="${esc(_t("tunnels.dstPort"))}">
                    <label><input id="tun_autoStart" type="checkbox"> ${_t("tunnels.autoStart")}</label>
                </div>
                <p class="tool_hint">${_t("tunnels.hint")}</p>
                <h5 id="tun_error" class="ssh_warning"></h5>`,
            buttons: [{ label: _t("tunnels.addButton"), action: () => this._addTunnel() }]
        }, () => window.keyboard.attach());
        document.querySelectorAll(".tool_form input, .tool_form select").forEach(el => el.addEventListener("keydown", e => e.stopPropagation()));
        this._renderTunnelRows();
    }

    _renderTunnelRows() {
        const table = document.getElementById("tunnel_table");
        const rows = [];
        for (const h of this.hosts) {
            for (const t of h.tunnels) {
                const st = this.tunnelState.find(x => x.id === t.id);
                const active = st && st.active;
                const where = t.type === "dynamic" ? "SOCKS5" : `${t.dstHost}:${t.dstPort}`;
                const state = active ? _t("tunnels.active", { n: st.connections, in: bytes(st.bytesIn), out: bytes(st.bytesOut) })
                    : (st && st.error ? `${_t("tunnels.stopped")}: ${st.error}` : _t("tunnels.stopped"));
                rows.push(`<tr data-host="${esc(h.id)}" data-id="${esc(t.id)}">
                    <td>${esc(h.label)}</td><td>${_t("tunnels.short." + t.type)}</td>
                    <td>${esc(t.bindHost)}:${esc(t.bindPort)}${LOOPBACK.includes(t.bindHost) ? "" : ` <span class="ssh_warning">${_t("tunnels.public")}</span>`}</td>
                    <td>${esc(where)}</td><td>${esc(state)}${t.type === "dynamic" ? ` <i>(${_t("tunnels.noAuth")})</i>` : ""}</td>
                    <td><button data-act="${active ? "stop" : "start"}">${active ? _t("tunnels.stop") : _t("tunnels.start")}</button>
                        <button data-act="delete">${_t("ssh.delete")}</button></td></tr>`);
            }
        }
        table.innerHTML = `<tr><th>${_t("tunnels.col.host")}</th><th>${_t("tunnels.col.type")}</th><th>${_t("tunnels.col.listen")}</th><th>${_t("tunnels.col.to")}</th><th>${_t("tunnels.col.state")}</th><th></th></tr>`
            + (rows.join("") || `<tr><td colspan="6">${_t("tunnels.none")}</td></tr>`);
        table.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
            const tr = b.closest("tr");
            this._tunnelAction(b.dataset.act, tr.dataset.host, tr.dataset.id);
        }));
    }

    async _tunnelAction(act, hostId, id) {
        const error = document.getElementById("tun_error");
        error.textContent = "";
        try {
            if (act === "stop") return await window.exdex.tunnels.stop(id);
            if (act === "delete") {
                await window.exdex.tunnels.stop(id);
                const host = this.hosts.find(h => h.id === hostId);
                await window.exdex.hosts.save(Object.assign({}, host, { tunnels: host.tunnels.filter(t => t.id !== id) }));
                this.hosts = await window.exdex.hosts.list();
                return this._renderTunnelRows();
            }
            const t = this.hosts.find(h => h.id === hostId).tunnels.find(x => x.id === id);
            const start = async external => {
                error.textContent = _t("tunnels.starting");
                try {
                    await window.exdex.tunnels.start(hostId, id, external);
                    error.textContent = "";
                } catch (e) {
                    error.textContent = clean(e.message);
                }
            };
            if (LOOPBACK.includes(t.bindHost)) return start(false);
            // A listener on a network address is reachable from other computers: ask first
            const startPublic = () => { confirm.close(); start(true); };
            const confirm = new Modal({
                type: "custom",
                title: _t("tunnels.publicTitle"),
                html: `<h5 class="ssh_warning">${_t("tunnels.publicConfirm", { addr: esc(`${t.bindHost}:${t.bindPort}`) })}</h5>`,
                buttons: [{ label: _t("tunnels.start"), action: () => startPublic() }]
            });
        } catch (e) {
            error.textContent = clean(e.message);
        }
    }

    async _addTunnel() {
        const v = id => document.getElementById(id);
        const host = this.hosts.find(h => h.id === v("tun_host").value);
        const error = v("tun_error");
        if (!host) { error.textContent = _t("tunnels.needHost"); return; }
        const tunnel = {
            type: v("tun_type").value,
            bindHost: v("tun_bindHost").value.trim() || "127.0.0.1",
            bindPort: Number(v("tun_bindPort").value),
            dstHost: v("tun_dstHost").value.trim(),
            dstPort: Number(v("tun_dstPort").value),
            autoStart: v("tun_autoStart").checked
        };
        try {
            const saved = await window.exdex.hosts.save(Object.assign({}, host, { tunnels: host.tunnels.concat([tunnel]) }));
            if (saved.tunnels.length === host.tunnels.length) { error.textContent = _t("tunnels.invalid"); return; }
        } catch (e) {
            error.textContent = clean(e.message);
            return;
        }
        error.textContent = "";
        this.hosts = await window.exdex.hosts.list();
        this._renderTunnelRows();
    }

    // ---- Snippets ----

    async openSnippets() {
        if (document.getElementById("snippet_panel")) return;
        this.snippets = await window.exdex.snippets.list();
        const panel = document.createElement("div");
        panel.id = "snippet_panel";
        panel.className = "palette";
        panel.innerHTML = `<div class="host_panel_head">
                <input type="text" spellcheck="false" placeholder="${esc(_t("snippets.search"))}">
                <button data-act="add">${_t("snippets.add")}</button>
                <button data-act="close">×</button>
            </div><ul class="host_list"></ul>
            <p class="host_panel_hint">${_t("snippets.hint")}</p>`;
        document.body.append(panel);
        window.keyboard.detach();
        const input = panel.querySelector("input");
        const close = () => {
            panel.remove();
            window.keyboard.attach();
            if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
        };
        const render = () => {
            const q = input.value.toLowerCase();
            const list = this.snippets.filter(s => `${s.name} ${s.command} ${s.tags.join(" ")}`.toLowerCase().includes(q));
            const ul = panel.querySelector("ul");
            ul.innerHTML = list.length ? "" : `<li class="host_empty">${this.snippets.length ? _t("ssh.noMatch") : _t("snippets.none")}</li>`;
            list.forEach((s, i) => {
                const li = document.createElement("li");
                li.dataset.id = s.id;
                if (i === 0) li.classList.add("selected");
                li.innerHTML = `<span class="host_label">${esc(s.name)}</span><span class="host_addr">${esc(s.command)}</span>
                    <span class="host_tags">${s.tags.map(t => `<i>${esc(t)}</i>`).join("")}</span>
                    ${s.source ? `<i>${esc(s.source.name)}</i>` : `<button data-act="edit">${_t("ssh.edit")}</button><button data-act="delete">${_t("ssh.delete")}</button>`}`;
                li.addEventListener("click", async e => {
                    const act = e.target.dataset && e.target.dataset.act;
                    if (act === "edit") return this.editSnippet(s, () => this._reloadSnippets(render));
                    if (act === "delete") { await window.exdex.snippets.remove(s.id); return this._reloadSnippets(render); }
                    close();
                    this.runSnippet(s);
                });
                ul.append(li);
            });
        };
        input.addEventListener("input", render);
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            const items = [...panel.querySelectorAll("li[data-id]")];
            let i = items.findIndex(li => li.classList.contains("selected"));
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (items[i]) items[i].classList.remove("selected");
                i = e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
                if (items[i]) items[i].classList.add("selected");
            } else if (e.key === "Enter" && items[Math.max(0, i)]) {
                const s = this.snippets.find(x => x.id === items[Math.max(0, i)].dataset.id);
                close();
                this.runSnippet(s);
            } else if (e.key === "Escape") {
                close();
            }
        });
        panel.querySelector("[data-act=add]").addEventListener("click", () => this.editSnippet(null, () => this._reloadSnippets(render)));
        panel.querySelector("[data-act=close]").addEventListener("click", close);
        render();
        input.focus();
    }

    async _reloadSnippets(render) {
        this.snippets = await window.exdex.snippets.list();
        render();
    }

    editSnippet(snippet, done) {
        const s = snippet || { name: "", command: "", tags: [], autoEnter: true };
        const saveSnippet = async () => {
            const v = id => document.getElementById(id);
            const saved = await window.exdex.snippets.save({
                id: s.id, name: v("snip_name").value, command: v("snip_command").value,
                tags: v("snip_tags").value.split(",").map(t => t.trim()).filter(Boolean), autoEnter: v("snip_enter").checked
            });
            if (!saved) { v("snip_error").textContent = _t("snippets.needCommand"); return; }
            modal.close();
            done();
        };
        const modal = new Modal({
            type: "custom",
            title: s.id ? _t("snippets.editTitle") : _t("snippets.addTitle"),
            html: `<table class="host_editor">
                <tr><td>${_t("snippets.name")}</td><td><input id="snip_name" value="${esc(s.name)}"></td></tr>
                <tr><td>${_t("snippets.command")}</td><td><input id="snip_command" value="${esc(s.command)}" placeholder="systemctl status {{service}}"></td></tr>
                <tr><td>${_t("snippets.tags")}</td><td><input id="snip_tags" value="${esc(s.tags.join(", "))}"></td></tr>
                <tr><td>${_t("snippets.autoEnter")}</td><td><input id="snip_enter" type="checkbox" ${s.autoEnter ? "checked" : ""}></td></tr>
            </table><p class="tool_hint">${_t("snippets.placeholderHint")}</p><h5 id="snip_error" class="ssh_warning"></h5>`,
            buttons: [{ label: _t("button.saveToDisk"), action: () => saveSnippet() }]
        });
        document.querySelectorAll(".host_editor input").forEach(el => el.addEventListener("keydown", e => e.stopPropagation()));
    }

    // Fills in {{placeholders}}, then types the command into the focused pane (and, with
    // broadcast on, into the other panes of the tab)
    async runSnippet(s) {
        if (!s) return;
        if ((s.source && !s.approved || s.unreviewed) && !await this._approve(s, s.command)) return;
        const names = [...new Set([...s.command.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map(m => m[1]))];
        let values = {};
        if (names.length) {
            values = await this._askValues(s, names);
            if (!values) return;
        }
        let text = s.command.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, n) => values[n]);
        await deliver(window.currentTerm, text.replace(/\n+$/, ""), { typed: true, enter: s.autoEnter, broadcast: !s.source });
    }

    // First run of something from an extension: shows what it would send
    _approve(item, text) {
        return new Promise(resolve => {
            let ok = false;
            window.keyboard.detach();
            const modal = new Modal({
                type: "custom",
                title: _t("ext.firstRunTitle"),
                html: `<h5>${item.source ? _t("ext.firstRun", { name: esc(item.source.name) }) : _t("sync.firstRun")}</h5><pre class="paste_preview"></pre>`,
                buttons: [{ label: _t("ext.allow"), action: () => { ok = true; modal.close(); } }]
            }, async () => {
                window.keyboard.attach();
                if (ok) {
                    if (item.source) await window.exdex.extensions.approve(item.id);
                    else await window.exdex.snippets.reviewed(item.id);
                    item.approved = true;
                    item.unreviewed = false;
                }
                resolve(ok);
            });
            document.querySelector(`#modal_${modal.id} .paste_preview`).textContent = text;
        });
    }

    _askValues(s, names) {
        return new Promise(resolve => {
            let answered = false;
            const runWithValues = () => {
                const values = {};
                for (const n of names) {
                    const v = document.getElementById(`snip_val_${n}`).value;
                    // A line break or control character in a value would send more than this command
                    if (/[\x00-\x1f\x7f]/.test(v)) {
                        document.getElementById("snip_val_error").textContent = _t("snippets.badValue", { name: n });
                        return;
                    }
                    values[n] = v;
                }
                answered = true;
                modal.close();
                resolve(values);
            };
            const modal = new Modal({
                type: "custom",
                title: esc(s.name),
                html: `<table class="host_editor">${names.map(n => `<tr><td>${esc(n)}</td><td><input id="snip_val_${esc(n)}"></td></tr>`).join("")}</table>
                    <h5 id="snip_val_error" class="ssh_warning"></h5>`,
                buttons: [{ label: _t("snippets.run"), action: () => runWithValues() }]
            }, () => { if (!answered) resolve(null); });
            document.querySelectorAll(".host_editor input").forEach(el => el.addEventListener("keydown", e => {
                e.stopPropagation();
                if (e.key === "Enter") runWithValues();
            }));
            const first = document.querySelector(".host_editor input");
            if (first) first.focus();
        });
    }
}

module.exports = { ToolsUi };
