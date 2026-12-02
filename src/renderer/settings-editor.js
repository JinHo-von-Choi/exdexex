// Settings editor (Ctrl+Shift+S): shows settings.json as a form and writes it back.

// Settings editor
window.openSettings = async () => {
    if (document.getElementById("settingsEditor")) return;

    // Values from the settings file and the system go into HTML, so they are escaped
    const esc = value => window._escapeHtml(String(value));

    // Build lists of available keyboards, themes, monitors
    let keyboards = "", themes = "", monitors = "", ifaces = "";
    fs.readdirSync(keyboardsDir).forEach(kb => {
        if (!kb.endsWith(".json")) return;
        kb = kb.replace(".json", "");
        if (kb === window.settings.keyboard) return;
        keyboards += `<option>${esc(kb)}</option>`;
    });
    fs.readdirSync(themesDir).forEach(th => {
        if (!th.endsWith(".json")) return;
        th = th.replace(".json", "");
        if (th === window.settings.theme) return;
        themes += `<option>${esc(th)}</option>`;
    });
    host.extensionNames("keyboards").filter(kb => kb !== window.settings.keyboard).forEach(kb => { keyboards += `<option>${esc(kb)}</option>`; });
    host.extensionNames("themes").filter(th => th !== window.settings.theme).forEach(th => { themes += `<option>${esc(th)}</option>`; });
    for (let i = 0; i < host.displays(); i++) {
        if (i !== window.settings.monitor) monitors += `<option>${i}</option>`;
    }
    const currentLanguage = window.settings.language || "auto";
    let languages = ["auto", ...i18n.LANGUAGES].map(code =>
        `<option value="${code}"${code === currentLanguage ? " selected" : ""}>${window._escapeHtml(_t("language." + code))}</option>`
    ).join("");
    let nets = await window.si.networkInterfaces();
    nets.forEach(net => {
        if (net.iface !== window.mods.netstat.iface) ifaces += `<option>${esc(net.iface)}</option>`;
    });

    // Unlink the tactile keyboard from the terminal emulator to allow filling in the settings fields
    window.keyboard.detach();

    new Modal({
        type: "custom",
        title: `${_t("settings.title")} <i>(v${window._escapeHtml(host.info.version)})</i>`,
        html: `<table id="settingsEditor">
                    <tr>
                        <th>${_t("settings.headerKey")}</th>
                        <th>${_t("settings.headerDescription")}</th>
                        <th>${_t("settings.headerValue")}</th>
                    </tr>
                    <tr>
                        <td>shell</td>
                        <td>${_t("settings.shell")}</td>
                        <td><input type="text" id="settingsEditor-shell" value="${window._escapeHtml(String(window.settings.shell))}"></td>
                    </tr>
                    <tr>
                        <td>shellArgs</td>
                        <td>${_t("settings.shellArgs")}</td>
                        <td><input type="text" id="settingsEditor-shellArgs" value="${window._escapeHtml(String(window.settings.shellArgs || ''))}"></td>
                    </tr>
                    <tr>
                        <td>cwd</td>
                        <td>${_t("settings.cwd")}</td>
                        <td><input type="text" id="settingsEditor-cwd" value="${window._escapeHtml(String(window.settings.cwd))}"></td>
                    </tr>
                    <tr>
                        <td>env</td>
                        <td>${_t("settings.env")}</td>
                        <td><input type="text" id="settingsEditor-env" value="${(window.settings.env && typeof window.settings.env === "object") ? window._escapeHtml(JSON.stringify(window.settings.env)) : ""}" placeholder='{"NAME": "value"}'></td>
                    </tr>
                    <tr>
                        <td>username</td>
                        <td>${_t("settings.username")}</td>
                        <td><input type="text" id="settingsEditor-username" value="${window._escapeHtml(String(window.settings.username))}"></td>
                    </tr>
                    <tr>
                        <td>keyboard</td>
                        <td>${_t("settings.keyboard")}</td>
                        <td><select id="settingsEditor-keyboard">
                            <option>${esc(window.settings.keyboard)}</option>
                            ${keyboards}
                        </select></td>
                    </tr>
                    <tr>
                        <td>theme</td>
                        <td>${_t("settings.theme")}</td>
                        <td><select id="settingsEditor-theme">
                            <option>${esc(window.settings.theme)}</option>
                            ${themes}
                        </select></td>
                    </tr>
                    <tr>
                        <td>language</td>
                        <td>${_t("settings.language")}</td>
                        <td><select id="settingsEditor-language">
                            ${languages}
                        </select></td>
                    </tr>
                    <tr>
                        <td>layoutMode</td>
                        <td>${_t("settings.layoutMode")}</td>
                        <td><select id="settingsEditor-layoutMode">
                            ${["fullhud", "workbench", "zen"].map(m => `<option value="${m}"${m === (window.settings.layoutMode || "fullhud") ? " selected" : ""}>${_t("settings.layoutMode." + m)}</option>`).join("")}
                        </select></td>
                    </tr>
                    <tr>
                        <td>termFontSize</td>
                        <td>${_t("settings.termFontSize")}</td>
                        <td><input type="number" id="settingsEditor-termFontSize" value="${esc(window.settings.termFontSize)}"></td>
                    </tr>
                    <tr>
                        <td>audio</td>
                        <td>${_t("settings.audio")}</td>
                        <td><select id="settingsEditor-audio">
                            <option>${window.settings.audio}</option>
                            <option>${!window.settings.audio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>audioVolume</td>
                        <td>${_t("settings.audioVolume")}</td>
                        <td><input type="number" id="settingsEditor-audioVolume" value="${esc(window.settings.audioVolume || '1.0')}"></td>
                    </tr>
                    <tr>
                        <td>disableFeedbackAudio</td>
                        <td>${_t("settings.disableFeedbackAudio")}</td>
                        <td><select id="settingsEditor-disableFeedbackAudio">
                            <option>${window.settings.disableFeedbackAudio}</option>
                            <option>${!window.settings.disableFeedbackAudio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>pingAddr</td>
                        <td>${_t("settings.pingAddr")}</td>
                        <td><input type="text" id="settingsEditor-pingAddr" value="${window._escapeHtml(String(window.settings.pingAddr || "1.1.1.1"))}"></td>
                    </tr>
                    <tr>
                        <td>clockHours</td>
                        <td>${_t("settings.clockHours")}</td>
                        <td><select id="settingsEditor-clockHours">
                            <option>${(window.settings.clockHours === 12) ? "12" : "24"}</option>
                            <option>${(window.settings.clockHours === 12) ? "24" : "12"}</option>
                        </select></td>
                    <tr>
                        <td>monitor</td>
                        <td>${_t("settings.monitor")}</td>
                        <td><select id="settingsEditor-monitor">
                            ${(typeof window.settings.monitor !== "undefined") ? "<option>" + esc(window.settings.monitor) + "</option>" : ""}
                            ${monitors}
                        </select></td>
                    </tr>
                    <tr>
                        <td>nointro</td>
                        <td>${_t("settings.nointro")}${(window.settings.nointroOverride) ? " " + _t("settings.cliOverride") : ""}</td>
                        <td><select id="settingsEditor-nointro">
                            <option>${window.settings.nointro}</option>
                            <option>${!window.settings.nointro}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>nocursor</td>
                        <td>${_t("settings.nocursor")}${(window.settings.nocursorOverride) ? " " + _t("settings.cliOverride") : ""}</td>
                        <td><select id="settingsEditor-nocursor">
                            <option>${window.settings.nocursor}</option>
                            <option>${!window.settings.nocursor}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>iface</td>
                        <td>${_t("settings.iface")}</td>
                        <td><select id="settingsEditor-iface">
                            <option>${esc(window.mods.netstat.iface)}</option>
                            ${ifaces}
                        </select></td>
                    </tr>
                    <tr>
                        <td>allowWindowed</td>
                        <td>${_t("settings.allowWindowed")}</td>
                        <td><select id="settingsEditor-allowWindowed">
                            <option>${window.settings.allowWindowed}</option>
                            <option>${!window.settings.allowWindowed}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>keepGeometry</td>
                        <td>${_t("settings.keepGeometry")}</td>
                        <td><select id="settingsEditor-keepGeometry">
                            <option>${(window.settings.keepGeometry === false) ? 'false' : 'true'}</option>
                            <option>${(window.settings.keepGeometry === false) ? 'true' : 'false'}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>excludeThreadsFromToplist</td>
                        <td>${_t("settings.excludeThreadsFromToplist")}</td>
                        <td><select id="settingsEditor-excludeThreadsFromToplist">
                            <option>${window.settings.excludeThreadsFromToplist}</option>
                            <option>${!window.settings.excludeThreadsFromToplist}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>shellIntegration</td>
                        <td>${_t("settings.shellIntegration")}</td>
                        <td><select id="settingsEditor-shellIntegration">
                            <option>${window.settings.shellIntegration !== false}</option>
                            <option>${window.settings.shellIntegration === false}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>reconnectOnStart</td>
                        <td>${_t("settings.reconnectOnStart")}</td>
                        <td><select id="settingsEditor-reconnectOnStart">
                            <option>${window.settings.reconnectOnStart !== false}</option>
                            <option>${window.settings.reconnectOnStart === false}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>developerExtensions</td>
                        <td>${_t("settings.developerExtensions")}</td>
                        <td><select id="settingsEditor-developerExtensions">
                            <option>${window.settings.developerExtensions === true}</option>
                            <option>${window.settings.developerExtensions !== true}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>screenReaderMode</td>
                        <td>${_t("settings.screenReaderMode")}</td>
                        <td><select id="settingsEditor-screenReaderMode">
                            <option>${window.settings.screenReaderMode === true}</option>
                            <option>${window.settings.screenReaderMode !== true}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>reduceMotion</td>
                        <td>${_t("settings.reduceMotion")}</td>
                        <td><select id="settingsEditor-reduceMotion">
                            <option>${window.settings.reduceMotion === true}</option>
                            <option>${window.settings.reduceMotion !== true}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>inlineImages</td>
                        <td>${_t("settings.inlineImages")}</td>
                        <td><select id="settingsEditor-inlineImages">
                            <option>${window.settings.inlineImages !== false}</option>
                            <option>${window.settings.inlineImages === false}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>teamFolder</td>
                        <td>${_t("settings.teamFolder")}</td>
                        <td><input type="text" id="settingsEditor-teamFolder" value="${esc(window.settings.teamFolder || "")}"></td>
                    </tr>
                    <tr>
                        <td>teamKey</td>
                        <td>${_t("settings.teamKey")}</td>
                        <td><input type="text" id="settingsEditor-teamKey" value="${esc(window.settings.teamKey || "")}"></td>
                    </tr>
                    <tr>
                        <td>hideDotfiles</td>
                        <td>${_t("settings.hideDotfiles")}</td>
                        <td><select id="settingsEditor-hideDotfiles">
                            <option>${window.settings.hideDotfiles}</option>
                            <option>${!window.settings.hideDotfiles}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>fsListView</td>
                        <td>${_t("settings.fsListView")}</td>
                        <td><select id="settingsEditor-fsListView">
                            <option>${window.settings.fsListView}</option>
                            <option>${!window.settings.fsListView}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalGlobeFeatures</td>
                        <td>${_t("settings.experimentalGlobeFeatures")}</td>
                        <td><select id="settingsEditor-experimentalGlobeFeatures">
                            <option>${window.settings.experimentalGlobeFeatures}</option>
                            <option>${!window.settings.experimentalGlobeFeatures}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalFeatures</td>
                        <td>${_t("settings.experimentalFeatures")}</td>
                        <td><select id="settingsEditor-experimentalFeatures">
                            <option>${window.settings.experimentalFeatures}</option>
                            <option>${!window.settings.experimentalFeatures}</option>
                        </select></td>
                    </tr>
                </table>
                <h6 id="settingsEditorStatus">${_t("settings.statusLoaded")}</h6>
                <br>`,
        buttons: [
            { label: _t("settings.openExternal"), action: () => window.openConfigFile('settings') },
            { label: _t("button.saveToDisk"), action: () => window.writeSettingsFile() },
            { label: _t("button.reloadUi"), action: () => window.location.reload(true) },
            { label: _t("button.restart"), action: () => host.window.relaunch() },
            { label: _t("sync.title"), action: () => window.openSync() },
            { label: _t("ext.title"), action: () => window.extensionsUi.open() },
            { label: _t("update.check"), action: () => { if (window.updateCheck) window.updateCheck.run(true); } }
        ]
    }, () => {
        // Link the keyboard back to the terminal
        window.keyboard.attach();

        // Focus back on the term
        window.term[window.currentTerm].term.focus();
    });
};

window.writeSettingsFile = () => {
    // env is edited as a JSON object
    let env;
    let envText = document.getElementById("settingsEditor-env").value.trim();
    if (envText !== "") {
        try {
            env = JSON.parse(envText);
            if (env === null || typeof env !== "object" || Array.isArray(env)) throw new Error("not an object");
        } catch(e) {
            document.getElementById("settingsEditorStatus").innerText = _t("settings.envInvalid");
            return;
        }
    }

    // Settings that have no field in the editor (e.g. windowWidth, openDevTools) are kept
    window.settings = Object.assign({}, window.settings, {
        shell: document.getElementById("settingsEditor-shell").value,
        shellArgs: document.getElementById("settingsEditor-shellArgs").value,
        cwd: document.getElementById("settingsEditor-cwd").value,
        env,
        username: document.getElementById("settingsEditor-username").value,
        keyboard: document.getElementById("settingsEditor-keyboard").value,
        theme: document.getElementById("settingsEditor-theme").value,
        language: document.getElementById("settingsEditor-language").value,
        layoutMode: document.getElementById("settingsEditor-layoutMode").value,
        termFontSize: Number(document.getElementById("settingsEditor-termFontSize").value),
        audio: (document.getElementById("settingsEditor-audio").value === "true"),
        audioVolume: Number(document.getElementById("settingsEditor-audioVolume").value),
        disableFeedbackAudio: (document.getElementById("settingsEditor-disableFeedbackAudio").value === "true"),
        pingAddr: document.getElementById("settingsEditor-pingAddr").value,
        clockHours: Number(document.getElementById("settingsEditor-clockHours").value),
        monitor: Number(document.getElementById("settingsEditor-monitor").value),
        nointro: (document.getElementById("settingsEditor-nointro").value === "true"),
        nocursor: (document.getElementById("settingsEditor-nocursor").value === "true"),
        iface: document.getElementById("settingsEditor-iface").value,
        allowWindowed: (document.getElementById("settingsEditor-allowWindowed").value === "true"),
        forceFullscreen: window.settings.forceFullscreen,
        keepGeometry: (document.getElementById("settingsEditor-keepGeometry").value === "true"),
        excludeThreadsFromToplist: (document.getElementById("settingsEditor-excludeThreadsFromToplist").value === "true"),
        hideDotfiles: (document.getElementById("settingsEditor-hideDotfiles").value === "true"),
        teamFolder: document.getElementById("settingsEditor-teamFolder").value.trim() || undefined,
        teamKey: document.getElementById("settingsEditor-teamKey").value.trim() || undefined,
        screenReaderMode: (document.getElementById("settingsEditor-screenReaderMode").value === "true"),
        reduceMotion: (document.getElementById("settingsEditor-reduceMotion").value === "true"),
        inlineImages: (document.getElementById("settingsEditor-inlineImages").value === "true"),
        developerExtensions: (document.getElementById("settingsEditor-developerExtensions").value === "true"),
        reconnectOnStart: (document.getElementById("settingsEditor-reconnectOnStart").value === "true"),
        shellIntegration: (document.getElementById("settingsEditor-shellIntegration").value === "true"),
        fsListView: (document.getElementById("settingsEditor-fsListView").value === "true"),
        experimentalGlobeFeatures: (document.getElementById("settingsEditor-experimentalGlobeFeatures").value === "true"),
        experimentalFeatures: (document.getElementById("settingsEditor-experimentalFeatures").value === "true")
    });

    Object.keys(window.settings).forEach(key => {
        if (window.settings[key] === "undefined" || typeof window.settings[key] === "undefined") {
            delete window.settings[key];
        }
    });

    // nointroOverride and nocursorOverride come from the command line of this run only
    const { nointroOverride, nocursorOverride, ...saved } = window.settings;
    fs.writeFileSync(settingsFile, JSON.stringify(saved, "", 4));
    document.getElementById("settingsEditorStatus").innerText = _t("settings.statusSaved", { time: new Date().toLocaleTimeString(_t.locale) });
};
