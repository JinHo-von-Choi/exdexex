// Layout modes of the window and the search bar of the terminal area.
// Loaded as a page script after _renderer.js, whose globals (fs, settingsFile, ...) it uses.

// Layout modes: "fullhud" (default, with the on-screen keyboard), "workbench" (no keyboard,
// wider file panel and terminal) and "zen" (terminal only). The rules come after the theme's
// CSS, so themes that move panels do not break them.
const LAYOUT_MODES = ["fullhud", "workbench", "zen"];
window.applyLayoutMode = mode => {
    if (!LAYOUT_MODES.includes(mode)) mode = "fullhud";
    LAYOUT_MODES.forEach(m => document.body.classList.toggle(`layout-${m}`, m === mode));
    document.body.classList.remove("kb-peek");
    window.settings.layoutMode = mode;
    let style = document.getElementById("layout_mode_style");
    if (!style) {
        style = document.createElement("link");
        style.id = "layout_mode_style";
        style.rel = "stylesheet";
        style.href = "assets/css/layout_modes.css";
        document.head.append(style);
    } else {
        document.head.append(style);   // keep it after any theme style added later
    }
    setTimeout(() => Object.values(window.term).forEach(t => t && t.fit()), 600);
};
window.cycleLayoutMode = () => {
    const next = LAYOUT_MODES[(LAYOUT_MODES.indexOf(window.settings.layoutMode) + 1) % LAYOUT_MODES.length];
    window.applyLayoutMode(next);
    // Remember the choice
    try {
        const saved = JSON.parse(fs.readFileSync(settingsFile, "utf-8"));
        saved.layoutMode = next;
        fs.writeFileSync(settingsFile, JSON.stringify(saved, "", 4));
    } catch (e) {
        console.warn("Could not save the layout mode", e);
    }
};

// Search bar over the current terminal: Enter finds the next match, Shift+Enter the
// previous one, Escape closes it
window.openTerminalSearch = () => {
    let bar = document.getElementById("term_search");
    if (!bar) {
        bar = document.createElement("div");
        bar.id = "term_search";
        bar.innerHTML = `<input type="text" spellcheck="false"><span></span>`;
        document.getElementById("main_shell").append(bar);
        const input = bar.querySelector("input");
        const status = bar.querySelector("span");
        const term = () => window.term[window.currentTerm];
        const options = { decorations: { matchOverviewRuler: "#888", activeMatchColorOverviewRuler: "#fff", matchBackground: "#555", activeMatchBackground: "#aaa" } };
        input.placeholder = _t("terminal.searchPlaceholder");
        input.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Escape") {
                window.closeTerminalSearch();
            } else if (e.key === "Enter" && input.value) {
                const found = e.shiftKey ? term().search.findPrevious(input.value, options) : term().search.findNext(input.value, options);
                status.textContent = found ? "" : _t("terminal.searchNoMatch");
            }
        });
    }
    window.keyboard.detach();
    bar.classList.add("open");
    const input = bar.querySelector("input");
    input.focus();
    input.select();
};

window.closeTerminalSearch = () => {
    const bar = document.getElementById("term_search");
    if (!bar || !bar.classList.contains("open")) return;
    bar.classList.remove("open");
    bar.querySelector("span").textContent = "";
    Object.values(window.term).forEach(t => t && t.search && t.search.clearDecorations());
    window.keyboard.attach();
    window.term[window.currentTerm].term.focus();
};

// Commands of the terminal (shell integration): the HUD list follows the focused pane
window.onCommandsChanged = paneId => {
    if (paneId !== window.currentTerm || !window.mods) return;
    if (window.mods.commandlist) window.mods.commandlist.update();
    if (window.widgets) window.widgets.commandsChanged();
};

// Menu of a command, opened from the bar next to its prompt
window.openCommandMenu = (terminal, block, event) => {
    document.querySelectorAll(".command_menu").forEach(el => el.remove());
    const menu = document.createElement("div");
    menu.className = "command_menu";
    const close = () => {
        menu.remove();
        window.removeEventListener("mousedown", outside, true);
        terminal.term.focus();
    };
    const outside = e => { if (!menu.contains(e.target)) close(); };
    const item = (label, action) => {
        const button = document.createElement("button");
        button.textContent = label;
        button.addEventListener("click", () => { close(); action(); });
        menu.append(button);
    };
    item(_t("blocks.copyOutput"), () => host.clipboardWrite(terminal.blocks.outputOf(block)));
    item(_t("blocks.copyCommand"), () => host.clipboardWrite(block.command));
    item(_t("blocks.saveSnippet"), () => window.toolsUi.editSnippet({ name: "", command: block.command.split("\n")[0], tags: [], autoEnter: false }, () => {}));
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;
    document.body.append(menu);
    menu.querySelector("button").focus();
    menu.addEventListener("keydown", e => {
        e.stopPropagation();
        if (e.key === "Escape") close();
    });
    window.addEventListener("mousedown", outside, true);
};
