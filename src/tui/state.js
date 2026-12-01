// Config and state files of the terminal UI. They live in the same folder as the GUI's
// settings ($XDG_CONFIG_HOME/exDEXex, or ~/.config/exDEXex).
const fs = require("fs");
const os = require("os");
const path = require("path");

function configDir() {
    const xdg = process.env.XDG_CONFIG_HOME;
    const base = (xdg && path.isAbsolute(xdg)) ? xdg : path.join(os.homedir(), ".config");
    return path.join(base, "exDEXex");
}

function readJSON(file, fallback) {
    try {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        return (data && typeof data === "object") ? data : fallback;
    } catch (e) {
        return fallback;
    }
}

// Writes through a temporary file and rename, so concurrent sessions never read a
// half-written file. Returns false instead of throwing (e.g. read-only home).
function writeJSONAtomic(file, data) {
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
        fs.renameSync(tmp, file);
        return true;
    } catch (e) {
        return false;
    }
}

const DEFAULT_CONFIG = {
    menuKey: "F12",          // F9-F12
    language: "auto",        // auto (from LC_ALL, LC_MESSAGES or LANG) | en | ko
    glyphs: "auto",          // auto | braille | blocks | ascii
    intro: true,
    osc52: false,            // let programs set the client's clipboard (write only)
    osc52MaxBytes: 100000,
    externalIpLookup: true,  // look up this server's public IP to place it on the globe
    serverLocation: null     // { latitude, longitude, label } overrides the lookup
};

function loadConfig() {
    return Object.assign({}, DEFAULT_CONFIG, readJSON(path.join(configDir(), "tui.json"), {}));
}

function loadState() {
    return readJSON(path.join(configDir(), "tui-state.json"), {});
}

function saveState(state) {
    return writeJSONAtomic(path.join(configDir(), "tui-state.json"), state);
}

// Theme selected in the GUI settings, if any
function guiThemeName() {
    const settings = readJSON(path.join(configDir(), "settings.json"), {});
    return (typeof settings.theme === "string" && /^[\w.-]+$/.test(settings.theme)) ? settings.theme : "tron";
}

module.exports = { configDir, readJSON, writeJSONAtomic, loadConfig, loadState, saveState, guiThemeName };
