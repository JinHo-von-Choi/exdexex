// The intro logo as a real image for terminals with an image protocol (kitty graphics,
// iTerm2 inline images, sixel). The block letters of the text logo are rasterized with a
// glow and scanlines; the result is sent once and removed when the frame unfolds.
const zlib = require("zlib");

// Pixels per text cell of the source logo, and room for the glow around it
// (one cell left and right, half a cell above and below)
const CELL_W = 16, CELL_H = 32;
const PAD_X = CELL_W, PAD_Y = CELL_H / 2;

function rasterize(lines, accent) {
    const cols = Math.max(...lines.map(l => [...l].length));
    const W = cols * CELL_W + 2 * PAD_X, H = lines.length * CELL_H + 2 * PAD_Y;
    const mask = new Float32Array(W * H);
    lines.forEach((line, row) => {
        [...line].forEach((ch, col) => {
            let y0 = 0, y1 = 0;
            if (ch === "█") { y0 = 0; y1 = CELL_H; }
            else if (ch === "▀") { y0 = 0; y1 = CELL_H / 2; }
            else if (ch === "▄") { y0 = CELL_H / 2; y1 = CELL_H; }
            else return;
            for (let y = PAD_Y + row * CELL_H + y0; y < PAD_Y + row * CELL_H + y1; y++) {
                for (let x = PAD_X + col * CELL_W + 1; x < PAD_X + (col + 1) * CELL_W - 1; x++) mask[y * W + x] = 1;
            }
        });
    });
    // Glow: two box blur passes of the letter mask
    const blur = (src, r) => {
        const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
        for (let y = 0; y < H; y++) {
            let acc = 0;
            for (let x = -r; x < W; x++) {
                if (x + r < W) acc += src[y * W + x + r];
                if (x - r - 1 >= 0) acc -= src[y * W + x - r - 1];
                if (x >= 0) tmp[y * W + x] = acc / (2 * r + 1);
            }
        }
        for (let x = 0; x < W; x++) {
            let acc = 0;
            for (let y = -r; y < H; y++) {
                if (y + r < H) acc += tmp[(y + r) * W + x];
                if (y - r - 1 >= 0) acc -= tmp[(y - r - 1) * W + x];
                if (y >= 0) out[y * W + x] = acc / (2 * r + 1);
            }
        }
        return out;
    };
    const glow = blur(blur(mask, 7), 7);
    const ar = (accent >> 16) & 255, ag = (accent >> 8) & 255, ab = accent & 255;
    const rgba = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
        const scan = (y % 4 < 2) ? 1 : 0.72;       // scanlines
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            const core = mask[i];
            const g = Math.min(1, glow[i] * 1.6);
            // Letters are near white with an accent tint; the glow is the accent color
            const r = core ? 235 : ar, gg = core ? 250 : ag, b = core ? 250 : ab;
            const a = core ? 1 : g * 0.75;
            rgba[i * 4] = Math.round(r * scan);
            rgba[i * 4 + 1] = Math.round(gg * scan);
            rgba[i * 4 + 2] = Math.round(b * scan);
            rgba[i * 4 + 3] = Math.round(255 * a);
        }
    }
    // Cells the image covers, including the glow border
    return { width: W, height: H, rgba, cols: cols + 2, rows: lines.length + 1 };
}

function png({ width, height, rgba }) {
    const crcTable = (() => {
        const t = new Int32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            t[n] = c;
        }
        return t;
    })();
    const crc = buf => {
        let c = -1;
        for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
        return (c ^ -1) >>> 0;
    };
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
        return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width * 4 + 1)] = 0;
        rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdr),
        chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
        chunk("IEND", Buffer.alloc(0))
    ]);
}

// Sixel with a transparent background, scaled to width x height pixels
function sixel(img, width, height, bg) {
    const levels = 12;                    // palette: shades of the glow plus the letters
    const palette = [];
    const key = new Uint8Array(width * height);   // 0 = transparent
    const br = (bg >> 16) & 255, bgc = (bg >> 8) & 255, bb = bg & 255;
    const lookup = new Map();
    for (let y = 0; y < height; y++) {
        const sy = Math.min(img.height - 1, Math.floor(y * img.height / height));
        for (let x = 0; x < width; x++) {
            const sx = Math.min(img.width - 1, Math.floor(x * img.width / width));
            const i = (sy * img.width + sx) * 4;
            const a = img.rgba[i + 3] / 255;
            if (a < 0.06) continue;
            // Blend onto the theme background, quantized
            const q = Math.min(levels, Math.round(a * levels));
            const r = Math.round(br + (img.rgba[i] - br) * q / levels);
            const g = Math.round(bgc + (img.rgba[i + 1] - bgc) * q / levels);
            const b = Math.round(bb + (img.rgba[i + 2] - bb) * q / levels);
            const k = `${r >> 3},${g >> 3},${b >> 3}`;
            let idx = lookup.get(k);
            if (idx === undefined && palette.length < 255) {
                palette.push([r, g, b]);
                idx = palette.length;
                lookup.set(k, idx);
            }
            key[y * width + x] = idx || palette.length;
        }
    }
    let out = `\x1bP0;1;0q"1;1;${width};${height}`;
    palette.forEach(([r, g, b], i) => {
        out += `#${i + 1};2;${Math.round(r * 100 / 255)};${Math.round(g * 100 / 255)};${Math.round(b * 100 / 255)}`;
    });
    for (let band = 0; band < height; band += 6) {
        const used = new Set();
        for (let y = band; y < Math.min(height, band + 6); y++) for (let x = 0; x < width; x++) if (key[y * width + x]) used.add(key[y * width + x]);
        let first = true;
        for (const c of used) {
            if (!first) out += "$";
            first = false;
            out += `#${c}`;
            let run = 0, prev = -1;
            const flush = () => {
                if (run === 0) return;
                const ch = String.fromCharCode(63 + prev);
                out += run > 3 ? `!${run}${ch}` : ch.repeat(run);
            };
            for (let x = 0; x < width; x++) {
                let bits = 0;
                for (let k = 0; k < 6; k++) {
                    const y = band + k;
                    if (y < height && key[y * width + x] === c) bits |= 1 << k;
                }
                if (bits === prev) run++;
                else { flush(); prev = bits; run = 1; }
            }
            flush();
        }
        out += "-";
    }
    return out + "\x1b\\";
}

const KITTY_ID = 4097;

// Escape sequence that shows the logo at the current cursor position, for the protocol
// the terminal supports (or "" if none fits). The image covers img.cols x img.rows cells:
// one cell more on each side and one row more than the text logo.
function encodeLogo(lines, theme, caps) {
    const img = rasterize(lines, theme.accent);
    const cols = img.cols, rows = img.rows;
    if (caps.kitty) {
        const data = png(img).toString("base64");
        let out = "";
        for (let i = 0; i < data.length; i += 4096) {
            const more = i + 4096 < data.length ? 1 : 0;
            const head = i === 0 ? `a=T,f=100,i=${KITTY_ID},c=${cols},r=${rows},C=1,q=2,m=${more}` : `m=${more}`;
            out += `\x1b_G${head};${data.slice(i, i + 4096)}\x1b\\`;
        }
        return out;
    }
    if (caps.iterm2) {
        const data = png(img).toString("base64");
        return `\x1b]1337;File=inline=1;width=${cols};height=${rows};preserveAspectRatio=0:${data}\x07`;
    }
    if (caps.sixel && caps.cellSize) {
        return sixel(img, cols * caps.cellSize.width, rows * caps.cellSize.height, theme.bg);
    }
    return "";
}

// Removes the logo again (kitty keeps images until deleted; the others are painted over)
function clearLogo(caps) {
    return caps.kitty ? `\x1b_Ga=d,d=I,i=${KITTY_ID},q=2\x1b\\` : "";
}

module.exports = { encodeLogo, clearLogo, rasterize, png, sixel };
