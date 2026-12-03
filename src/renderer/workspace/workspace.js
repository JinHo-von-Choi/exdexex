// Tabs and split panes of the terminal area. Each pane shows one terminal session.
//
// Layout of a tab: { id, name, color, focus, zoom, root }, where a node is either
//   { pane, session, cwd, kind, hostId, label } one terminal (kind "local" or "ssh")
//   { split: "row" | "column", ratio, a, b }   "row" puts a left of b, "column" a above b
//
// window.term maps pane ids to Terminal objects and window.currentTerm is the focused pane,
// so the other widgets (file browser, keyboard, fuzzy finder) work with the focused pane.
// The layout is saved in the main process after every change: a UI reload gets back the
// same panes with their running shells, and the next start opens the same tabs.

const TAB_COLORS = [null, "#ff5c5c", "#ffb84d", "#5cd65c", "#4dc3ff", "#c77dff"];

// Replies a terminal sends by itself (device attributes, cursor position, OSC and DCS
// replies, focus and mouse reports). They are never copied to other panes.
const TERMINAL_REPLY = /^\x1b(\[[?>]?[\d;]*[cRnIO]|\][^\x07\x1b]*(\x07|\x1b\\)|P[\s\S]*\x1b\\|\[<?[\d;]*[Mm]|\[M[\s\S]{3})$/;

class Workspace {
    constructor({ tabsEl, viewEl, onFocus }) {
        this.tabsEl = tabsEl;
        this.viewEl = viewEl;
        this.onFocus = onFocus || (() => {});
        this.tabs = [];
        this.active = 0;
        this.broadcast = false;
        this.paneEls = new Map();      // pane id -> element
        this.tabEls = new Map();       // tab id -> view element
        this._seq = 0;
        window.term = {};
        window.currentTerm = null;
    }

    _newId(prefix) {
        return `${prefix}${Date.now().toString(36)}${(this._seq++).toString(36)}`;
    }

    _activeTab() {
        return this.tabs[this.active];
    }

    // Pane nodes of a tab, in reading order
    _panesOf(node, out = []) {
        if (!node) return out;
        if (node.pane) out.push(node);
        else { this._panesOf(node.a, out); this._panesOf(node.b, out); }
        return out;
    }

    _tabOfPane(paneId) {
        return this.tabs.find(t => this._panesOf(t.root).some(n => n.pane === paneId));
    }

    // Parent split of the node with `paneId`, or null when it is the root
    _parentOf(node, paneId, parent = null) {
        if (node.pane) return node.pane === paneId ? { parent } : null;
        return this._parentOf(node.a, paneId, node) || this._parentOf(node.b, paneId, node);
    }

    // Working directory of the focused pane, for new shells
    _focusedCwd() {
        const t = window.term[window.currentTerm];
        return t && t.cwd && !t.cwd.startsWith("FALLBACK |-- ") ? t.cwd : "";
    }

    async _newPaneNode(cwd) {
        const session = await window.exdex.sessions.create(cwd || this._focusedCwd());
        if (typeof session !== "string") return null;
        return { pane: this._newId("p"), session, cwd: cwd || "", kind: "local", hostId: null, label: "" };
    }

    // Accepts a saved layout from an older or edited file only when it has the expected shape
    _cleanNode(node) {
        if (!node || typeof node !== "object") return null;
        if (typeof node.pane === "string") {
            const ssh = node.kind === "ssh" && typeof node.hostId === "string";
            return {
                pane: node.pane,
                session: typeof node.session === "string" ? node.session : null,
                cwd: typeof node.cwd === "string" ? node.cwd : "",
                kind: ssh ? "ssh" : "local",
                hostId: ssh ? node.hostId : null,
                label: ssh && typeof node.label === "string" ? node.label.slice(0, 80) : ""
            };
        }
        if ((node.split === "row" || node.split === "column")) {
            const a = this._cleanNode(node.a), b = this._cleanNode(node.b);
            if (a && b) return { split: node.split, ratio: Math.min(0.9, Math.max(0.1, Number(node.ratio) || 0.5)), a, b };
            return a || b;
        }
        return null;
    }

    // An SSH pane of the last run: connected at once, or on Enter (setting reconnectOnStart)
    _restoreSsh(hostId) {
        return window.exdex.sessions.createSsh(hostId, window.settings.reconnectOnStart === false);
    }

    async restore() {
        const layout = await window.exdex.workspace.get();
        const running = new Set((await window.exdex.sessions.list()).map(s => s.id));
        if (layout && Array.isArray(layout.tabs)) {
            for (const t of layout.tabs.slice(0, 50)) {
                const root = this._cleanNode(t && t.root);
                if (!root) continue;
                this.tabs.push({
                    id: typeof t.id === "string" ? t.id : this._newId("t"),
                    name: typeof t.name === "string" ? t.name.slice(0, 40) : "",
                    color: TAB_COLORS.includes(t.color) ? t.color : null,
                    focus: typeof t.focus === "string" ? t.focus : null,
                    zoom: null,
                    root
                });
            }
            this.active = Math.min(Math.max(0, Number(layout.active) || 0), Math.max(0, this.tabs.length - 1));
        }

        // Panes whose shell is gone (a new start) get a new shell in their last directory
        const used = new Set();
        for (const tab of this.tabs) {
            for (const node of this._panesOf(tab.root)) {
                if (node.session && running.has(node.session) && !used.has(node.session)) {
                    used.add(node.session);
                    continue;
                }
                node.session = node.kind === "ssh"
                    ? await this._restoreSsh(node.hostId)
                    : await window.exdex.sessions.create(node.cwd);
            }
        }
        // Drop panes that could not get a shell
        for (const tab of this.tabs) {
            for (const node of this._panesOf(tab.root)) {
                if (typeof node.session !== "string") this._removeNode(tab, node.pane);
            }
        }
        this.tabs = this.tabs.filter(t => t.root);
        // Shells no pane refers to (e.g. a pane closed while the window reloaded)
        for (const id of running) if (!used.has(id)) window.exdex.sessions.close(id);

        if (!this.tabs.length) {
            const node = await this._newPaneNode(window.settings.cwd);
            if (!node) throw new Error("Could not start a shell");
            this.tabs.push({ id: this._newId("t"), name: "", color: null, focus: node.pane, zoom: null, root: node });
            this.active = 0;
        }
        this.render();
        this.focusTab(this.active);
        this.save();
    }

    save() {
        const strip = node => node.pane
            ? { pane: node.pane, session: node.session, kind: node.kind, hostId: node.hostId, label: node.label,
                cwd: (node.kind !== "ssh" && window.term[node.pane] && window.term[node.pane].cwd && !window.term[node.pane].cwd.startsWith("FALLBACK")) ? window.term[node.pane].cwd : node.cwd }
            : { split: node.split, ratio: node.ratio, a: strip(node.a), b: strip(node.b) };
        window.exdex.workspace.save({
            active: this.active,
            tabs: this.tabs.map(t => ({ id: t.id, name: t.name, color: t.color, focus: t.focus, root: strip(t.root) }))
        });
    }

    // ---- Rendering ----

    render() {
        this._renderTabBar();
        const liveTabs = new Set(this.tabs.map(t => t.id));
        for (const [id, el] of this.tabEls) {
            if (!liveTabs.has(id)) { el.remove(); this.tabEls.delete(id); }
        }
        this.tabs.forEach(tab => this._renderTab(tab));
        this._updateClasses();
    }

    _renderTabBar() {
        this.tabsEl.innerHTML = "";
        this.tabsEl.setAttribute("role", "tablist");
        this.tabs.forEach((tab, i) => {
            const li = document.createElement("li");
            li.className = i === this.active ? "active" : "";
            li.setAttribute("role", "tab");
            li.setAttribute("aria-selected", String(i === this.active));
            li.draggable = true;
            li.dataset.index = i;
            li.innerHTML = `<p><span class="tab_color"></span><span class="tab_title"></span><span class="tab_close">×</span></p>`;
            const dot = li.querySelector(".tab_color");
            if (tab.color) dot.style.background = tab.color;
            dot.title = _t("terminal.tabColor");
            dot.addEventListener("click", e => { e.stopPropagation(); this.cycleColor(i); });
            li.querySelector(".tab_close").addEventListener("click", e => { e.stopPropagation(); this.closeTab(i); });
            li.querySelector(".tab_title").addEventListener("dblclick", e => { e.stopPropagation(); this.renameTab(i); });
            li.addEventListener("click", () => this.focusTab(i));
            li.addEventListener("dragstart", e => { e.dataTransfer.setData("text/exdexex-tab", String(i)); });
            li.addEventListener("dragover", e => e.preventDefault());
            li.addEventListener("drop", e => {
                e.preventDefault();
                const from = Number(e.dataTransfer.getData("text/exdexex-tab"));
                if (Number.isInteger(from)) this.moveTab(from, i);
            });
            this.tabsEl.append(li);
            this._updateTabTitle(tab);
        });
        const add = document.createElement("li");
        add.className = "tab_new";
        add.title = _t("terminal.newTab");
        add.setAttribute("role", "button");
        add.setAttribute("aria-label", _t("terminal.newTab"));
        add.innerHTML = `<p>+</p>`;
        add.addEventListener("click", () => this.newTab());
        this.tabsEl.append(add);
    }

    _updateTabTitle(tab) {
        const i = this.tabs.indexOf(tab);
        const li = this.tabsEl.children[i];
        if (!li) return;
        const term = window.term[tab.focus];
        const proc = term && term.processName ? term.processName : "";
        const base = tab.name || `#${i + 1}`;
        li.querySelector(".tab_title").textContent = proc && !tab.name ? `${base} - ${proc}` : base;
    }

    _renderTab(tab) {
        let view = this.tabEls.get(tab.id);
        if (!view) {
            view = document.createElement("div");
            view.className = "tab_view";
            this.viewEl.append(view);
            this.tabEls.set(tab.id, view);
        }
        const tree = this._renderNode(tab, tab.root);
        if (view.firstChild !== tree || view.childNodes.length !== 1) {
            view.replaceChildren(tree);
        }
        // Terminals open once their element is in the page and has a size
        for (const node of this._panesOf(tab.root)) {
            if (!window.term[node.pane]) this._openTerminal(tab, node);
        }
    }

    _renderNode(tab, node) {
        if (node.pane) {
            let el = this.paneEls.get(node.pane);
            if (!el) {
                el = document.createElement("div");
                el.className = "pane";
                el.innerHTML = `<pre id="pane-${node.pane}"></pre>`;
                el.addEventListener("mousedown", () => this.focusPane(node.pane), true);
                this.paneEls.set(node.pane, el);
                // Fit the terminal whenever the pane changes size
                let timer = null;
                new ResizeObserver(() => {
                    clearTimeout(timer);
                    timer = setTimeout(() => {
                        const t = window.term[node.pane];
                        if (t && el.offsetWidth > 0) t.fit();
                    }, 50);
                }).observe(el);
            }
            el.style.flex = "";
            return el;
        }
        const box = document.createElement("div");
        box.className = `split ${node.split}`;
        const a = this._renderNode(tab, node.a);
        const b = this._renderNode(tab, node.b);
        a.style.flex = `${node.ratio} 1 0`;
        b.style.flex = `${1 - node.ratio} 1 0`;
        const handle = document.createElement("div");
        handle.className = "split_handle";
        handle.addEventListener("mousedown", e => this._dragSplit(e, box, node, a, b));
        box.append(a, handle, b);
        return box;
    }

    _dragSplit(e, box, node, a, b) {
        e.preventDefault();
        const rect = box.getBoundingClientRect();
        const move = ev => {
            const pos = node.split === "row" ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
            node.ratio = Math.min(0.9, Math.max(0.1, pos));
            a.style.flex = `${node.ratio} 1 0`;
            b.style.flex = `${1 - node.ratio} 1 0`;
        };
        const up = () => {
            window.removeEventListener("mousemove", move);
            window.removeEventListener("mouseup", up);
            this.save();
        };
        window.addEventListener("mousemove", move);
        window.addEventListener("mouseup", up);
    }

    _openTerminal(tab, node) {
        const term = new Terminal({
            role: "client",
            parentId: `pane-${node.pane}`,
            sessionId: node.session,
            paneId: node.pane,
            onUserInput: data => this._broadcastInput(node.pane, data)
        });
        window.term[node.pane] = term;
        Terminal.shareImageMemory();
        term.onprocesschange = name => {
            term.processName = name;
            const t = this._tabOfPane(node.pane);
            if (t && t.focus === node.pane) this._updateTabTitle(t);
        };
        term.onclose = () => this.closePane(node.pane, true);
        let generation = null;
        term.onconnection = ({ state, generation: current }) => {
            const el = this.paneEls.get(node.pane);
            if (el) el.classList.toggle("disconnected", state === "lost" || state === "waiting");
            // Broadcast was approved for the connections of that moment
            if (this.broadcast && this._broadcastKey() !== this._broadcastApproved) this._stopBroadcast();
            const again = state === "connected" && generation !== null && generation !== current;
            if (state === "connected") generation = current;
            // Files and server panels of the new connection
            if (again && window.currentTerm === node.pane) {
                if (window.hud) window.hud.reconnected();
                if (window.fsDisp) window.fsDisp.followTab();
            }
        };
    }

    _updateClasses() {
        const tab = this._activeTab();
        for (const [id, view] of this.tabEls) {
            const t = this.tabs.find(x => x.id === id);
            view.classList.toggle("active", t === tab);
            view.classList.toggle("zoomed", Boolean(t && t.zoom));
            view.classList.toggle("multi", Boolean(t && !t.root.pane));
        }
        for (const [paneId, el] of this.paneEls) {
            const t = this._tabOfPane(paneId);
            el.classList.toggle("focused", Boolean(t && t.focus === paneId));
            el.classList.toggle("zoom_target", Boolean(t && t.zoom === paneId));
            el.classList.toggle("broadcast", this.broadcast && t === tab);
        }
        document.body.classList.toggle("broadcast_on", this.broadcast);
        const banner = document.getElementById("broadcast_banner");
        if (banner) banner.textContent = this.broadcast ? _t("terminal.broadcastOn", { count: this._panesOf(tab.root).length }) : "";
    }

    // ---- Focus ----

    focusTab(index) {
        if (!this.tabs[index]) return;
        if (window.audioManager && index !== this.active) window.audioManager.folder.play();
        this.active = index;
        const tab = this.tabs[index];
        Array.from(this.tabsEl.children).forEach((li, i) => {
            li.classList.toggle("active", i === index);
            if (li.getAttribute("role") === "tab") li.setAttribute("aria-selected", String(i === index));
        });
        this._updateClasses();
        const panes = this._panesOf(tab.root);
        this.focusPane(panes.some(n => n.pane === tab.focus) ? tab.focus : panes[0].pane);
        // Panes of a tab that was hidden may have a stale size
        panes.forEach(n => window.term[n.pane] && window.term[n.pane].fit());
        this.save();
    }

    focusPane(paneId) {
        const tab = this._tabOfPane(paneId);
        if (!tab) return;
        tab.focus = paneId;
        window.currentTerm = paneId;
        const term = window.term[paneId];
        this._updateClasses();
        this._updateTabTitle(tab);
        if (term) {
            // Not while a window asks something: what is typed there is not for the shell
            if (!document.activeElement || !document.activeElement.closest(".modal_popup")) term.term.focus();
            term.resendCWD();
        }
        if (window.fsDisp) window.fsDisp.followTab();
        if (window.onCommandsChanged) window.onCommandsChanged(paneId);
        const node = this._panesOf(tab.root).find(n => n.pane === paneId);
        if (window.hud && node) window.hud.setFocus({ id: node.session, kind: node.kind, meta: { label: node.label, hostId: node.hostId } });
        this.onFocus(paneId);
    }

    // Layout node of the focused pane ({ pane, session, kind, hostId, label, ... })
    focusedNode() {
        const tab = this._activeTab();
        return tab ? this._panesOf(tab.root).find(n => n.pane === tab.focus) || null : null;
    }

    // Session id of a pane connected to a saved host, or null
    sessionOfHost(hostId) {
        for (const tab of this.tabs) {
            const node = this._panesOf(tab.root).find(n => n.kind === "ssh" && n.hostId === hostId);
            if (node) return node.session;
        }
        return null;
    }

    nextTab(step = 1) {
        if (this.tabs.length) this.focusTab((this.active + step + this.tabs.length) % this.tabs.length);
    }

    nextPane() {
        const panes = this._panesOf(this._activeTab().root);
        const i = panes.findIndex(n => n.pane === window.currentTerm);
        this.focusPane(panes[(i + 1) % panes.length].pane);
    }

    // ---- Tabs ----

    async newTab(node = null, name = "") {
        node = node || await this._newPaneNode();
        if (!node) return;
        this.tabs.push({ id: this._newId("t"), name, color: null, focus: node.pane, zoom: null, root: node });
        this.render();
        this.focusTab(this.tabs.length - 1);
    }

    closeTab(index) {
        const tab = this.tabs[index];
        if (!tab) return;
        for (const node of this._panesOf(tab.root)) this.closePane(node.pane);
    }

    moveTab(from, to) {
        if (from === to || !this.tabs[from] || !this.tabs[to]) return;
        const activeTab = this._activeTab();
        const [tab] = this.tabs.splice(from, 1);
        this.tabs.splice(to, 0, tab);
        this.active = this.tabs.indexOf(activeTab);
        this.render();
        this.save();
    }

    renameTab(index) {
        const tab = this.tabs[index];
        const li = this.tabsEl.children[index];
        if (!tab || !li) return;
        const title = li.querySelector(".tab_title");
        const input = document.createElement("input");
        input.className = "tab_rename";
        input.value = tab.name;
        input.maxLength = 40;
        title.replaceWith(input);
        window.keyboard.detach();
        input.focus();
        const done = keep => {
            if (keep) tab.name = input.value.trim();
            window.keyboard.attach();
            this._renderTabBar();
            this.save();
            this.focusPane(tab.focus);
        };
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Enter") done(true);
            else if (e.key === "Escape") done(false);
        });
        input.addEventListener("blur", () => done(true), { once: true });
    }

    cycleColor(index) {
        const tab = this.tabs[index];
        if (!tab) return;
        tab.color = TAB_COLORS[(TAB_COLORS.indexOf(tab.color) + 1) % TAB_COLORS.length];
        this._renderTabBar();
        this.save();
    }

    // ---- Panes ----

    // Opens an SSH session to a saved host, in a new tab or next to the focused pane
    async openSsh(hostId, where = "tab") {
        const hosts = await window.exdex.hosts.list();
        const host = hosts.find(h => h.id === hostId);
        if (!host) return;
        const session = await window.exdex.sessions.createSsh(hostId);
        if (typeof session !== "string") return;
        const node = { pane: this._newId("p"), session, cwd: "", kind: "ssh", hostId, label: host.label };
        if (where === "split") return this.split("row", node);
        await this.newTab(node, host.label);
        if (host.color) this.tabs[this.tabs.length - 1].color = host.color;
        this._renderTabBar();
        this.save();
    }

    // direction "row": the new pane goes to the right; "column": below.
    // node: the pane to add (a new local shell when omitted)
    async split(direction, node = null) {
        const tab = this._activeTab();
        const paneId = tab.focus;
        node = node || await this._newPaneNode();
        if (!node) return;
        const found = this._parentOf(tab.root, paneId);
        if (!found) return;
        const replace = old => ({ split: direction, ratio: 0.5, a: old, b: node });
        if (!found.parent) tab.root = replace(tab.root);
        else if (found.parent.a.pane === paneId) found.parent.a = replace(found.parent.a);
        else found.parent.b = replace(found.parent.b);
        tab.zoom = null;
        this._renderTab(tab);
        this._updateClasses();
        this.focusPane(node.pane);
        this.save();
    }

    // Removes a pane node from its tab; the sibling takes the place of the split
    _removeNode(tab, paneId) {
        const found = this._parentOf(tab.root, paneId);
        if (!found) return;
        if (!found.parent) { tab.root = null; return; }
        const sibling = found.parent.a.pane === paneId ? found.parent.b : found.parent.a;
        const replaceIn = node => {
            if (node.pane) return node;
            if (node === found.parent) return sibling;
            node.a = replaceIn(node.a);
            node.b = replaceIn(node.b);
            return node;
        };
        tab.root = replaceIn(tab.root);
    }

    // Closes a pane. ended: its shell already exited (otherwise the shell is ended here)
    closePane(paneId, ended = false) {
        const tab = this._tabOfPane(paneId);
        if (!tab) return;
        const node = this._panesOf(tab.root).find(n => n.pane === paneId);
        const term = window.term[paneId];
        if (term) {
            if (term.port) term.port.close();
            window.exdex.sessions.forget(node.session);
            term.term.dispose();
            delete window.term[paneId];
            Terminal.shareImageMemory();
        }
        if (!ended) window.exdex.sessions.close(node.session);
        const el = this.paneEls.get(paneId);
        if (el) el.remove();
        this.paneEls.delete(paneId);

        this._removeNode(tab, paneId);
        if (tab.zoom === paneId) tab.zoom = null;
        if (!tab.root) {
            const index = this.tabs.indexOf(tab);
            this.tabs.splice(index, 1);
            if (!this.tabs.length) return;   // the main process quits with the last shell
            if (this.active >= index) this.active = Math.max(0, this.active - 1);
            this.render();
            this.focusTab(this.active);
            return;
        }
        if (tab.focus === paneId) tab.focus = this._panesOf(tab.root)[0].pane;
        this._renderTab(tab);
        this._updateClasses();
        if (tab === this._activeTab()) this.focusPane(tab.focus);
        this.save();
    }

    closeFocusedPane() {
        if (window.currentTerm) this.closePane(window.currentTerm);
    }

    toggleZoom() {
        const tab = this._activeTab();
        if (tab.root.pane) return;
        tab.zoom = tab.zoom ? null : tab.focus;
        this._updateClasses();
        this._panesOf(tab.root).forEach(n => window.term[n.pane] && window.term[n.pane].fit());
    }

    // ---- Broadcast input ----

    // Sessions that receive broadcast input, as one string (to notice when they change)
    _broadcastKey() {
        return this._panesOf(this._activeTab().root)
            .map(n => `${n.session}:${window.term[n.pane] ? `${window.term[n.pane].generation}${window.term[n.pane].connection || ""}` : ""}`)
            .sort().join(",");
    }

    // Turning broadcast on with a "production" host among the panes asks first. The answer
    // holds for those exact sessions: when a pane is added, closed or reconnects, broadcast
    // stops and has to be turned on (and confirmed) again.
    async toggleBroadcast() {
        if (this.broadcast) {
            this._stopBroadcast();
            return;
        }
        const panes = this._panesOf(this._activeTab().root);
        const hosts = await window.exdex.hosts.list();
        const production = panes
            .map(n => n.kind === "ssh" && hosts.find(h => h.id === n.hostId))
            .filter(h => h && h.tags.some(t => t.toLowerCase() === "production"));
        const start = () => {
            this.broadcast = true;
            this._broadcastApproved = this._broadcastKey();
            this._updateClasses();
        };
        if (!production.length) return start();
        const confirmBroadcast = () => { start(); modal.close(); };
        const modal = new Modal({
            type: "custom",
            title: _t("terminal.broadcastConfirmTitle"),
            html: `<h5 class="ssh_warning">${_t("terminal.broadcastConfirm", { hosts: production.map(h => window._escapeHtml(h.label)).join(", "), count: panes.length })}</h5>`,
            buttons: [{ label: _t("terminal.broadcastConfirmButton"), action: () => confirmBroadcast() }]
        });
    }

    // Panes that get text sent to `paneId` in one piece (pastes, snippets): the pane itself
    // or, with broadcast on, all panes of its tab. key: to notice when they change
    inputTargets(paneId, broadcast = true) {
        const tab = this._tabOfPane(paneId);
        if (!tab) return { panes: [], key: "" };
        if (broadcast && this.broadcast && this._broadcastKey() !== this._broadcastApproved) this._stopBroadcast();
        const all = this._panesOf(tab.root).filter(n => window.term[n.pane]);
        const panes = broadcast && this.broadcast && tab === this._activeTab() ? all : all.filter(n => n.pane === paneId);
        return { panes, key: panes.map(n => `${n.pane}:${n.session}`).join(",") };
    }

    _stopBroadcast() {
        this.broadcast = false;
        this._updateClasses();
    }

    // Keystrokes typed into a pane of the active tab also go to its other panes.
    // Replies the terminal sends by itself (to programs' queries) stay in their pane.
    _broadcastInput(fromPane, data) {
        if (!this.broadcast || TERMINAL_REPLY.test(data)) return;
        if (this._broadcastKey() !== this._broadcastApproved) {
            // The panes changed since broadcast was turned on
            this._stopBroadcast();
            return;
        }
        const tab = this._activeTab();
        const panes = this._panesOf(tab.root);
        if (!panes.some(n => n.pane === fromPane)) return;
        for (const n of panes) {
            if (n.pane !== fromPane && window.term[n.pane]) window.term[n.pane].sendInput(data);
        }
    }
}

module.exports = { Workspace, TERMINAL_REPLY };
