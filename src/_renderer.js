// Disable eval()
window.eval = global.eval = function () {
    throw new Error("eval() is disabled for security reasons.");
};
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

const path = require("path");
const fs = require("fs");
const electron = require("electron");
const remote = require("@electron/remote");
const ipc = electron.ipcRenderer;

const settingsDir = remote.app.getPath("userData");
const themesDir = path.join(settingsDir, "themes");
const keyboardsDir = path.join(settingsDir, "keyboards");
const fontsDir = path.join(settingsDir, "fonts");
const settingsFile = path.join(settingsDir, "settings.json");
const shortcutsFile = path.join(settingsDir, "shortcuts.json");
const lastWindowStateFile = path.join(settingsDir, "lastWindowState.json");

// Load config
window.settings = require(settingsFile);
window.shortcuts = require(shortcutsFile);
window.lastWindowState = require(lastWindowStateFile);

// Interface language: the "language" setting, or the system language when it is "auto"
const i18n = require(path.join(__dirname, "i18n"));
window._t = i18n.translator(i18n.pickLanguage(window.settings.language, remote.app.getLocale()));
const _t = window._t;
document.documentElement.lang = _t.language;
// Text shown by CSS rules
document.documentElement.style.setProperty("--text_dotfiles_hidden", JSON.stringify(_t("fs.dotfilesHidden") + " - "));

// Load CLI parameters
const args = ipc.invoke("get-cli-args").then(args => {
    console.log(args);
    if (args.includes("--nointro")) {
        window.settings.nointroOverride = true;
    } else {
        window.settings.nointroOverride = false;
    }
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
        _loadTheme(require(path.join(themesDir, window.settings.theme + ".json")));
    } else {
        _loadTheme(require(path.join(themesDir, window.settings.theme + ".json")));
    }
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
    // 0.76em, descent 0.24em, before scaling). The terminal keeps full size for its double-width cells.
    const descriptors = {
        main: { sizeAdjust: "82%", ascentOverride: "93%", descentOverride: "29%" },
        light: { sizeAdjust: "82%", ascentOverride: "93%", descentOverride: "29%" },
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
window._loadTheme = theme => {

    if (document.querySelector("style.theming")) {
        document.querySelector("style.theming").remove();
    }

    // Load fonts
    let mainFont = new FontFace(theme.cssvars.font_main, `url("${path.join(fontsDir, theme.cssvars.font_main.toLowerCase().replace(/ /g, '_') + '.woff2').replace(/\\/g, '/')}")`);
    let lightFont = new FontFace(theme.cssvars.font_main_light, `url("${path.join(fontsDir, theme.cssvars.font_main_light.toLowerCase().replace(/ /g, '_') + '.woff2').replace(/\\/g, '/')}")`);
    let termFont = new FontFace(theme.terminal.fontFamily, `url("${path.join(fontsDir, theme.terminal.fontFamily.toLowerCase().replace(/ /g, '_') + '.woff2').replace(/\\/g, '/')}")`);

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
}

// Init audio
window.audioManager = new AudioManager();

// See #223
remote.app.focus();

function redrawTerminalCanvas(parentId) {
    try {
        const parent = document.getElementById(parentId);
        if (!parent) return;
        const canvases = parent.querySelectorAll('canvas');
        canvases.forEach(c => {
            const prev = c.style.visibility || '';
            c.style.visibility = 'hidden';
            requestAnimationFrame(() => requestAnimationFrame(() => { c.style.visibility = prev; }));
        });
    } catch (e) {
        // ignore
    }
}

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
        return require("os").platform() === "linux"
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
            bootScreen.innerHTML += `exDEXex Kernel version ${remote.app.getVersion()} boot at ${Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`;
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
        user = await require("username")();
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
        layout: path.join(keyboardsDir, settings.keyboard + ".json"),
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

    // Initialize the terminal
    let shellContainer = document.getElementById("main_shell");
    shellContainer.innerHTML += `
        <ul id="main_shell_tabs">
            <li id="shell_tab0" onclick="window.focusShellTab(0);" class="active"><p>${_t("terminal.mainShell")}</p></li>
            <li id="shell_tab1" onclick="window.focusShellTab(1);"><p>${_t("terminal.emptyTab")}</p></li>
            <li id="shell_tab2" onclick="window.focusShellTab(2);"><p>${_t("terminal.emptyTab")}</p></li>
            <li id="shell_tab3" onclick="window.focusShellTab(3);"><p>${_t("terminal.emptyTab")}</p></li>
            <li id="shell_tab4" onclick="window.focusShellTab(4);"><p>${_t("terminal.emptyTab")}</p></li>
        </ul>
        <div id="main_shell_innercontainer">
            <pre id="terminal0" class="active"></pre>
            <pre id="terminal1"></pre>
            <pre id="terminal2"></pre>
            <pre id="terminal3"></pre>
            <pre id="terminal4"></pre>
        </div>`;
    window.term = {
        0: new Terminal({
            role: "client",
            parentId: "terminal0",
            port: await ipc.invoke("tty-main-port")
        })
    };
    window.currentTerm = 0;
    window.term[0].onprocesschange = p => {
        document.getElementById("shell_tab0").querySelector("p").textContent = `${_t("terminal.mainTab")} - ${p}`;
    };
    // Prevent losing hardware keyboard focus on the terminal when using touch keyboard
    window.onmouseup = e => {
        if (window.keyboard.linkedToTerm) window.term[window.currentTerm].term.focus();
    };
    window.term[0].term.writeln("\x1b[1m" + `Welcome to exDEXex v${remote.app.getVersion()} - Electron v${process.versions.electron}` +"\x1b[0m");

    await _delay(100);

    redrawTerminalCanvas('terminal0');

    window.fsDisp = new FilesystemDisplay({
        parentId: "filesystem"
    });

    await _delay(200);

    document.getElementById("filesystem").setAttribute("style", "opacity: 1;");

    // Resend terminal CWD to fsDisp if we're hot reloading
    if (window.performance.navigation.type === 1) {
        window.term[window.currentTerm].resendCWD();
    }

    window.restoreShellTabs();

    await _delay(200);

    window.updateCheck = new UpdateChecker();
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
        layout: path.join(keyboardsDir, layout + ".json" || settings.keyboard + ".json"),
        container: "keyboard"
    });
    ipc.send("setKbOverride", layout);
};

window.focusShellTab = number => {
    window.audioManager.folder.play();

    if (number !== window.currentTerm && window.term[number]) {
        window.currentTerm = number;

        document.querySelectorAll(`ul#main_shell_tabs > li:not(:nth-child(${number + 1}))`).forEach(e => {
            e.setAttribute("class", "");
        });
        document.getElementById("shell_tab" + number).setAttribute("class", "active");

        document.querySelectorAll(`div#main_shell_innercontainer > pre:not(:nth-child(${number + 1}))`).forEach(e => {
            e.setAttribute("class", "");
        });
        document.getElementById("terminal" + number).setAttribute("class", "active");

        window.term[number].fit();
        window.term[number].term.focus();
        window.term[number].resendCWD();

        window.fsDisp.followTab();
    } else if (number > 0 && number <= 4 && window.term[number] !== null && typeof window.term[number] !== "object") {
        window.term[number] = null;

        document.getElementById("shell_tab" + number).innerHTML = `<p>${_t("terminal.loadingTab")}</p>`;
        ipc.invoke("ttyspawn", number).then(r => {
            if (r.startsWith("ERROR")) {
                document.getElementById("shell_tab" + number).innerHTML = `<p>${_t("terminal.errorTab")}</p>`;
                delete window.term[number];
            } else if (r.startsWith("SUCCESS")) {
                window.attachShellTab(number, Number(r.substr(9)));
                setTimeout(() => {
                    window.focusShellTab(number);
                }, 500);
            }
        });
    }
};

// Connects tab `number` to the extra terminal backend listening on `port`
window.attachShellTab = (number, port) => {
    window.term[number] = new Terminal({
        role: "client",
        parentId: "terminal" + number,
        port
    });

    window.term[number].onclose = e => {
        delete window.term[number].onprocesschange;
        document.getElementById("shell_tab" + number).innerHTML = `<p>${_t("terminal.emptyTab")}</p>`;
        document.getElementById("terminal" + number).innerHTML = "";
        window.term[number].term.dispose();
        delete window.term[number];
        window.useAppShortcut("PREVIOUS_TAB");
    };

    window.term[number].onprocesschange = p => {
        document.getElementById("shell_tab" + number).querySelector("p").textContent = `#${number + 1} - ${p}`;
    };

    document.getElementById("shell_tab" + number).querySelector("p").textContent = `::${port}`;
};

// After a UI reload, reattach the extra terminals that kept running in the backend
window.restoreShellTabs = async () => {
    let ttys = await ipc.invoke("tty-list");
    ttys.forEach(({port, tab}) => {
        if (!(tab >= 1 && tab <= 4) || typeof window.term[tab] !== "undefined") return;
        window.attachShellTab(tab, port);
    });
};

// Settings editor
window.openSettings = async () => {
    if (document.getElementById("settingsEditor")) return;

    // Build lists of available keyboards, themes, monitors
    let keyboards = "", themes = "", monitors = "", ifaces = "";
    fs.readdirSync(keyboardsDir).forEach(kb => {
        if (!kb.endsWith(".json")) return;
        kb = kb.replace(".json", "");
        if (kb === window.settings.keyboard) return;
        keyboards += `<option>${kb}</option>`;
    });
    fs.readdirSync(themesDir).forEach(th => {
        if (!th.endsWith(".json")) return;
        th = th.replace(".json", "");
        if (th === window.settings.theme) return;
        themes += `<option>${th}</option>`;
    });
    for (let i = 0; i < remote.screen.getAllDisplays().length; i++) {
        if (i !== window.settings.monitor) monitors += `<option>${i}</option>`;
    }
    const currentLanguage = window.settings.language || "auto";
    let languages = ["auto", ...i18n.LANGUAGES].map(code =>
        `<option value="${code}"${code === currentLanguage ? " selected" : ""}>${window._escapeHtml(_t("language." + code))}</option>`
    ).join("");
    let nets = await window.si.networkInterfaces();
    nets.forEach(net => {
        if (net.iface !== window.mods.netstat.iface) ifaces += `<option>${net.iface}</option>`;
    });

    // Unlink the tactile keyboard from the terminal emulator to allow filling in the settings fields
    window.keyboard.detach();

    new Modal({
        type: "custom",
        title: `${_t("settings.title")} <i>(v${remote.app.getVersion()})</i>`,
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
                            <option>${window.settings.keyboard}</option>
                            ${keyboards}
                        </select></td>
                    </tr>
                    <tr>
                        <td>theme</td>
                        <td>${_t("settings.theme")}</td>
                        <td><select id="settingsEditor-theme">
                            <option>${window.settings.theme}</option>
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
                        <td>termFontSize</td>
                        <td>${_t("settings.termFontSize")}</td>
                        <td><input type="number" id="settingsEditor-termFontSize" value="${window.settings.termFontSize}"></td>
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
                        <td><input type="number" id="settingsEditor-audioVolume" value="${window.settings.audioVolume || '1.0'}"></td>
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
                        <td>port</td>
                        <td>${_t("settings.port")}</td>
                        <td><input type="number" id="settingsEditor-port" value="${window.settings.port}"></td>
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
                            ${(typeof window.settings.monitor !== "undefined") ? "<option>" + window.settings.monitor + "</option>" : ""}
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
                            <option>${window.mods.netstat.iface}</option>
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
            { label: _t("settings.openExternal"), action: `electron.shell.openPath('${settingsFile}');electronWin.minimize();` },
            { label: _t("button.saveToDisk"), action: "window.writeSettingsFile()" },
            { label: _t("button.reloadUi"), action: "window.location.reload(true);" },
            { label: _t("button.restart"), action: "remote.app.relaunch();remote.app.quit();" },
            { label: _t("update.check"), action: "if (window.updateCheck) window.updateCheck.run(true);" }
        ]
    }, () => {
        // Link the keyboard back to the terminal
        window.keyboard.attach();

        // Focus back on the term
        window.term[window.currentTerm].term.focus();
    });
};

window.writeFile = (path) => {
    fs.writeFile(path, document.getElementById("fileEdit").value, "utf-8", () => {
        document.getElementById("fedit-status").innerHTML = `<i>${_t("editor.saved")}</i>`;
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
        termFontSize: Number(document.getElementById("settingsEditor-termFontSize").value),
        audio: (document.getElementById("settingsEditor-audio").value === "true"),
        audioVolume: Number(document.getElementById("settingsEditor-audioVolume").value),
        disableFeedbackAudio: (document.getElementById("settingsEditor-disableFeedbackAudio").value === "true"),
        pingAddr: document.getElementById("settingsEditor-pingAddr").value,
        clockHours: Number(document.getElementById("settingsEditor-clockHours").value),
        port: Number(document.getElementById("settingsEditor-port").value),
        monitor: Number(document.getElementById("settingsEditor-monitor").value),
        nointro: (document.getElementById("settingsEditor-nointro").value === "true"),
        nocursor: (document.getElementById("settingsEditor-nocursor").value === "true"),
        iface: document.getElementById("settingsEditor-iface").value,
        allowWindowed: (document.getElementById("settingsEditor-allowWindowed").value === "true"),
        forceFullscreen: window.settings.forceFullscreen,
        keepGeometry: (document.getElementById("settingsEditor-keepGeometry").value === "true"),
        excludeThreadsFromToplist: (document.getElementById("settingsEditor-excludeThreadsFromToplist").value === "true"),
        hideDotfiles: (document.getElementById("settingsEditor-hideDotfiles").value === "true"),
        fsListView: (document.getElementById("settingsEditor-fsListView").value === "true"),
        experimentalGlobeFeatures: (document.getElementById("settingsEditor-experimentalGlobeFeatures").value === "true"),
        experimentalFeatures: (document.getElementById("settingsEditor-experimentalFeatures").value === "true")
    });

    Object.keys(window.settings).forEach(key => {
        if (window.settings[key] === "undefined" || typeof window.settings[key] === "undefined") {
            delete window.settings[key];
        }
    });

    fs.writeFileSync(settingsFile, JSON.stringify(window.settings, "", 4));
    document.getElementById("settingsEditorStatus").innerText = _t("settings.statusSaved", { time: new Date().toLocaleTimeString(_t.locale) });
};

window.toggleFullScreen = () => {
    let useFullscreen = (electronWin.isFullScreen() ? false : true);
    electronWin.setFullScreen(useFullscreen);

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;

    fs.writeFileSync(lastWindowStateFile, JSON.stringify(window.lastWindowState, "", 4));
};

// Display available keyboard shortcuts and custom shortcuts helper
window.openShortcutsHelp = () => {
    if (document.getElementById("settingsEditor")) return;


    let appList = "";
    window.shortcuts.filter(e => e.type === "app").forEach(cut => {
        let action = (cut.action.startsWith("TAB_")) ? "TAB_X" : cut.action;

        appList += `<tr>
                        <td>${(cut.enabled) ? _t("shortcuts.yes") : _t("shortcuts.no")}</td>
                        <td><input disabled type="text" maxlength=25 value="${cut.trigger}"></td>
                        <td>${_t.has("shortcuts.action." + action) ? _t("shortcuts.action." + action) : window._escapeHtml(action)}</td>
                    </tr>`;
    });

    let customList = "";
    window.shortcuts.filter(e => e.type === "shell").forEach(cut => {
        customList += `<tr>
                            <td>${(cut.enabled) ? _t("shortcuts.yes") : _t("shortcuts.no")}</td>
                            <td><input disabled type="text" maxlength=25 value="${cut.trigger}"></td>
                            <td>
                                <input disabled type="text" placeholder="${_t("shortcuts.commandPlaceholder")}" value="${cut.action}">
                                <input disabled type="checkbox" name="shortcutsHelpNew_Enter" ${(cut.linebreak) ? 'checked' : ''}>
                                <label for="shortcutsHelpNew_Enter">${_t("shortcuts.enter")}</label>
                            </td>
                        </tr>`;
    });

    window.keyboard.detach();
    new Modal({
        type: "custom",
        title: `${_t("shortcuts.title")} <i>(v${remote.app.getVersion()})</i>`,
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
            { label: _t("shortcuts.openFile"), action: `electron.shell.openPath('${shortcutsFile}');electronWin.minimize();` },
            { label: _t("button.reloadUi"), action: "window.location.reload(true);" },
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
            if (window.term[window.currentTerm + 1]) {
                window.focusShellTab(window.currentTerm + 1);
            } else if (window.term[window.currentTerm + 2]) {
                window.focusShellTab(window.currentTerm + 2);
            } else if (window.term[window.currentTerm + 3]) {
                window.focusShellTab(window.currentTerm + 3);
            } else if (window.term[window.currentTerm + 4]) {
                window.focusShellTab(window.currentTerm + 4);
            } else {
                window.focusShellTab(0);
            }
            return true;
        case "PREVIOUS_TAB":
            let i = window.currentTerm || 4;
            if (window.term[i] && i !== window.currentTerm) {
                window.focusShellTab(i);
            } else if (window.term[i - 1]) {
                window.focusShellTab(i - 1);
            } else if (window.term[i - 2]) {
                window.focusShellTab(i - 2);
            } else if (window.term[i - 3]) {
                window.focusShellTab(i - 3);
            } else if (window.term[i - 4]) {
                window.focusShellTab(i - 4);
            }
            return true;
        case "TAB_1":
            window.focusShellTab(0);
            return true;
        case "TAB_2":
            window.focusShellTab(1);
            return true;
        case "TAB_3":
            window.focusShellTab(2);
            return true;
        case "TAB_4":
            window.focusShellTab(3);
            return true;
        case "TAB_5":
            window.focusShellTab(4);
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
            remote.getCurrentWindow().webContents.toggleDevTools();
            return true;
        case "DEV_RELOAD":
            window.location.reload(true);
            return true;
        default:
            console.warn(`Unknown "${action}" app shortcut action`);
            return false;
    }
};

// Global keyboard shortcuts
const globalShortcut = remote.globalShortcut;
globalShortcut.unregisterAll();

window.registerKeyboardShortcuts = () => {
    window.shortcuts.forEach(cut => {
        if (!cut.enabled) return;

        if (cut.type === "app") {
            if (cut.action === "TAB_X") {
                for (let i = 1; i <= 5; i++) {
                    let trigger = cut.trigger.replace("X", i);
                    let dfn = () => { window.useAppShortcut(`TAB_${i}`) };
                    globalShortcut.register(trigger, dfn);
                }
            } else {
                globalShortcut.register(cut.trigger, () => {
                    window.useAppShortcut(cut.action);
                });
            }
        } else if (cut.type === "shell") {
            globalShortcut.register(cut.trigger, () => {
                let fn = (cut.linebreak) ? "writelr" : "write";
                window.term[window.currentTerm][fn](cut.action);
            });
        } else {
            console.warn(`${cut.trigger} has unknown type`);
        }
    });
};
window.registerKeyboardShortcuts();

// See #361
window.addEventListener("focus", () => {
    window.registerKeyboardShortcuts();
});

window.addEventListener("blur", () => {
    globalShortcut.unregisterAll();
});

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
    if (require("os").platform() === "win32" && e.key === "F4" && e.altKey === true) {
        remote.app.quit();
    }
});

// Fix double-tap zoom on touchscreens
electron.webFrame.setVisualZoomLevelLimits(1, 1);

// Resize terminal with window
window.onresize = () => {
    if (typeof window.currentTerm !== "undefined") {
        if (typeof window.term[window.currentTerm] !== "undefined") {
            window.term[window.currentTerm].fit();
        }
    }
};

// See #413
window.resizeTimeout = null;
let electronWin = remote.getCurrentWindow();
electronWin.on("resize", () => {
    if (settings.keepGeometry === false) return;
    clearTimeout(window.resizeTimeout);
    window.resizeTimeout = setTimeout(() => {
        let win = remote.getCurrentWindow();
        if (win.isFullScreen()) return false;
        if (win.isMaximized()) {
            win.unmaximize();
            win.setFullScreen(true);
            return false;
        }

        let size = win.getSize();

        if (size[0] >= size[1]) {
            win.setSize(size[0], parseInt(size[0] * 9 / 16));
        } else {
            win.setSize(size[1], parseInt(size[1] * 9 / 16));
        }
    }, 100);
});

electronWin.on("leave-full-screen", () => {
    remote.getCurrentWindow().setSize(960, 540);
});
