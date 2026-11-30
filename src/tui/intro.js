// Login intro. "full" (about 1.6s): boot lines with real values, the logo with one
// glitch, the logo frame unfolding into the shell frame, then the panels switching on.
// "lock" (about 0.45s): only the frame and the panels. Any key ends it at once.
const { A } = require("./screen.js");
const { box, fmtBytes, placeName } = require("./hud.js");

// "exDEXex" in block letters: lower-case letters are one row shorter
const LETTERS = {
    e: ["    ", "▄██▄", "█▄▄█", "█   ", " ▀▀▀"],
    x: ["    ", "█  █", " ██ ", " ██ ", "█  █"],
    D: ["████ ", "█   █", "█   █", "█   █", "████ "],
    E: ["█████", "█    ", "████ ", "█    ", "█████"],
    X: ["█   █", " █ █ ", "  █  ", " █ █ ", "█   █"]
};
const LOGO = [0, 1, 2, 3, 4].map(row => [..."exDEXex"].map(ch => LETTERS[ch][row]).join(" "));
const LOGO_W = Math.max(...LOGO.map(l => l.length));

const DURATION = { full: 1600, lock: 450 };

function ease(p) {
    p = Math.max(0, Math.min(1, p));
    return 1 - Math.pow(1 - p, 3);
}

function lerpRect(a, b, p) {
    const l = (u, v) => Math.round(u + (v - u) * p);
    return { x: l(a.x, b.x), y: l(a.y, b.y), w: l(a.w, b.w), h: l(a.h, b.h) };
}

class Intro {
    constructor(kind) {
        this.kind = kind;
        this.start = Date.now();
        this.duration = DURATION[kind] || 0;
    }

    elapsed() {
        return Date.now() - this.start;
    }

    done() {
        return this.elapsed() >= this.duration;
    }

    // Time after which keys go to the shell anyway (the prompt is shown)
    shellVisible() {
        const t = this.elapsed();
        return this.kind === "full" ? t >= 1000 : t >= 200;
    }

    // Draws the intro frame. `app` provides layout, theme, data and the normal drawing.
    // Returns { panels: 0..1 reveal, arc: 0..1 } once the normal layout takes over.
    draw(screen, app) {
        const t = this.elapsed();
        const th = app.decorTheme;
        const { cols, rows } = screen;
        const layout = app.layout;
        const center = layout.center || layout.shell;
        const bg = th.bg;
        const glyphs = app.caps.glyphs;
        const full = this.kind === "full";
        const frameStart = full ? 800 : 0, frameEnd = full ? 1200 : 250, panelsEnd = this.duration;

        if (full && t < 400) {
            screen.fill(0, 0, cols, rows, { fg: th.fg, bg });
            const lines = this.bootLines(app);
            const shown = Math.min(lines.length, Math.floor(t / 70) + 1);
            const x = Math.max(1, Math.floor((cols - 60) / 2)), y0 = Math.max(0, Math.floor(rows / 2) - 3);
            for (let i = 0; i < shown; i++) {
                screen.text(x, y0 + i, "[  OK  ]", { fg: th.accent, bg, at: A.BOLD });
                screen.text(x + 9, y0 + i, lines[i], { fg: th.fg, bg }, cols - x - 10);
            }
            return null;
        }

        if (full && t < frameStart) {
            screen.fill(0, 0, cols, rows, { fg: th.fg, bg });
            this.drawLogo(screen, th, glyphs, t >= 550 && t < 650 ? (Math.floor(t / 40) % 2 ? 2 : -2) : 0);
            return null;
        }

        if (t < frameEnd) {
            const p = ease((t - frameStart) / (frameEnd - frameStart));
            screen.fill(0, 0, cols, rows, { fg: th.fg, bg });
            const lw = Math.min(cols, LOGO_W + 4), lh = LOGO.length + 2;
            const from = { x: Math.floor((cols - lw) / 2), y: Math.floor((rows - lh) / 2), w: lw, h: lh };
            const r = lerpRect(from, center, p);
            if (layout.mode !== "single" && layout.mode !== "zoom") box(screen, r, p > 0.7 ? app.title() : "", th.accent, bg, glyphs, th.bright);
            if (p > 0.6) app.drawShell(screen);
            const msg = `ACCESS GRANTED // ${app.userHost()}`;
            if (p < 0.9) screen.text(Math.floor((cols - msg.length) / 2), r.y + Math.floor(r.h / 2), msg, { fg: th.bright, bg, at: A.BOLD });
            return null;
        }

        return {
            panels: ease((t - frameEnd) / (panelsEnd - frameEnd)),
            arc: Math.max(0, Math.min(1, (t - frameEnd - 150) / 250))
        };
    }

    drawLogo(screen, th, glyphs, shift) {
        const x0 = Math.floor((screen.cols - LOGO_W) / 2), y0 = Math.floor((screen.rows - LOGO.length) / 2);
        LOGO.forEach((line, i) => {
            const text = glyphs === "ascii" ? line.replace(/[█▀▄]/g, "#") : line;
            // The glitch moves the upper and lower halves apart for a moment
            const dx = shift === 0 ? 0 : (i < 2 ? shift : -shift);
            screen.text(x0 + dx, y0 + i, text, { fg: th.accent, bg: th.bg, at: A.BOLD });
        });
    }

    bootLines(app) {
        const hw = app.data.hw;
        const d = app.data;
        const lines = [
            `kernel   ${hw.kernel}`,
            `cpu      ${hw.model} x${hw.cores}`,
            `memory   ${fmtBytes(hw.memTotal)}`
        ];
        if (hw.disk) lines.push(`disk     ${fmtBytes(hw.disk.total)}, ${fmtBytes(hw.disk.free)} free`);
        const from = d.clientIp ? `${d.clientIp}${d.clientLoc ? "  " + placeName(d.clientLoc) : d.clientLocal ? "  local network" : ""}` : "local";
        lines.push(`link     ${from} -> ${hw.hostname}`);
        return lines;
    }
}

module.exports = { Intro, DURATION };
