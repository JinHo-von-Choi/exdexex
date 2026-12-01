// Layout and panels around the shell.
const { Screen, A } = require("./screen.js");
const { DotCanvas, renderGlobe } = require("./globe.js");
const text = require("./text.js");
const { tr } = text;

const LEFT_W = 26;
const RIGHT_W = 28;

// Where everything goes for a terminal of cols x rows.
// zoom: the shell takes the whole screen (full-screen programs, or chosen in the menu).
function computeLayout(cols, rows, zoom) {
    if (zoom) return { mode: "zoom", shell: { x: 0, y: 0, w: cols, h: rows } };
    if (cols >= 140 && rows >= 34) {
        const center = { x: LEFT_W, y: 0, w: cols - LEFT_W - RIGHT_W, h: rows - 1 };
        return {
            mode: "three",
            left: { x: 0, y: 0, w: LEFT_W, h: rows - 1 },
            right: { x: cols - RIGHT_W, y: 0, w: RIGHT_W, h: rows - 1 },
            center,
            shell: { x: center.x + 1, y: 1, w: center.w - 2, h: center.h - 2 },
            hint: rows - 1
        };
    }
    if (cols >= 104 && rows >= 28) {
        const center = { x: 0, y: 0, w: cols - RIGHT_W, h: rows - 1 };
        return {
            mode: "two",
            right: { x: cols - RIGHT_W, y: 0, w: RIGHT_W, h: rows - 1 },
            center,
            shell: { x: 1, y: 1, w: center.w - 2, h: center.h - 2 },
            hint: rows - 1
        };
    }
    if (rows >= 20) return { mode: "single", shell: { x: 0, y: 0, w: cols, h: rows - 1 }, summary: rows - 1 };
    return { mode: "zoom", shell: { x: 0, y: 0, w: cols, h: rows } };
}

const BOX = {
    unicode: { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" },
    ascii: { tl: "+", tr: "+", bl: "+", br: "+", h: "-", v: "|" }
};

function box(screen, r, title, color, bg, glyphs, titleColor) {
    const b = glyphs === "ascii" ? BOX.ascii : BOX.unicode;
    const st = { fg: color, bg, at: 0 };
    for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
        screen.set(x, r.y, b.h, 1, color, bg, 0);
        screen.set(x, r.y + r.h - 1, b.h, 1, color, bg, 0);
    }
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
        screen.set(r.x, y, b.v, 1, color, bg, 0);
        screen.set(r.x + r.w - 1, y, b.v, 1, color, bg, 0);
    }
    screen.set(r.x, r.y, b.tl, 1, color, bg, 0);
    screen.set(r.x + r.w - 1, r.y, b.tr, 1, color, bg, 0);
    screen.set(r.x, r.y + r.h - 1, b.bl, 1, color, bg, 0);
    screen.set(r.x + r.w - 1, r.y + r.h - 1, b.br, 1, color, bg, 0);
    if (title) screen.text(r.x + 2, r.y, ` ${title} `, { fg: titleColor || color, bg, at: A.BOLD }, r.w - 4);
    return st;
}

// History graph, newest value on the right. values are 0..1.
function graph(screen, x, y, w, h, values, color, bg, glyphs) {
    if (glyphs === "ascii") {
        for (let c = 0; c < w; c++) {
            const v = values[values.length - w + c] || 0;
            const filled = Math.round(v * h);
            for (let r = 0; r < h; r++) screen.set(x + c, y + h - 1 - r, r < filled ? "#" : " ", 1, color, bg, 0);
        }
        return;
    }
    if (glyphs === "blocks") {
        const eighths = " ▁▂▃▄▅▆▇█";
        for (let c = 0; c < w; c++) {
            const v = Math.max(0, Math.min(1, values[values.length - w + c] || 0)) * h * 8;
            for (let r = 0; r < h; r++) {
                const level = Math.max(0, Math.min(8, Math.round(v - r * 8)));
                screen.set(x + c, y + h - 1 - r, eighths[level], 1, color, bg, 0);
            }
        }
        return;
    }
    const canvas = new DotCanvas(w, h, "braille");
    const n = canvas.width;
    for (let i = 0; i < n; i++) {
        const v = Math.max(0, Math.min(1, values[values.length - n + i] || 0));
        const top = canvas.height - 1 - Math.round(v * (canvas.height - 1));
        for (let yy = canvas.height - 1; yy >= top; yy--) canvas.dot(i, yy, color);
    }
    canvas.draw(screen, x, y, bg);
}

// Dot matrix filled in reading order up to `fraction`
function matrix(screen, x, y, w, h, fraction, color, dim, bg, glyphs) {
    if (glyphs === "ascii") {
        const total = w * h, filled = Math.round(fraction * total);
        for (let i = 0; i < total; i++) screen.set(x + i % w, y + Math.floor(i / w), i < filled ? "#" : ".", 1, i < filled ? color : dim, bg, 0);
        return;
    }
    const mode = glyphs === "blocks" ? "blocks" : "braille";
    const full = new DotCanvas(w, h, mode);
    const total = full.width * full.height;
    const filled = Math.round(fraction * total);
    for (let i = 0; i < total; i++) {
        const col = i % full.width, row = Math.floor(i / full.width);
        if ((col + row) % 2 === 0 || i < filled) full.dot(col, row, i < filled ? color : dim, i < filled ? 2 : 1);
    }
    full.draw(screen, x, y, bg);
}

const FONT = {
    "0": ["█▀█", "█ █", "▀▀▀"], "1": ["▀█ ", " █ ", "▀▀▀"], "2": ["▀▀█", "█▀▀", "▀▀▀"], "3": ["▀▀█", " ▀█", "▀▀▀"],
    "4": ["█ █", "▀▀█", "  ▀"], "5": ["█▀▀", "▀▀█", "▀▀▀"], "6": ["█▀▀", "█▀█", "▀▀▀"], "7": ["▀▀█", "  █", "  ▀"],
    "8": ["█▀█", "█▀█", "▀▀▀"], "9": ["█▀█", "▀▀█", "▀▀▀"], ":": [" ", "▀", "▀"], " ": [" ", " ", " "]
};

function bigText(screen, x, y, text, style, glyphs) {
    let cx = x;
    for (const ch of text) {
        const g = FONT[ch] || FONT[" "];
        for (let r = 0; r < 3; r++) {
            const row = glyphs === "ascii" ? g[r].replace(/[█▀▄]/g, "#") : g[r];
            screen.text(cx, y + r, row, style);
        }
        cx += g[0].length + 1;
    }
    return cx - x;
}

function fmtBytes(n) {
    const u = ["B", "K", "M", "G", "T"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)}${u[i]}`;
}

function fmtUptime(s) {
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return `${d}d ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function pad2(n) { return String(n).padStart(2, "0"); }

// Column where the values after a group of labels start: the widest label plus a gap,
// at least `min` so English keeps its usual layout
function labelColumn(labels, min) {
    return Math.max(min, ...labels.map(l => Screen.textWidth(l) + 2));
}

// "TUE DEC 01 2026" in English, "2026년 12월 1일 (화)" in other languages
function dateLine(now) {
    const tr = text.current();
    if (tr.language === "en") return now.toDateString().toUpperCase();
    return new Intl.DateTimeFormat(tr.locale, { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(now);
}

function placeName(loc) {
    if (!loc) return null;
    return "~" + [loc.city, loc.country].filter(Boolean).join(", ");
}

// Left panel: clock, load, CPU, memory, processes. `reveal` (0..1) lets the intro
// switch sections on one after another.
function drawLeft(screen, r, d, t, glyphs, reveal = 1) {
    const bg = t.bg;
    box(screen, r, tr("tui.system"), t.dim, bg, glyphs, t.accent);
    screen.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, { fg: t.fg, bg });
    const x = r.x + 2, w = r.w - 4;
    let y = r.y + 2;
    const label = { fg: t.dim, bg }, value = { fg: t.fg, bg }, strong = { fg: t.accent, bg, at: A.BOLD };
    const sections = 5;
    const show = i => reveal >= (i + 1) / sections - 0.001;

    if (show(0)) {
        const now = new Date();
        const used = bigText(screen, x, y, `${pad2(now.getHours())}:${pad2(now.getMinutes())}`, strong, glyphs);
        screen.text(x + used, y + 2, pad2(now.getSeconds()), value);
        y += 4;
        screen.text(x, y, dateLine(now), label, w);
        y += 2;
        const lc = labelColumn([tr("tui.uptime"), tr("tui.load")], 8);
        screen.text(x, y, tr("tui.uptime"), label); screen.text(x + lc, y, fmtUptime(d.uptime), value, w - lc);
        y++;
        screen.text(x, y, tr("tui.load"), label); screen.text(x + lc, y, d.load.map(v => v.toFixed(1)).join(" "), value, w - lc);
        y += 2;
    } else y += 9;

    if (show(1)) {
        screen.text(x, y, "CPU", strong);
        const pct = `${Math.round(d.cpu.total)}%`;
        screen.text(x + w - pct.length, y, pct, value);
        screen.text(x + 4, y, tr("tui.cores", { n: d.hw.cores }), label, w - 4 - pct.length - 1);
        y++;
        graph(screen, x, y, w, 3, d.cpuHistory, t.accent, bg, glyphs);
        y += 4;
    } else y += 5;

    if (show(2)) {
        const m = d.mem;
        screen.text(x, y, "MEM", strong);
        const txt = `${fmtBytes(m.used)}/${fmtBytes(m.total)}`;
        screen.text(x + w - txt.length, y, txt, value);
        y++;
        matrix(screen, x, y, w, 2, m.total ? m.used / m.total : 0, t.accent, t.faint, bg, glyphs);
        y += 3;
        if (m.swapTotal) {
            screen.text(x, y, "SWAP", label);
            const s = `${fmtBytes(m.swapUsed)}/${fmtBytes(m.swapTotal)}`;
            screen.text(x + w - s.length, y, s, value);
            y += 2;
        }
    } else y += 6;

    if (show(3) && y < r.y + r.h - 3) {
        const top = tr("tui.top");
        const tx = Screen.textWidth(top) + 1;
        screen.text(x, y, top, strong);
        if (d.procCount) screen.text(x + tx, y, tr("tui.tasks", { n: d.procCount }), label, w - tx);
        y++;
        for (const p of d.procs) {
            if (y >= r.y + r.h - 1) break;
            const pct = `${p.cpu.toFixed(1)}%`;
            screen.text(x, y, p.name, value, w - pct.length - 1);
            screen.text(x + w - pct.length, y, pct, p.cpu > 50 ? strong : label);
            y++;
        }
    }
}

// Right panel: network, globe, locations, traffic
function drawRight(screen, r, d, t, glyphs, globe, reveal = 1, compact = null) {
    const bg = t.bg;
    box(screen, r, tr("tui.network"), t.dim, bg, glyphs, t.accent);
    screen.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, { fg: t.fg, bg });
    const x = r.x + 2, w = r.w - 4;
    let y = r.y + 2;
    const label = { fg: t.dim, bg }, value = { fg: t.fg, bg }, strong = { fg: t.accent, bg, at: A.BOLD };
    const n = d.net;

    if (compact) {
        // Two-column layout: the system summary sits on top of the network panel
        const now = new Date();
        screen.text(x, y, `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`, strong);
        screen.text(x + 10, y, `CPU ${Math.round(d.cpu.total)}%`, value, w - 10);
        y++;
        graph(screen, x, y, w, 2, d.cpuHistory, t.accent, bg, glyphs);
        y += 2;
        screen.text(x, y, `MEM ${fmtBytes(d.mem.used)}/${fmtBytes(d.mem.total)}`, value, w);
        y += 2;
    }

    if (reveal > 0.2) {
        const sc = labelColumn([tr("net.online"), tr("net.offline")], 8);
        screen.text(x, y, n.iface ? tr("net.online") : tr("net.offline"), n.iface ? strong : { fg: t.alert, bg, at: A.BOLD });
        screen.text(x + sc, y, n.iface || tr("tui.noRoute"), label, w - sc);
        y++;
        screen.text(x, y, d.publicIp || n.ip4 || "--", value, w);
        y += 2;
    } else y += 3;

    // The globe needs about width/2 rows to be round; extra rows go to the traffic graph
    const footer = 6;
    const avail = Math.max(0, r.y + r.h - 1 - footer - y);
    const globeRows = Math.min(avail, Math.ceil((w + 2) / 2) + 1);
    const graphRows = 1 + Math.min(4, avail - globeRows);
    if (reveal > 0.4 && globeRows >= 6 && glyphs !== "ascii") {
        renderGlobe(screen, x - 1, y, w + 2, globeRows, glyphs === "blocks" ? "blocks" : "braille", Object.assign({}, globe, {
            colors: { land: t.globeLand, rim: t.globeDark, arc: t.accent, pin: t.bright, bg }
        }));
    }
    y += globeRows + 1;

    if (reveal > 0.6) {
        const you = d.clientLocal ? tr("tui.localNetwork") : (placeName(d.clientLoc) || d.clientIp || "--");
        const lc = labelColumn([tr("tui.you"), tr("tui.host")], 6);
        screen.text(x, y, tr("tui.you"), label); screen.text(x + lc, y, you, value, w - lc);
        y++;
        const host = placeName(d.serverLoc) || d.hostname;
        screen.text(x, y, tr("tui.host"), label); screen.text(x + lc, y, host, value, w - lc);
        y += 2;
        screen.text(x, y, "TX", label); screen.text(x + 3, y, `${fmtBytes(n.up)}/s`, value, 9);
        screen.text(x + 13, y, "RX", label); screen.text(x + 16, y, `${fmtBytes(n.down)}/s`, value, w - 16);
        y++;
        graph(screen, x, y, w, Math.max(1, Math.min(graphRows, r.y + r.h - 1 - y)), d.netHistory, t.accent, bg, glyphs);
    }
}

function drawSummary(screen, y, cols, d, t) {
    const bg = t.bg;
    screen.fill(0, y, cols, 1, { fg: t.dim, bg });
    const now = new Date();
    const loc = d.clientLocal ? tr("tui.local") : (placeName(d.clientLoc) || "");
    const text = ` ${pad2(now.getHours())}:${pad2(now.getMinutes())}  CPU ${Math.round(d.cpu.total)}%  MEM ${fmtBytes(d.mem.used)}/${fmtBytes(d.mem.total)}  ${loc}`;
    screen.text(0, y, text, { fg: t.dim, bg }, cols);
}

function drawHint(screen, y, cols, text, t) {
    screen.fill(0, y, cols, 1, { fg: t.faint, bg: t.bg });
    screen.text(1, y, text, { fg: t.dim, bg: t.bg }, cols - 2);
}

module.exports = { computeLayout, box, drawLeft, drawRight, drawSummary, drawHint, graph, bigText, fmtBytes, placeName };
