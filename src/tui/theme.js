// Theme colors for the terminal UI, read from the same theme files as the GUI.
const fs = require("fs");
const path = require("path");
const { configDir, readJSON, guiThemeName } = require("./state.js");

function hexToInt(hex, fallback) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    return m ? parseInt(m[1], 16) : fallback;
}

function scale(color, factor) {
    const r = Math.min(255, Math.round(((color >> 16) & 255) * factor));
    const g = Math.min(255, Math.round(((color >> 8) & 255) * factor));
    const b = Math.min(255, Math.round((color & 255) * factor));
    return (r << 16) | (g << 8) | b;
}

function mix(a, b, t) {
    const ch = s => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
    return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function loadTheme(name) {
    name = name || guiThemeName();
    const candidates = [
        path.join(configDir(), "themes", `${name}.json`),
        path.join(__dirname, "..", "assets", "themes", `${name}.json`),
        path.join(__dirname, "..", "assets", "themes", "tron.json")
    ];
    let data = null;
    for (const file of candidates) {
        if (fs.existsSync(file)) {
            data = readJSON(file, null);
            if (data) break;
        }
    }
    data = data || {};
    const colors = data.colors || {};
    const accent = (typeof colors.r === "number") ? ((colors.r << 16) | (colors.g << 8) | colors.b) : 0xaacfd1;
    const terminal = data.terminal || {};
    const bg = hexToInt(terminal.background, hexToInt(colors.light_black, 0x05080d));
    const fg = hexToInt(terminal.foreground, accent);
    return {
        name,
        fg,
        bg,
        accent,
        dim: mix(accent, bg, 0.55),
        faint: mix(accent, bg, 0.78),
        bright: scale(accent, 1.25) | 0,
        alert: 0xff5f5f,
        globeLand: mix(accent, bg, 0.35),
        globeDark: mix(accent, bg, 0.82)
    };
}

module.exports = { loadTheme };
