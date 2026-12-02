// Keyboard shortcuts: the actions of app shortcuts, their registration, and the help
// window (Ctrl+Shift+K).

// Opens a configuration file in the system editor
window.openConfigFile = name => {
    const file = { settings: settingsFile, shortcuts: shortcutsFile }[name];
    if (!file) return;
    host.openPath(file);
    host.window.minimize();
};

// Display available keyboard shortcuts and custom shortcuts helper
window.openShortcutsHelp = () => {
    if (document.getElementById("settingsEditor")) return;


    let appList = "";
    window.shortcuts.filter(e => e.type === "app").forEach(cut => {
        let action = (cut.action.startsWith("TAB_")) ? "TAB_X" : cut.action;

        appList += `<tr>
                        <td>${(cut.enabled) ? _t("shortcuts.yes") : _t("shortcuts.no")}</td>
                        <td><input disabled type="text" maxlength=25 value="${window._escapeHtml(String(cut.trigger))}"></td>
                        <td>${_t.has("shortcuts.action." + action) ? _t("shortcuts.action." + action) : window._escapeHtml(action)}</td>
                    </tr>`;
    });

    let customList = "";
    window.shortcuts.filter(e => e.type === "shell").forEach(cut => {
        customList += `<tr>
                            <td>${(cut.enabled) ? _t("shortcuts.yes") : _t("shortcuts.no")}</td>
                            <td><input disabled type="text" maxlength=25 value="${window._escapeHtml(String(cut.trigger))}"></td>
                            <td>
                                <input disabled type="text" placeholder="${_t("shortcuts.commandPlaceholder")}" value="${window._escapeHtml(String(cut.action))}">
                                <input disabled type="checkbox" name="shortcutsHelpNew_Enter" ${(cut.linebreak) ? 'checked' : ''}>
                                <label for="shortcutsHelpNew_Enter">${_t("shortcuts.enter")}</label>
                            </td>
                        </tr>`;
    });

    window.keyboard.detach();
    new Modal({
        type: "custom",
        title: `${_t("shortcuts.title")} <i>(v${window._escapeHtml(host.info.version)})</i>`,
        html: `<h5>${_t("shortcuts.intro")}</h5>
                <details open id="shortcutsHelpAccordeon1">
                    <summary>${_t("shortcuts.appSection")}</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>${_t("shortcuts.headerEnabled")}</th>
                            <th>${_t("shortcuts.headerTrigger")}</th>
                            <th>${_t("shortcuts.headerAction")}</th>
                        </tr>
                        ${appList}
                    </table>
                </details>
                <br>
                <details id="shortcutsHelpAccordeon2">
                    <summary>${_t("shortcuts.shellSection")}</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>${_t("shortcuts.headerEnabled")}</th>
                            <th>${_t("shortcuts.headerTrigger")}</th>
                            <th>${_t("shortcuts.headerCommand")}</th>
                        <tr>
                       ${customList}
                    </table>
                </details>
                <br>`,
        buttons: [
            { label: _t("shortcuts.openFile"), action: () => window.openConfigFile('shortcuts') },
            { label: _t("button.reloadUi"), action: () => window.location.reload(true) },
        ]
    }, () => {
        window.keyboard.attach();
        window.term[window.currentTerm].term.focus();
    });

    let wrap1 = document.getElementById('shortcutsHelpAccordeon1');
    let wrap2 = document.getElementById('shortcutsHelpAccordeon2');

    wrap1.addEventListener('toggle', e => {
        wrap2.open = !wrap1.open;
    });

    wrap2.addEventListener('toggle', e => {
        wrap1.open = !wrap2.open;
    });
};

window.useAppShortcut = action => {
    switch (action) {
        case "COPY":
            window.term[window.currentTerm].clipboard.copy();
            return true;
        case "PASTE":
            window.term[window.currentTerm].clipboard.paste();
            return true;
        case "NEXT_TAB":
            window.workspace.nextTab(1);
            return true;
        case "PREVIOUS_TAB":
            window.workspace.nextTab(-1);
            return true;
        case "NEW_TAB":
            window.workspace.newTab();
            return true;
        case "CLOSE_PANE":
            window.workspace.closeFocusedPane();
            return true;
        case "SPLIT_RIGHT":
            window.workspace.split("row");
            return true;
        case "SPLIT_DOWN":
            window.workspace.split("column");
            return true;
        case "NEXT_PANE":
            window.workspace.nextPane();
            return true;
        case "ZOOM_PANE":
            window.workspace.toggleZoom();
            return true;
        case "BROADCAST":
            window.workspace.toggleBroadcast();
            return true;
        case "LAYOUT_MODE":
            window.cycleLayoutMode();
            return true;
        case "QUICK_CONNECT":
            window.sshUi.open("palette");
            return true;
        case "HOSTS":
            if (window.sshUi.panel) window.sshUi.close();
            else window.sshUi.open("drawer");
            return true;
        case "TUNNELS":
            window.toolsUi.openTunnels();
            return true;
        case "SNIPPETS":
            window.toolsUi.openSnippets();
            return true;
        case "BLOCK_PREVIOUS":
            window.term[window.currentTerm].blocks.move(-1);
            return true;
        case "BLOCK_NEXT":
            window.term[window.currentTerm].blocks.move(1);
            return true;
        case "BLOCK_FAILED":
            window.term[window.currentTerm].blocks.moveToFailed();
            return true;
        case "KEYBOARD_PEEK":
            document.body.classList.toggle("kb-peek");
            return true;
        case "FOCUS_NEXT_AREA":
            window.focusArea(1);
            return true;
        case "FOCUS_PREVIOUS_AREA":
            window.focusArea(-1);
            return true;
        case "RUNBOOKS":
            window.runbooksUi.open();
            return true;
        case "EXTENSIONS":
            window.extensionsUi.open();
            return true;
        case "SETTINGS":
            window.openSettings();
            return true;
        case "SHORTCUTS":
            window.openShortcutsHelp();
            return true;
        case "FUZZY_SEARCH":
            window.activeFuzzyFinder = new FuzzyFinder();
            return true;
        case "TERM_SEARCH":
            window.openTerminalSearch();
            return true;
        case "FS_LIST_VIEW":
            window.fsDisp.toggleListview();
            return true;
        case "FS_DOTFILES":
            window.fsDisp.toggleHidedotfiles();
            return true;
        case "KB_PASSMODE":
            window.keyboard.togglePasswordMode();
            return true;
        case "DEV_DEBUG":
            host.window.toggleDevTools();
            return true;
        case "DEV_RELOAD":
            window.location.reload(true);
            return true;
        default:
            if (/^TAB_[1-9]$/.test(action)) {
                window.workspace.focusTab(Number(action.slice(4)) - 1);
                return true;
            }
            console.warn(`Unknown "${action}" app shortcut action`);
            return false;
    }
};

// Shortcuts are registered by the main process while the window has the focus (see #361);
// a press comes back as the index of its trigger in the registered list
let shortcutHandlers = [];
host.shortcuts.onPress(index => {
    if (shortcutHandlers[index]) shortcutHandlers[index]();
});

window.registerKeyboardShortcuts = () => {
    const list = [];
    window.shortcuts.forEach(cut => {
        if (!cut.enabled) return;

        if (cut.type === "app") {
            if (cut.action === "TAB_X") {
                for (let i = 1; i <= 9; i++) {
                    list.push([cut.trigger.replace("X", i), () => window.useAppShortcut(`TAB_${i}`)]);
                }
            } else {
                list.push([cut.trigger, () => window.useAppShortcut(cut.action)]);
            }
        } else if (cut.type === "shell") {
            list.push([cut.trigger, () => {
                let fn = (cut.linebreak) ? "writelr" : "write";
                window.term[window.currentTerm][fn](cut.action);
            }]);
        } else {
            console.warn(`${cut.trigger} has unknown type`);
        }
    });
    shortcutHandlers = list.map(entry => entry[1]);
    host.shortcuts.register(list.map(entry => String(entry[0])));
};
window.registerKeyboardShortcuts();

window.addEventListener("focus", () => {
    window.registerKeyboardShortcuts();
});

window.addEventListener("blur", () => {
    host.shortcuts.unregisterAll();
});
