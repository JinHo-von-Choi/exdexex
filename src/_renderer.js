// eval() and new Function() are blocked by the page's Content Security Policy (ui.html),
// which has no 'unsafe-eval'
// Security helper :)
window._escapeHtml = text => {
    let map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => { return map[m]; });
};
// Shell family of the configured shell: "posix", "powershell" or "cmd"
window._shellKind = () => {
    let shell = String((window.settings && window.settings.shell) || "").toLowerCase().replace(/\\/g, "/");
    shell = shell.slice(shell.lastIndexOf("/") + 1);
    if (/^(pwsh|powershell)(\.exe)?$/.test(shell)) return "powershell";
    if (/^cmd(\.exe)?$/.test(shell)) return "cmd";
    return "posix";
};
// Quotes a path so the configured shell reads it as one literal argument.
// Returns null when the path contains control characters: typed into the terminal,
// they could end or cancel the command line (e.g. \r or Ctrl+C).
window._shellQuote = p => {
    p = String(p);
    if (/[\x00-\x1f\x7f]/.test(p)) return null;
    switch (window._shellKind()) {
        case "powershell":
            return "'" + p.replace(/'/g, "''") + "'";
        case "cmd":
            // Windows paths cannot contain double quotes
            return "\"" + p + "\"";
        default:
            return "'" + p.replace(/'/g, "'\\''") + "'";
    }
};
// Command that changes the shell's working directory to `p`, or null (see _shellQuote)
window._shellCd = p => {
    let quoted = window._shellQuote(p);
    if (quoted === null) return null;
    switch (window._shellKind()) {
        case "powershell":
            return "Set-Location -LiteralPath " + quoted;
        case "cmd":
            return "cd /d " + quoted;
        default:
            return "cd -- " + quoted;
    }
};
window._encodePathURI = uri => {
    return encodeURI(uri).replace(/#/g, "%23");
};
window._purifyCSS = str => {
    if (typeof str === "undefined") return "";
    if (typeof str !== "string") {
        str = str.toString();
    }
    return str.replace(/[<]/g, "");
};
window._delay = ms => {
    return new Promise((resolve, reject) => {
        setTimeout(resolve, ms);
    });
};

// Initiate basic error handling
window.onerror = (msg, path, line, col, error) => {
    document.getElementById("boot_screen").innerHTML += `${error} :  ${msg}<br/>==> at ${path}  ${line}:${col}`;
};

// path, fs, ipc, host, the settings folders and files: renderer/shims/inject.js

// Load config
window.settings = host.readJson(settingsFile);
window.shortcuts = host.readJson(shortcutsFile);
window.lastWindowState = host.readJson(lastWindowStateFile);

// Interface language: the "language" setting, or the system language when it is "auto"
window._t = i18n.translator(i18n.pickLanguage(window.settings.language, host.info.locale));
const _t = window._t;
document.documentElement.lang = _t.language;
// Text shown by CSS rules
document.documentElement.style.setProperty("--text_dotfiles_hidden", JSON.stringify(_t("fs.dotfilesHidden") + " - "));

// Load CLI parameters
const args = host.cliArgs().then(args => {
    console.log(args);
    if (args.includes("--nointro")) {
        window.settings.nointroOverride = true;
    } else {
        window.settings.nointroOverride = false;
    }
    window.applyReducedMotion();
    if (window.reducedMotion()) window.settings.nointroOverride = true;
    if (args.includes("--nocursor")) {
        window.settings.nocursorOverride = true;
    } else {
        window.settings.nocursorOverride = false;
    }
});

// Retrieve theme override (hotswitch)
ipc.once("getThemeOverride", (e, theme) => {
    if (theme !== null) {
        window.settings.theme = theme;
        window.settings.nointroOverride = true;
    }
    const { theme: themeData, fonts } = host.loadTheme(window.settings.theme);
    _loadTheme(themeData, fonts);
});
ipc.send("getThemeOverride");
// Same for keyboard override/hotswitch
ipc.once("getKbOverride", (e, layout) => {
    if (layout !== null) {
        window.settings.keyboard = layout;
        window.settings.nointroOverride = true;
    }
});
ipc.send("getKbOverride");

// Fallback fonts for Korean text. They only cover Hangul, so Latin text keeps the theme fonts.
const HANGUL_FONTS = { main: "exDEXex Hangul Sans Medium", light: "exDEXex Hangul Sans Light", mono: "exDEXex Hangul Mono" };
function loadHangulFonts() {
    if (loadHangulFonts.done) return;
    loadHangulFonts.done = true;
    const range = "U+1100-11FF, U+3000-303F, U+3130-318F, U+A960-A97F, U+AC00-D7A3, U+D7B0-D7FF, U+FF01-FF60";
    const files = { main: "hangul_sans_medium", light: "hangul_sans_light", mono: "d2coding" };
    // Hangul fills more of the em box than the theme's Latin fonts, so the interface fonts are
    // scaled down to the same visual size, with line heights that match the Latin font (ascent
    // 0.76em, descent 0.24em, after scaling). The terminal keeps full size for its double-width cells.
    const descriptors = {
        main: { sizeAdjust: "79%", ascentOverride: "96%", descentOverride: "30%" },
        light: { sizeAdjust: "79%", ascentOverride: "96%", descentOverride: "30%" },
        mono: {}
    };
    Object.keys(files).forEach(kind => {
        const url = path.join(__dirname, "assets", "fonts_hangul", files[kind] + ".woff2").replace(/\\/g, "/");
        document.fonts.add(new FontFace(HANGUL_FONTS[kind], `url("${url}")`, Object.assign({ unicodeRange: range }, descriptors[kind])));
        // The terminal draws on a canvas, which does not start font downloads by itself
        document.fonts.load(`12px "${HANGUL_FONTS[kind]}"`, "\uAC00");
    });
}

// Load UI theme
// fonts: font files of the extension the theme is from ({ file name: path })
window._loadTheme = (theme, fonts = {}) => {

    if (document.querySelector("style.theming")) {
        document.querySelector("style.theming").remove();
    }

    // Load fonts. A font name becomes a file name, so it may not contain path characters.
    const fontFace = name => {
        if (!/^[\w .-]+$/.test(String(name)) || String(name).includes("..")) throw new Error(`Invalid font name in the theme: ${name}`);
        const fileName = name.toLowerCase().replace(/ /g, "_") + ".woff2";
        const file = encodeURI((Object.hasOwn(fonts, fileName) ? fonts[fileName] : path.join(fontsDir, fileName)).replace(/\\/g, "/"));
        return new FontFace(name, `url("${file}")`);
    };
    let mainFont = fontFace(theme.cssvars.font_main);
    let lightFont = fontFace(theme.cssvars.font_main_light);
    let termFont = fontFace(theme.terminal.fontFamily);

    document.fonts.add(mainFont);
    document.fonts.load("12px " + theme.cssvars.font_main);
    document.fonts.add(lightFont);
    document.fonts.load("12px " + theme.cssvars.font_main_light);
    document.fonts.add(termFont);
    document.fonts.load("12px " + theme.terminal.fontFamily);
    loadHangulFonts();

    document.querySelector("head").innerHTML += `<style class="theming">
    :root {
        --font_main: "${window._purifyCSS(theme.cssvars.font_main)}", "${HANGUL_FONTS.main}";
        --font_main_light: "${window._purifyCSS(theme.cssvars.font_main_light)}", "${HANGUL_FONTS.light}";
        --font_mono: "${window._purifyCSS(theme.terminal.fontFamily)}", "${HANGUL_FONTS.mono}";
        --color_r: ${window._purifyCSS(theme.colors.r)};
        --color_g: ${window._purifyCSS(theme.colors.g)};
        --color_b: ${window._purifyCSS(theme.colors.b)};
        --color_black: ${window._purifyCSS(theme.colors.black)};
        --color_light_black: ${window._purifyCSS(theme.colors.light_black)};
        --color_grey: ${window._purifyCSS(theme.colors.grey)};

        /* Used for error and warning modals */
        --color_red: ${window._purifyCSS(theme.colors.red) || "red"};
        --color_yellow: ${window._purifyCSS(theme.colors.yellow) || "yellow"};
    }

    body {
        font-family: var(--font_main), sans-serif;
        cursor: ${(window.settings.nocursorOverride || window.settings.nocursor) ? "none" : "default"} !important;
    }

    * {
   	   ${(window.settings.nocursorOverride || window.settings.nocursor) ? "cursor: none !important;" : ""}
	}

    ${window._purifyCSS(theme.injectCSS || "")}
    </style>`;

    window.theme = theme;
    window.theme.r = theme.colors.r;
    window.theme.g = theme.colors.g;
    window.theme.b = theme.colors.b;
};

function initGraphicalErrorHandling() {
    window.edexErrorsModals = [];
    window.onerror = (msg, path, line, col, error) => {
        let errorModal = new Modal({
            type: "error",
            title: error,
            message: `${msg}<br/>        at ${path}  ${line}:${col}`
        });
        window.edexErrorsModals.push(errorModal);

        ipc.send("log", "error", `${error}: ${msg}`);
        ipc.send("log", "debug", `at ${path} ${line}:${col}`);
    };
}

function waitForFonts() {
    return new Promise(resolve => {
        if (document.readyState !== "complete" || document.fonts.status !== "loaded") {
            document.addEventListener("readystatechange", () => {
                if (document.readyState === "complete") {
                    if (document.fonts.status === "loaded") {
                        resolve();
                    } else {
                        document.fonts.onloadingdone = () => {
                            if (document.fonts.status === "loaded") resolve();
                        };
                    }
                }
            });
        } else {
            resolve();
        }
    });
}

// A proxy function used to add multithreading to systeminformation calls - see backend process manager @ _multithread.js
function initSystemInformationProxy() {
    const { nanoid } = require("nanoid/non-secure");

    // Identical calls that are still running share one request: on busy machines some
    // calls (e.g. networkConnections, processes) take longer than the polling interval
    // and would otherwise pile up until every worker is stuck. Calls that never answer
    // are rejected after siCallTimeout so pollers can try again.
    //
    // Expensive calls are also spaced out: after a call that took d ms, the same call
    // returns its last result until 3*d ms have passed. On a typical desktop calls take
    // a few hundred ms and polling is unchanged; on machines with thousands of processes
    // or many network interfaces this keeps the widgets from using several CPU cores.
    const siCallTimeout = 60000;
    const siSpacingFactor = 3;
    const siPending = new Map();
    const siLast = new Map();

    window.si = new Proxy({}, {
        apply: () => { throw new Error("Cannot use sysinfo proxy directly as a function") },
        set: () => { throw new Error("Cannot set a property on the sysinfo proxy") },
        get: (target, prop, receiver) => {
            return function (...args) {
                let callback = (typeof args[args.length - 1] === "function") ? args.pop() : null;
                let key = prop + ":" + JSON.stringify(args);

                let promise = siPending.get(key);
                let last = siLast.get(key);
                if (!promise && last && Date.now() - last.end < last.duration * siSpacingFactor) {
                    promise = Promise.resolve(last.result);
                }
                if (!promise) {
                    let start = Date.now();
                    promise = new Promise((resolve, reject) => {
                        let id = nanoid();
                        let channel = "systeminformation-reply-" + id;
                        let timer = setTimeout(() => {
                            ipc.removeAllListeners(channel);
                            reject(new Error(`systeminformation.${String(prop)} timed out`));
                        }, siCallTimeout);
                        ipc.once(channel, (e, res, error) => {
                            clearTimeout(timer);
                            if (typeof error === "string") {
                                reject(new Error(`systeminformation.${String(prop)}: ${error}`));
                            } else {
                                resolve(res);
                            }
                        });
                        ipc.send("systeminformation-call", prop, id, ...args);
                    }).then(res => {
                        siLast.set(key, {result: res, end: Date.now(), duration: Date.now() - start});
                        return res;
                    }).finally(() => {
                        siPending.delete(key);
                    });
                    siPending.set(key, promise);
                }

                if (callback) {
                    promise.then(res => callback(res), e => console.warn(e));
                }
                return promise;
            };
        }
    });

    // While an SSH pane has the focus, the HUD shows its server (renderer/hud/hud-router.js)
    const { HudRouter } = require("./renderer/hud/hud-router.js");
    window.hud = new HudRouter(window.si);
}

// Init audio
window.audioManager = new AudioManager();

// See #223
host.window.focus();


let i = 0;
if (window.settings.nointro || window.settings.nointroOverride) {
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    document.getElementById("boot_screen").remove();
    document.body.setAttribute("class", "");
    waitForFonts().then(initUI);
} else {
    displayLine();
}

// Startup boot log
function displayLine() {
    let bootScreen = document.getElementById("boot_screen");
    let log = fs.readFileSync(path.join(__dirname, "assets", "misc", "boot_log.txt")).toString().split('\n');

    function isArchUser() {
        return process.platform === "linux"
            && fs.existsSync("/etc/os-release")
            && fs.readFileSync("/etc/os-release").toString().includes("arch");
    }

    if (typeof log[i] === "undefined") {
        setTimeout(displayTitleScreen, 300);
        return;
    }

    if (log[i] === "Boot Complete") {
        window.audioManager.granted.play();
    } else {
        window.audioManager.stdout.play();
    }
    bootScreen.innerHTML += log[i] + "<br/>";
    i++;

    switch (true) {
        case i === 2:
            bootScreen.innerHTML += `exDEXex Kernel version ${host.info.version} boot at ${Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`;
        case i === 4:
            setTimeout(displayLine, 500);
            break;
        case i > 4 && i < 25:
            setTimeout(displayLine, 30);
            break;
        case i === 25:
            setTimeout(displayLine, 400);
            break;
        case i === 42:
            setTimeout(displayLine, 300);
            break;
        case i > 42 && i < 82:
            setTimeout(displayLine, 25);
            break;
        case i === 83:
            if (isArchUser())
                bootScreen.innerHTML += "btw i use arch<br/>";
            setTimeout(displayLine, 25);
            break;
        case i >= log.length - 2 && i < log.length:
            setTimeout(displayLine, 300);
            break;
        default:
            setTimeout(displayLine, Math.pow(1 - (i / 1000), 3) * 25);
    }
}

// Show "logo" and background grid
async function displayTitleScreen() {
    let bootScreen = document.getElementById("boot_screen");
    if (bootScreen === null) {
        bootScreen = document.createElement("section");
        bootScreen.setAttribute("id", "boot_screen");
        bootScreen.setAttribute("style", "z-index: 9999999");
        document.body.appendChild(bootScreen);
    }
    bootScreen.innerHTML = "";
    window.audioManager.theme.play();

    await _delay(400);

    document.body.setAttribute("class", "");
    bootScreen.setAttribute("class", "center");
    bootScreen.innerHTML = "<h1>exDEXex</h1>";
    let title = document.querySelector("section > h1");

    await _delay(200);

    document.body.setAttribute("class", "solidBackground");

    await _delay(100);

    title.setAttribute("style", `background-color: rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});border-bottom: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(300);

    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(100);

    title.setAttribute("style", "");
    title.setAttribute("class", "glitch");

    await _delay(500);

    document.body.setAttribute("class", "");
    title.setAttribute("class", "");
    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(1000);
    if (window.term) {
        bootScreen.remove();
        return true;
    }
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    waitForFonts().then(() => {
        bootScreen.remove();
        initUI();
    });
}

// Returns the user's desired display name
async function getDisplayName() {
    let user = settings.username || null;
    if (user)
        return user;

    try {
        user = await host.username();
    } catch (e) { }

    return user;
}

// Create the UI's html structure and initialize the terminal client and the keyboard
async function initUI() {
    document.body.innerHTML += `<section class="mod_column" id="mod_column_left">
        <h3 class="title"><p>${_t("panel.title")}</p><p>${_t("panel.system")}</p></h3>
    </section>
    <section id="main_shell" style="height:0%;width:0%;opacity:0;margin-bottom:30vh;" augmented-ui="bl-clip tr-clip border inlay exe">
        <h3 class="title" style="opacity:0;"><p>${_t("terminal.title")}</p><p>${_t("terminal.mainShell")}</p></h3>
        <h1 id="main_shell_greeting"></h1>
    </section>
    <section class="mod_column" id="mod_column_right">
        <h3 class="title"><p>${_t("panel.title")}</p><p>${_t("panel.network")}</p></h3>
    </section>`;

    await _delay(10);

    window.audioManager.expand.play();
    document.getElementById("main_shell").setAttribute("style", "height:0%;margin-bottom:30vh;");

    await _delay(500);

    document.getElementById("main_shell").setAttribute("style", "margin-bottom: 30vh;");
    document.querySelector("#main_shell > h3.title").setAttribute("style", "");

    await _delay(700);

    document.getElementById("main_shell").setAttribute("style", "opacity: 0;");
    document.body.innerHTML += `
    <section id="filesystem" style="width: 0px;" class="${window.settings.hideDotfiles ? "hideDotfiles" : ""} ${window.settings.fsListView ? "list-view" : ""}">
    </section>
    <section id="keyboard" style="opacity:0;">
    </section>`;
    window.keyboard = new Keyboard({
        layout: settings.keyboard,
        container: "keyboard"
    });

    await _delay(10);

    document.getElementById("main_shell").setAttribute("style", "");

    await _delay(270);

    let greeter = document.getElementById("main_shell_greeting");

    getDisplayName().then(user => {
        if (user) {
            greeter.innerHTML += _t("greeting.user", { user: `<em>${window._escapeHtml(String(user))}</em>` });
        } else {
            greeter.textContent += _t("greeting.anonymous");
        }
    });

    greeter.setAttribute("style", "opacity: 1;");

    document.getElementById("filesystem").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("class", "animation_state_1");
    window.audioManager.keyboard.play();

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "animation_state_1 animation_state_2");

    await _delay(1000);

    greeter.setAttribute("style", "opacity: 0;");

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "");

    await _delay(400);

    greeter.remove();

    // Initialize modules
    window.mods = {};

    // Left column
    window.mods.clock = new Clock("mod_column_left");
    window.mods.sysinfo = new Sysinfo("mod_column_left");
    window.mods.hardwareInspector = new HardwareInspector("mod_column_left");
    window.mods.cpuinfo = new Cpuinfo("mod_column_left");
    window.mods.ramwatcher = new RAMwatcher("mod_column_left");
    window.mods.toplist = new Toplist("mod_column_left");
    window.mods.commandlist = new CommandList("mod_column_left");

    // Right column
    window.mods.netstat = new Netstat("mod_column_right");
    window.mods.globe = new LocationGlobe("mod_column_right");
    window.mods.conninfo = new Conninfo("mod_column_right");

    // Fade-in animations
    document.querySelectorAll(".mod_column").forEach(e => {
        e.setAttribute("class", "mod_column activated");
    });
    let i = 0;
    let left = document.querySelectorAll("#mod_column_left > div");
    let right = document.querySelectorAll("#mod_column_right > div");
    let x = setInterval(() => {
        if (!left[i] && !right[i]) {
            clearInterval(x);
        } else {
            window.audioManager.panels.play();
            if (left[i]) {
                left[i].setAttribute("style", "animation-play-state: running;");
            }
            if (right[i]) {
                right[i].setAttribute("style", "animation-play-state: running;");
            }
            i++;
        }
    }, 500);

    await _delay(100);

    // Initialize the terminal area: tabs and split panes (renderer/workspace/workspace.js)
    let shellContainer = document.getElementById("main_shell");
    shellContainer.innerHTML += `
        <ul id="main_shell_tabs"></ul>
        <div id="broadcast_banner"></div>
        <div id="main_shell_innercontainer"></div>`;
    const { Workspace } = require("./renderer/workspace/workspace.js");
    window.workspace = new Workspace({
        tabsEl: document.getElementById("main_shell_tabs"),
        viewEl: document.getElementById("main_shell_innercontainer")
    });
    // Questions of SSH connections can come as soon as the panes reconnect
    const { SshUi } = require("./renderer/ssh-ui.js");
    window.sshUi = new SshUi();
    const { TransfersUi } = require("./renderer/transfers-ui.js");
    window.transfersUi = new TransfersUi();
    const { ToolsUi } = require("./renderer/tools-ui.js");
    window.toolsUi = new ToolsUi();
    const { ExtensionsUi } = require("./renderer/extensions-ui.js");
    window.extensionsUi = new ExtensionsUi();
    const { RunbooksUi } = require("./renderer/runbooks.js");
    window.runbooksUi = new RunbooksUi();
    require("./renderer/sync-ui.js");
    const freshStart = (await window.exdex.sessions.list()).length === 0;
    await window.workspace.restore();
    window.applyLayoutMode(window.settings.layoutMode);
    // Prevent losing hardware keyboard focus on the terminal when using touch keyboard
    window.onmouseup = e => {
        // Not when something else was clicked to be used with the keyboard
        if (!e.target.closest || !e.target.closest("#keyboard, #main_shell_innercontainer")) return;
        if (window.keyboard.linkedToTerm && window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
    };
    if (freshStart) {
        window.term[window.currentTerm].term.writeln("\x1b[1m" + `Welcome to exDEXex v${host.info.version} - Electron v${process.versions.electron}` +"\x1b[0m");
    }

    await _delay(100);

    window.fsDisp = new FilesystemDisplay({
        parentId: "filesystem"
    });

    await _delay(200);

    document.getElementById("filesystem").setAttribute("style", "opacity: 1;");

    // The file browser follows the focused pane, which exists before the browser does
    window.fsDisp.followTab();
    window.term[window.currentTerm].resendCWD();

    await _delay(200);

    window.updateCheck = new UpdateChecker();
    const { Widgets } = require("./renderer/widgets.js");
    window.widgets = new Widgets();
    window.applyScreenReaderMode();
    ExtensionsUi.resumeTrial();
}

window.themeChanger = theme => {
    ipc.send("setThemeOverride", theme);
    setTimeout(() => {
        window.location.reload(true);
    }, 100);
};

window.remakeKeyboard = layout => {
    document.getElementById("keyboard").innerHTML = "";
    window.keyboard = new Keyboard({
        layout: layout || settings.keyboard,
        container: "keyboard"
    });
    ipc.send("setKbOverride", layout);
};

// Tab number shortcuts (Ctrl+1..9) and older code use tab indexes
window.focusShellTab = number => window.workspace.focusTab(number);

window.writeFile = file => {
    const status = () => document.getElementById("fedit-status");
    host.writeText(file, document.getElementById("fileEdit").value).then(() => {
        if (status()) status().innerHTML = `<i>${_t("editor.saved")}</i>`;
    }, err => {
        if (status()) status().innerHTML = `<i>${_t("editor.saveFailed")}</i>`;
        const message = String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
        new Modal({
            type: "warning",
            title: _t("editor.saveFailedTitle"),
            message: window._escapeHtml(`${file}: ${message}`)
        });
    });
};

window.toggleFullScreen = () => {
    let useFullscreen = !host.window.isFullScreen();
    host.window.setFullScreen(useFullscreen);

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;

    fs.writeFileSync(lastWindowStateFile, JSON.stringify(window.lastWindowState, "", 4));
};

// Prevent showing menu, exiting fullscreen or app with keyboard shortcuts
document.addEventListener("keydown", e => {
    if (e.key === "Alt") {
        e.preventDefault();
    }
    if (e.code.startsWith("Alt") && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
    }
    if (e.key === "F11" && !settings.allowWindowed) {
        e.preventDefault();
    }
    if (e.code === "KeyD" && e.ctrlKey) {
        e.preventDefault();
    }
    if (e.code === "KeyA" && e.ctrlKey) {
        e.preventDefault();
    }
});

// Fix #265
window.addEventListener("keyup", e => {
    if (process.platform === "win32" && e.key === "F4" && e.altKey === true) {
        host.window.quit();
    }
});

// Pinch zoom is turned off by the preload (preload/bridge.js). The window keeps its 16:9
// shape in the main process (main/renderer-host.js, see #413).

// Resize terminal with window
window.onresize = () => {
    if (typeof window.currentTerm !== "undefined") {
        if (typeof window.term[window.currentTerm] !== "undefined") {
            window.term[window.currentTerm].fit();
        }
    }
};
