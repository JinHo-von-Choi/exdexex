// Runbooks (Ctrl+Shift+Q): commands run one step at a time in the pane that had the focus
// when the runbook was started, whatever is focused or broadcast later.
const { deliver } = require("./paste.js");

const esc = v => window._escapeHtml(String(v === undefined || v === null ? "" : v));
const cleanError = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
const fill = (command, values) => command.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, n) => n in values ? values[n] : m);

// Steps as text: "# description" starts a step, the lines after it are its command
function stepsToText(steps) {
    return steps.map(s => `# ${s.description}\n${s.command}`).join("\n\n");
}
function textToSteps(text) {
    const steps = [];
    for (const line of text.split("\n")) {
        if (line.startsWith("# ")) steps.push({ description: line.slice(2).trim(), command: "" });
        else if (steps.length) steps[steps.length - 1].command += `${line}\n`;
    }
    return steps.map(s => ({ description: s.description, command: s.command.trim() }));
}

class RunbooksUi {
    constructor() {
        this.panel = null;
    }

    async open() {
        this.close();
        const list = await window.exdex.runbooks.list();
        const panel = document.createElement("div");
        panel.id = "snippet_panel";
        panel.className = "runbooks";
        panel.innerHTML = `<div class="host_panel_head"><input type="text" spellcheck="false" placeholder="${esc(_t("runbooks.search"))}">
            <button data-act="add">${_t("runbooks.add")}</button><button data-act="close">×</button></div><ul class="host_list"></ul>
            <p class="host_panel_hint">${_t("runbooks.hint")}</p>`;
        document.body.append(panel);
        this.panel = panel;
        window.keyboard.detach();
        const input = panel.querySelector("input");
        const ul = panel.querySelector("ul");
        const render = () => {
            const q = input.value.toLowerCase();
            const shown = list.filter(r => `${r.name} ${r.description} ${r.tags.join(" ")}`.toLowerCase().includes(q));
            ul.innerHTML = shown.length ? "" : `<li class="host_empty">${_t("runbooks.none")}</li>`;
            shown.forEach((r, i) => {
                const li = document.createElement("li");
                li.dataset.id = r.id;
                li.classList.toggle("selected", i === 0);
                li.innerHTML = `<span class="host_label">${esc(r.name)}</span><span class="host_addr">${esc(r.description)}</span>
                    <span class="host_tags">${r.tags.map(t => `<i>${esc(t)}</i>`).join("")}</span>
                    ${r.source ? `<i>${esc(r.source.name)}</i>` : `<button data-act="edit">${_t("ssh.edit")}</button><button data-act="delete">${_t("ssh.delete")}</button>`}`;
                li.addEventListener("click", async e => {
                    const act = e.target.dataset && e.target.dataset.act;
                    if (act === "edit") return this.edit(r);
                    if (act === "delete") { await window.exdex.runbooks.remove(r.id); return this.open(); }
                    this.close();
                    this.start(r);
                });
                ul.append(li);
            });
        };
        input.addEventListener("input", render);
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Escape") this.close();
            const first = ul.querySelector("li.selected");
            if (e.key === "Enter" && first) first.click();
        });
        panel.querySelector("[data-act=add]").addEventListener("click", () => this.edit(null));
        panel.querySelector("[data-act=close]").addEventListener("click", () => this.close());
        render();
        input.focus();
    }

    close() {
        if (!this.panel) return;
        this.panel.remove();
        this.panel = null;
        window.keyboard.attach();
        if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
    }

    edit(runbook) {
        const r = runbook || { name: "", description: "", tags: [], inputs: [], steps: [{ description: "", command: "" }] };
        const save = async () => {
            const v = id => document.getElementById(`run_${id}`).value;
            const names = v("inputs").split(",").map(s => s.trim()).filter(Boolean);
            try {
                await window.exdex.runbooks.save({
                    id: r.id, name: v("name"), description: v("description").trim() || undefined,
                    tags: v("tags").split(",").map(s => s.trim()).filter(Boolean),
                    inputs: names.map(name => r.inputs.find(i => i.name === name) || { name }),
                    steps: textToSteps(v("steps"))
                });
            } catch (e) {
                document.getElementById("run_error").textContent = cleanError(e);
                return;
            }
            modal.close();
            if (this.panel) this.open();
        };
        const modal = new Modal({
            type: "custom",
            title: _t(runbook ? "runbooks.editTitle" : "runbooks.addTitle"),
            html: `<table class="host_editor">
                <tr><td>${_t("snippets.name")}</td><td><input type="text" id="run_name" value="${esc(r.name)}"></td></tr>
                <tr><td>${_t("runbooks.description")}</td><td><input type="text" id="run_description" value="${esc(r.description)}"></td></tr>
                <tr><td>${_t("runbooks.tags")}</td><td><input type="text" id="run_tags" value="${esc(r.tags.join(", "))}"></td></tr>
                <tr><td>${_t("runbooks.inputs")}</td><td><input type="text" id="run_inputs" value="${esc(r.inputs.map(i => i.name).join(", "))}" placeholder="service, version"></td></tr>
                <tr><td>${_t("runbooks.steps")}</td><td><textarea id="run_steps" rows="12" spellcheck="false">${esc(stepsToText(r.steps))}</textarea></td></tr>
            </table><p class="tool_hint">${_t("runbooks.stepsHint")}</p><h5 id="run_error" class="ssh_warning"></h5>`,
            buttons: [{ label: _t("button.saveToDisk"), action: save }]
        });
        document.querySelectorAll(".host_editor input, .host_editor textarea").forEach(el => el.addEventListener("keydown", e => e.stopPropagation()));
    }

    async start(r) {
        // The session is fixed now
        const pane = window.currentTerm;
        const node = window.workspace.focusedNode();
        const term = window.term[pane];
        if (!node || !term) return;
        const target = { pane, session: node.session, generation: term.generation, label: node.kind === "ssh" ? node.label : _t("hud.local") };
        if (r.source && !r.approved && !await window.toolsUi._approve(r, stepsToText(r.steps))) return;
        if (r.tags.length) {
            const host = node.kind === "ssh" ? (await window.exdex.hosts.list()).find(h => h.id === node.hostId) : null;
            if (!host || !host.tags.some(t => r.tags.includes(t))) {
                if (!await this._confirm(_t("runbooks.wrongTags", { tags: r.tags.join(", "), target: target.label }))) return;
            }
        }
        let values = {};
        if (r.inputs.length) {
            values = await window.toolsUi._askValues(r, r.inputs.map(i => i.name));
            if (!values) return;
        }
        this._run(r, r.steps.map(s => ({ description: s.description, command: fill(s.command, values) })), target);
    }

    _confirm(text) {
        return new Promise(resolve => {
            let ok = false;
            const modal = new Modal({
                type: "custom",
                title: _t("runbooks.title"),
                html: `<h5 class="ssh_warning">${esc(text)}</h5>`,
                buttons: [{ label: _t("runbooks.continue"), action: () => { ok = true; modal.close(); } }]
            }, () => resolve(ok));
        });
    }

    // The panel with the steps; it stays while other panes are used
    _run(r, steps, target) {
        document.querySelectorAll(".runbook_run").forEach(x => x.remove());
        const box = document.createElement("div");
        box.className = "runbook_run";
        const title = document.createElement("h1");
        title.textContent = r.name;
        const where = document.createElement("p");
        where.textContent = _t("runbooks.target", { target: target.label });
        const list = document.createElement("ol");
        const rows = steps.map(s => {
            const li = document.createElement("li");
            const b = document.createElement("b");
            b.textContent = s.description;
            const pre = document.createElement("pre");
            pre.textContent = s.command;
            const state = document.createElement("span");
            li.append(b, pre, state);
            list.append(li);
            return { li, state };
        });
        const buttons = document.createElement("div");
        const button = (label, action) => {
            const b = document.createElement("button");
            b.textContent = label;
            b.addEventListener("click", action);
            buttons.append(b);
            return b;
        };
        let at = 0;
        const show = () => {
            rows.forEach((row, i) => row.li.classList.toggle("current", i === at));
            const done = at >= steps.length;
            run.disabled = skip.disabled = done;
            if (done) where.textContent = _t("runbooks.done", { target: target.label });
            else rows[at].li.scrollIntoView({ block: "nearest" });
        };
        const run = button(_t("runbooks.runStep"), async () => {
            const term = window.term[target.pane];
            if (!term || term.sessionId !== target.session || term.generation !== target.generation || (term.connection && term.connection !== "connected")) {
                where.textContent = _t("runbooks.targetGone", { target: target.label });
                run.disabled = skip.disabled = true;
                return;
            }
            const row = rows[at];
            const step = steps[at];
            run.disabled = true;
            const sent = await deliver(target.pane, step.command, { typed: true, enter: true, broadcast: false });
            if (!sent) { run.disabled = false; return; }
            row.state.textContent = _t("runbooks.sent");
            at++;
            show();
            if (at < steps.length) run.disabled = false;
            // With shell integration, the exit code follows
            const last = step.command.split("\n").pop().trim();
            const until = Date.now() + 10 * 60 * 1000;
            const before = term.blocks.blocks.length ? term.blocks.blocks[term.blocks.blocks.length - 1] : null;
            const timer = setInterval(() => {
                const block = term.blocks.blocks.slice().reverse().find(b => b.command === last && (b !== before || b.duration === null || b.started > until - 600000));
                if (block && block.duration !== null) {
                    row.state.textContent = block.exit ? _t("blocks.exit", { code: block.exit }) : "✓";
                    row.state.classList.toggle("failed", Boolean(block.exit));
                    clearInterval(timer);
                } else if (Date.now() > until || !box.isConnected) {
                    clearInterval(timer);
                }
            }, 300);
        });
        const skip = button(_t("runbooks.skip"), () => {
            rows[at].state.textContent = _t("runbooks.skipped");
            at++;
            show();
        });
        button(_t("modal.close"), () => {
            box.remove();
            if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
        });
        box.append(title, where, list, buttons);
        document.body.append(box);
        show();
        run.focus();
    }
}

module.exports = { RunbooksUi, stepsToText, textToSteps };
