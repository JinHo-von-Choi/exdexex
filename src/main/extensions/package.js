// Extension packages (.exdexext): what a package may contain, checked before anything of it
// is used. See docs/extensions.md for the format.
//
// Packages without widgets hold data only. Themes set listed colors and fonts and nothing
// else, snippets never run by themselves, and keyboard keys send one key each.
const { unzip, isSafePath } = require("../../shared/zip.js");

const MANIFEST = "exdexex-extension.json";
const DATA_FILES = /\.(json|woff2|png|jpg|webp|md|txt)$|^LICENSE$/;
const WIDGET_FILES = /\.(js|css|html|svg|json|woff2|png|jpg|webp)$/;
const MAX_JSON = 512 * 1024;

const WIDGET_PERMISSIONS = ["hud.cpu", "hud.memory", "hud.network", "hud.processes", "session.info", "commands.recent", "notify"];

const fail = text => { throw new Error(text); };
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
// A line of text without control characters
const line = (v, max, name) => {
    if (typeof v !== "string" || !v.trim() || v.length > max || /[\x00-\x1f\x7f-\x9f]/.test(v)) fail(`"${name}" is not valid`);
    return v.trim();
};
const onlyKeys = (obj, keys, where) => {
    for (const k of Object.keys(obj)) if (!keys.includes(k)) fail(`${where}: "${k}" is not allowed`);
};

function parseJson(data, name) {
    if (data.length > MAX_JSON) fail(`${name} is too large`);
    try { return JSON.parse(data.toString("utf8")); } catch (e) { return fail(`${name} is not valid JSON`); }
}

// ---- Themes ----

const COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+\s*(,\s*[\d.]+%?\s*){2,3}\)|[a-zA-Z]{3,20})$/;
const FONT = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,60}$/;
const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
const cap = s => s[0].toUpperCase() + s.slice(1);
const COLOR_NAMES = ["black", "light_black", "grey", ...ANSI.slice(1), ...ANSI.map(c => `bright${cap(c)}`), ...ANSI.map(c => `light${cap(c)}`)];
const TERMINAL = {
    fontFamily: v => FONT.test(v),
    cursorStyle: v => ["block", "underline", "bar"].includes(v),
    cursorBlink: v => typeof v === "boolean",
    allowTransparency: v => typeof v === "boolean",
    fontSize: v => Number.isFinite(v) && v >= 6 && v <= 60,
    fontWeight: v => /^(normal|bold|[1-9]00)$/.test(String(v)),
    fontWeightBold: v => /^(normal|bold|[1-9]00)$/.test(String(v)),
    letterSpacing: v => Number.isFinite(v) && Math.abs(v) <= 10,
    lineHeight: v => Number.isFinite(v) && v >= 1 && v <= 3,
    foreground: v => COLOR.test(v),
    background: v => COLOR.test(v),
    cursor: v => COLOR.test(v),
    cursorAccent: v => COLOR.test(v),
    selection: v => COLOR.test(v),
    selectionBackground: v => COLOR.test(v),
    colorFilter: v => Array.isArray(v) && v.length <= 10 && v.every(s => typeof s === "string" && /^[a-z]{3,10}\(-?[\d.]*\)$/.test(s))
};

function checkTheme(t, name = "theme") {
    if (!isObject(t)) fail(`${name} is not a theme`);
    if ("injectCSS" in t) fail(`${name} has custom CSS (injectCSS), which shared themes may not have`);
    onlyKeys(t, ["colors", "cssvars", "terminal", "globe"], name);
    for (const part of ["colors", "cssvars", "terminal", "globe"]) if (!isObject(t[part])) fail(`${name}: "${part}" is missing`);
    for (const [k, v] of Object.entries(t.colors)) {
        if (["r", "g", "b"].includes(k)) {
            if (!Number.isInteger(v) || v < 0 || v > 255) fail(`${name}: colors.${k} must be 0 to 255`);
        } else if (!COLOR_NAMES.includes(k) || typeof v !== "string" || !COLOR.test(v)) {
            fail(`${name}: colors.${k} is not valid`);
        }
    }
    for (const k of ["r", "g", "b", "black", "light_black", "grey"]) if (!(k in t.colors)) fail(`${name}: colors.${k} is missing`);
    onlyKeys(t.cssvars, ["font_main", "font_main_light"], name);
    for (const k of ["font_main", "font_main_light"]) if (typeof t.cssvars[k] !== "string" || !FONT.test(t.cssvars[k])) fail(`${name}: cssvars.${k} is not a font name`);
    for (const [k, v] of Object.entries(t.terminal)) if (!Object.hasOwn(TERMINAL, k) || !TERMINAL[k](v)) fail(`${name}: terminal.${k} is not valid`);
    for (const k of ["fontFamily", "foreground", "background"]) if (!(k in t.terminal)) fail(`${name}: terminal.${k} is missing`);
    onlyKeys(t.globe, ["base", "marker", "pin", "satellite"], name);
    for (const k of ["base", "marker", "pin", "satellite"]) if (typeof t.globe[k] !== "string" || !COLOR.test(t.globe[k])) fail(`${name}: globe.${k} is not valid`);
    return t;
}

const fontFile = name => `${name.toLowerCase().replace(/ /g, "_")}.woff2`;
const themeFonts = t => [...new Set([t.cssvars.font_main, t.cssvars.font_main_light, t.terminal.fontFamily])];

// ---- Keyboards ----

// A key sends one key press: an escape sequence, one character, or one of the layout commands
function isKeyCommand(v) {
    if (/^ESCAPED\|-- [A-Z_]{2,20}(: (ON|OFF|LEFT|RIGHT))?$/.test(v)) return true;
    if (/^[\x00-\x1f\x7f]$/.test(v)) return true;
    const rest = v.replace(/^(~~~CTRLSEQ\d{1,2}~~~|\x1b)/, "");
    return rest.length <= 6 && !/[\x00-\x1f\x7f]|~~~/.test(rest) && (rest === v ? [...v].length <= 4 : true);
}

function checkKeyboard(k, name = "keyboard") {
    if (!isObject(k)) fail(`${name} is not a keyboard`);
    const rows = Object.keys(k);
    if (rows.length > 12) fail(`${name} has too many rows`);
    for (const row of rows) {
        if (!/^[a-z_0-9]{1,30}$/.test(row) || !Array.isArray(k[row]) || k[row].length > 40) fail(`${name}: row "${row.slice(0, 30)}" is not valid`);
        for (const key of k[row]) {
            if (!isObject(key) || typeof key.name !== "string" || typeof key.cmd !== "string") fail(`${name}: a key of row "${row}" is not valid`);
            for (const [p, v] of Object.entries(key)) {
                const ok = /^([a-z]+_)?name$/.test(p) ? typeof v === "string" && v.length <= 40 : /^([a-z]+_)?cmd$/.test(p) && typeof v === "string" && isKeyCommand(v);
                if (!ok) fail(`${name}: "${p.slice(0, 30)}" of a key in row "${row}" is not valid`);
            }
        }
    }
    return k;
}

// ---- Snippets and runbooks ----

const COMMAND = v => typeof v === "string" && v.trim() && v.length <= 4000 && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(v);
const tags = v => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > 20) fail("tags are not valid");
    return v.map(t => line(t, 30, "tag"));
};

// Shared snippets never press Enter by themselves
function checkSnippets(list, name = "snippets") {
    if (!Array.isArray(list) || list.length > 200) fail(`${name} is not a list of snippets`);
    return list.map(s => {
        if (!isObject(s) || !COMMAND(s.command)) fail(`${name}: a snippet has no valid command`);
        return { name: line(s.name || s.command.split("\n")[0].slice(0, 80), 80, "name"), command: s.command, tags: tags(s.tags), autoEnter: false };
    });
}

function checkRunbook(r, name = "runbook") {
    if (!isObject(r)) fail(`${name} is not a runbook`);
    onlyKeys(r, ["name", "description", "tags", "inputs", "steps"], name);
    const inputs = r.inputs === undefined ? [] : r.inputs;
    if (!Array.isArray(inputs) || inputs.length > 20) fail(`${name}: inputs are not valid`);
    if (!Array.isArray(r.steps) || !r.steps.length || r.steps.length > 50) fail(`${name} needs 1 to 50 steps`);
    return {
        name: line(r.name, 80, "name"),
        description: r.description === undefined ? "" : line(r.description, 300, "description"),
        tags: tags(r.tags),
        inputs: inputs.map(i => {
            if (!isObject(i) || !/^[\w.-]{1,40}$/.test(i.name)) fail(`${name}: an input has no valid name`);
            return { name: i.name, label: i.label === undefined ? i.name : line(i.label, 80, "label") };
        }),
        steps: r.steps.map(s => {
            if (!isObject(s) || !COMMAND(s.command)) fail(`${name}: a step has no valid command`);
            return { description: line(s.description, 300, "description"), command: s.command };
        })
    };
}

// ---- Package ----

const LISTS = ["themes", "keyboards", "snippets", "runbooks", "widgets", "fonts"];
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

function compareVersions(a, b) {
    const x = a.split(".").map(Number), y = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return Math.sign(x[i] - y[i]);
    return 0;
}

function checkManifest(m, appVersion) {
    if (!isObject(m)) fail(`${MANIFEST} is not valid`);
    onlyKeys(m, ["id", "name", "version", "publisher", "description", "license", "engines", "contributes"], MANIFEST);
    if (typeof m.id !== "string" || m.id.length > 80 || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(m.id)) fail("The id is not valid (example: com.example.my-theme)");
    if (typeof m.version !== "string" || !VERSION.test(m.version)) fail("The version is not valid (example: 1.0.0)");
    const manifest = {
        id: m.id, version: m.version,
        name: line(m.name, 80, "name"),
        publisher: line(m.publisher, 80, "publisher"),
        description: m.description === undefined ? "" : line(m.description, 300, "description"),
        license: line(m.license, 60, "license"),
        minApp: null,
        contributes: {}
    };
    if (m.engines !== undefined) {
        const need = isObject(m.engines) && /^>=(\d+\.\d+\.\d+)$/.exec(String(m.engines.exdexex));
        if (!need) fail("\"engines\" is not valid (example: {\"exdexex\": \">=0.10.0\"})");
        manifest.minApp = need[1];
        if (appVersion && compareVersions(appVersion.split("-")[0], need[1]) < 0) fail(`It needs exDEXex ${need[1]} or later`);
    }
    if (!isObject(m.contributes)) fail("\"contributes\" is missing");
    onlyKeys(m.contributes, LISTS, "contributes");
    for (const k of LISTS) {
        const list = m.contributes[k] === undefined ? [] : m.contributes[k];
        if (!Array.isArray(list) || list.length > 50) fail(`contributes.${k} is not valid`);
        manifest.contributes[k] = list;
    }
    return manifest;
}

// Reads a package. Returns { manifest, files (Map), content: { themes, keyboards, snippets,
// runbooks, widgets } }, or throws an Error that says what is wrong.
function readPackage(buf, appVersion) {
    return checkFiles(unzip(buf), appVersion);
}

function checkFiles(files, appVersion) {
    if (!files.has(MANIFEST)) fail(`${MANIFEST} is missing`);
    const manifest = checkManifest(parseJson(files.get(MANIFEST), MANIFEST), appVersion);
    const c = manifest.contributes;
    const file = name => {
        if (typeof name !== "string" || !isSafePath(name) || !files.has(name)) fail(`The file "${String(name).slice(0, 80)}" is missing`);
        return files.get(name);
    };
    const named = (list, kind) => list.map(e => {
        if (!isObject(e)) fail(`contributes.${kind} is not valid`);
        const name = line(e.name, 60, "name");
        if (!/^[\w -]+$/.test(name)) fail(`The name "${name}" may only have letters, digits, spaces, "-" and "_"`);
        return { name, data: parseJson(file(e.file), e.file) };
    });

    for (const [name, data] of files) {
        const inWidget = c.widgets.length && name.startsWith("widgets/");
        if (!(inWidget ? WIDGET_FILES : DATA_FILES).test(name)) fail(`The file ${name} is not allowed in this package`);
        if (name.endsWith(".woff2") && data.toString("latin1", 0, 4) !== "wOF2") fail(`${name} is not a woff2 font`);
    }
    const content = {
        themes: named(c.themes, "themes").map(t => ({ name: t.name, theme: checkTheme(t.data, t.name) })),
        keyboards: named(c.keyboards, "keyboards").map(k => ({ name: k.name, keyboard: checkKeyboard(k.data, k.name) })),
        snippets: c.snippets.flatMap(name => checkSnippets(parseJson(file(name), name), name)),
        runbooks: c.runbooks.map(name => checkRunbook(parseJson(file(name), name), name)),
        widgets: c.widgets.map(w => {
            if (!isObject(w) || !/^[a-z0-9-]{1,40}$/.test(w.id)) fail("A widget has no valid id");
            onlyKeys(w, ["id", "name", "entry", "permissions"], `widget ${w.id}`);
            if (typeof w.entry !== "string" || !w.entry.startsWith("widgets/") || !w.entry.endsWith(".html")) fail(`Widget ${w.id}: "entry" must be an .html file in widgets/`);
            file(w.entry);
            const permissions = w.permissions === undefined ? [] : w.permissions;
            if (!Array.isArray(permissions)) fail(`Widget ${w.id}: "permissions" is not valid`);
            for (const p of permissions) if (!WIDGET_PERMISSIONS.includes(p)) fail(`Widget ${w.id}: the permission "${String(p).slice(0, 40)}" does not exist`);
            return { id: w.id, name: line(w.name, 60, "name"), entry: w.entry, permissions: [...new Set(permissions)] };
        })
    };
    for (const name of c.fonts) if (!/^fonts\/[^/]+\.woff2$/.test(String(name)) || !files.has(name)) fail(`The font "${String(name).slice(0, 80)}" is missing`);
    const unique = (list, kind) => { if (new Set(list).size !== list.length) fail(`contributes.${kind} has the same name twice`); };
    unique(content.themes.map(t => t.name), "themes");
    unique(content.keyboards.map(t => t.name), "keyboards");
    unique(content.widgets.map(t => t.id), "widgets");
    if (!Object.values(content).some(l => l.length)) fail("The package contributes nothing");
    return { manifest, files, content, permissions: [...new Set(content.widgets.flatMap(w => w.permissions))].sort() };
}

module.exports = { MANIFEST, WIDGET_PERMISSIONS, readPackage, checkFiles, checkTheme, checkKeyboard, checkSnippets, checkRunbook, compareVersions, fontFile, themeFonts };
