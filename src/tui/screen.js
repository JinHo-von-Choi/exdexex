// Double-buffered cell screen. Only cells that changed since the last frame are sent,
// with the shortest cursor moves and without repeating unchanged colors.
//
// Colors: -1 = terminal default, 0..0xFFFFFF = RGB, PALETTE + n = palette index n.
// Attributes: bit flags below.

const PALETTE = 0x1000000;
const A = { BOLD: 1, DIM: 2, ITALIC: 4, UNDERLINE: 8, INVERSE: 16, STRIKE: 32, INVISIBLE: 64 };

// xterm's 256-color palette as RGB
const PALETTE_RGB = (() => {
    const base = [0x000000, 0xcd0000, 0x00cd00, 0xcdcd00, 0x0000ee, 0xcd00cd, 0x00cdcd, 0xe5e5e5,
        0x7f7f7f, 0xff0000, 0x00ff00, 0xffff00, 0x5c5cff, 0xff00ff, 0x00ffff, 0xffffff];
    const out = base.slice();
    const steps = [0, 95, 135, 175, 215, 255];
    for (let r = 0; r < 6; r++) for (let g = 0; g < 6; g++) for (let b = 0; b < 6; b++) {
        out.push((steps[r] << 16) | (steps[g] << 8) | steps[b]);
    }
    for (let i = 0; i < 24; i++) {
        const v = 8 + i * 10;
        out.push((v << 16) | (v << 8) | v);
    }
    return out;
})();

function dist(a, b) {
    const dr = ((a >> 16) & 255) - ((b >> 16) & 255);
    const dg = ((a >> 8) & 255) - ((b >> 8) & 255);
    const db = (a & 255) - (b & 255);
    return dr * dr * 2 + dg * dg * 4 + db * db * 3;
}

const nearestCache = new Map();
function nearestPalette(rgb, count) {
    const key = rgb * 4 + (count === 16 ? 1 : 2);
    let best = nearestCache.get(key);
    if (best !== undefined) return best;
    let bestDist = Infinity;
    best = 0;
    for (let i = 0; i < count; i++) {
        const d = dist(rgb, PALETTE_RGB[i]);
        if (d < bestDist) { bestDist = d; best = i; }
    }
    nearestCache.set(key, best);
    return best;
}

// Display width of one code point (0, 1 or 2 cells)
function charWidth(cp) {
    if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
    if ((cp >= 0x0300 && cp <= 0x036f) || (cp >= 0x1ab0 && cp <= 0x1aff) || (cp >= 0x1dc0 && cp <= 0x1dff) ||
        (cp >= 0x20d0 && cp <= 0x20ff) || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xfe20 && cp <= 0xfe2f) ||
        cp === 0x200b || cp === 0x200c || cp === 0x200d) return 0;
    if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) ||
        (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) ||
        (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1f64f) ||
        (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
    return 1;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Removes control characters so text from other programs cannot inject terminal sequences
function sanitize(text) {
    return String(text).replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

class Screen {
    constructor(cols, rows) {
        this.resize(cols, rows);
    }

    resize(cols, rows) {
        this.cols = Math.max(1, cols);
        this.rows = Math.max(1, rows);
        const n = this.cols * this.rows;
        this.back = { ch: new Array(n).fill(" "), w: new Uint8Array(n).fill(1), fg: new Int32Array(n).fill(-1), bg: new Int32Array(n).fill(-1), at: new Uint8Array(n) };
        this.front = { ch: new Array(n).fill(""), w: new Uint8Array(n).fill(1), fg: new Int32Array(n).fill(-2), bg: new Int32Array(n).fill(-2), at: new Uint8Array(n) };
        this.fullRedraw = true;
    }

    // Forget what the terminal shows; the next frame repaints everything
    invalidate() {
        this.front.ch.fill("");
        this.front.fg.fill(-2);
        this.fullRedraw = true;
    }

    set(x, y, ch, w, fg, bg, at) {
        if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
        if (w === 2 && x === this.cols - 1) { ch = " "; w = 1; }
        const i = y * this.cols + x;
        const b = this.back;
        // Overwriting half of a wide character leaves the other half as a blank
        if (b.w[i] === 2 && w !== 2 && x + 1 < this.cols) { b.ch[i + 1] = " "; b.w[i + 1] = 1; }
        if (b.w[i] === 0 && x > 0 && b.w[i - 1] === 2) { b.ch[i - 1] = " "; b.w[i - 1] = 1; }
        b.ch[i] = ch; b.w[i] = w; b.fg[i] = fg; b.bg[i] = bg; b.at[i] = at;
        if (w === 2) {
            b.ch[i + 1] = ""; b.w[i + 1] = 0; b.fg[i + 1] = fg; b.bg[i + 1] = bg; b.at[i + 1] = at;
        }
    }

    fill(x, y, w, h, style, ch = " ") {
        for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) this.set(xx, yy, ch, 1, style.fg, style.bg, style.at || 0);
        }
    }

    // Draws text clipped to maxWidth cells; returns the number of cells used
    text(x, y, str, style, maxWidth) {
        const limit = (maxWidth === undefined) ? this.cols - x : maxWidth;
        let used = 0;
        for (const { segment } of segmenter.segment(sanitize(str))) {
            const w = charWidth(segment.codePointAt(0));
            if (w === 0) continue;
            if (used + w > limit) break;
            this.set(x + used, y, segment, w, style.fg, style.bg, style.at || 0);
            used += w;
        }
        return used;
    }

    static textWidth(str) {
        let used = 0;
        for (const { segment } of segmenter.segment(sanitize(str))) used += charWidth(segment.codePointAt(0));
        return used;
    }

    // Builds the escape sequences that bring the terminal from the previous frame to this one.
    // colorTier: 3 truecolor, 2 = 256 colors, 1 = 16 colors, 0 = no colors.
    render(colorTier) {
        const { cols, rows, back, front } = this;
        let out = "";
        if (this.fullRedraw) {
            out += "\x1b[0m\x1b[2J";
            this.fullRedraw = false;
        }
        let curX = -1, curY = -1;
        let curFg = -3, curBg = -3, curAt = -1;
        const dirty = new Uint8Array(cols);
        for (let y = 0; y < rows; y++) {
            const row = y * cols;
            let any = false;
            dirty.fill(0);
            for (let x = 0; x < cols; x++) {
                const i = row + x;
                if (back.ch[i] !== front.ch[i] || back.fg[i] !== front.fg[i] || back.bg[i] !== front.bg[i] || back.at[i] !== front.at[i] || back.w[i] !== front.w[i]) {
                    dirty[x] = 1;
                    any = true;
                }
            }
            if (!any) continue;
            // A wide character is always written as a whole
            for (let x = 0; x < cols; x++) {
                if (!dirty[x]) continue;
                const i = row + x;
                if ((back.w[i] === 2 || front.w[i] === 2) && x + 1 < cols) dirty[x + 1] = 1;
                if ((back.w[i] === 0 || front.w[i] === 0) && x > 0 && !dirty[x - 1]) { dirty[x - 1] = 1; x -= 2; }
            }
            for (let x = 0; x < cols; x++) {
                if (!dirty[x]) continue;
                const i = row + x;
                if (back.w[i] === 0) {
                    if (x > 0 && back.w[i - 1] === 2) continue;
                    back.ch[i] = " "; back.w[i] = 1;
                }
                if (curY !== y || curX !== x) {
                    out += (curY === y && x > curX && curX >= 0) ? `\x1b[${x - curX}C` : `\x1b[${y + 1};${x + 1}H`;
                    curX = x; curY = y;
                }
                if (back.fg[i] !== curFg || back.bg[i] !== curBg || back.at[i] !== curAt) {
                    if (back.at[i] !== curAt || curFg === -3) {
                        out += sgr(back.fg[i], back.bg[i], back.at[i], colorTier);
                    } else if (colorTier > 0) {
                        // Same attributes: send only the color that changed
                        const parts = [];
                        if (back.fg[i] !== curFg) parts.push(colorOnly(back.fg[i], false, colorTier));
                        if (back.bg[i] !== curBg) parts.push(colorOnly(back.bg[i], true, colorTier));
                        out += `\x1b[${parts.join(";")}m`;
                    }
                    curFg = back.fg[i]; curBg = back.bg[i]; curAt = back.at[i];
                }
                out += back.ch[i] || " ";
                curX += back.w[i];
                if (back.w[i] === 2) x++;
            }
        }
        // The back buffer becomes what the terminal shows
        front.ch = back.ch.slice();
        front.w.set(back.w); front.fg.set(back.fg); front.bg.set(back.bg); front.at.set(back.at);
        if (out) out += "\x1b[0m";
        return out;
    }
}

function colorCode(color, isBg, tier) {
    if (color < 0 || tier === 0) return "";
    if (color >= PALETTE) {
        const n = color - PALETTE;
        if (n < 16) return `;${(isBg ? 40 : 30) + (n & 7) + (n >= 8 ? 60 : 0)}`;
        if (tier >= 2) return `;${isBg ? 48 : 38};5;${n}`;
        return colorCode(PALETTE + nearestPalette(PALETTE_RGB[n], 16), isBg, tier);
    }
    if (tier === 3) return `;${isBg ? 48 : 38};2;${(color >> 16) & 255};${(color >> 8) & 255};${color & 255}`;
    if (tier === 2) return `;${isBg ? 48 : 38};5;${nearestPalette(color, 256)}`;
    return colorCode(PALETTE + nearestPalette(color, 16), isBg, tier);
}

// Color as its own SGR parameter, "39"/"49" for the terminal default
function colorOnly(color, isBg, tier) {
    const code = colorCode(color, isBg, tier);
    return code ? code.slice(1) : (isBg ? "49" : "39");
}

function sgr(fg, bg, at, tier) {
    let s = "\x1b[0";
    if (at & A.BOLD) s += ";1";
    if (at & A.DIM) s += ";2";
    if (at & A.ITALIC) s += ";3";
    if (at & A.UNDERLINE) s += ";4";
    if (at & A.INVERSE) s += ";7";
    if (at & A.INVISIBLE) s += ";8";
    if (at & A.STRIKE) s += ";9";
    return s + colorCode(fg, false, tier) + colorCode(bg, true, tier) + "m";
}

module.exports = { Screen, A, PALETTE, charWidth, sanitize };
