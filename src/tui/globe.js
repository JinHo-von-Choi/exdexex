// Rotating globe drawn with braille dots (2x4 per cell) or half blocks (1x2 per cell).
// Land points come from the GUI globe; pins mark real locations only.
const path = require("path");
const fs = require("fs");

let LAND = null;
function landPoints() {
    if (!LAND) {
        try {
            LAND = JSON.parse(fs.readFileSync(path.join(__dirname, "globe-points.json"), "utf8"))
                .map(([lat, lon]) => [lat * Math.PI / 180, lon * Math.PI / 180]);
        } catch (e) {
            LAND = [];
        }
    }
    return LAND;
}

const BRAILLE_BITS = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]];

class DotCanvas {
    constructor(cols, rows, mode) {
        this.cols = cols;
        this.rows = rows;
        this.mode = mode;   // "braille" | "blocks"
        this.dx = mode === "braille" ? 2 : 1;
        this.dy = mode === "braille" ? 4 : 2;
        this.width = cols * this.dx;
        this.height = rows * this.dy;
        this.bits = new Uint8Array(cols * rows);
        this.color = new Int32Array(cols * rows).fill(-1);
        this.prio = new Uint8Array(cols * rows);
    }

    dot(x, y, color, prio = 1) {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
        const cx = Math.floor(x / this.dx), cy = Math.floor(y / this.dy);
        const i = cy * this.cols + cx;
        this.bits[i] |= this.mode === "braille" ? BRAILLE_BITS[y % 4][x % 2] : (y % 2 === 0 ? 1 : 2);
        if (prio >= this.prio[i]) { this.prio[i] = prio; this.color[i] = color; }
    }

    // Writes the canvas into the screen at (x, y)
    draw(screen, x, y, bg) {
        for (let r = 0; r < this.rows; r++) {
            for (let c = 0; c < this.cols; c++) {
                const i = r * this.cols + c;
                const b = this.bits[i];
                let ch = " ";
                if (b) {
                    ch = this.mode === "braille" ? String.fromCharCode(0x2800 + b) : (b === 3 ? "█" : b === 1 ? "▀" : "▄");
                }
                screen.set(x + c, y + r, ch, 1, b ? this.color[i] : -1, bg, 0);
            }
        }
    }
}

// Orthographic projection: returns [x, y] in -1..1 or null when on the far side
function project(lat, lon, lon0, lat0) {
    const dl = lon - lon0;
    const cosLat = Math.cos(lat);
    const z = Math.sin(lat0) * Math.sin(lat) + Math.cos(lat0) * cosLat * Math.cos(dl);
    if (z < 0) return null;
    return [cosLat * Math.sin(dl), Math.cos(lat0) * Math.sin(lat) - Math.sin(lat0) * cosLat * Math.cos(dl), z];
}

function toVec(lat, lon) {
    return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

// Points along the great circle from a to b (radians), t = 0..1
function greatCircle(a, b, steps) {
    const va = toVec(a[0], a[1]), vb = toVec(b[0], b[1]);
    const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
    const omega = Math.acos(dot);
    const out = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        let v;
        if (omega < 1e-6) v = va;
        else {
            const s1 = Math.sin((1 - t) * omega) / Math.sin(omega), s2 = Math.sin(t * omega) / Math.sin(omega);
            v = [s1 * va[0] + s2 * vb[0], s1 * va[1] + s2 * vb[1], s1 * va[2] + s2 * vb[2]];
        }
        out.push([Math.asin(Math.max(-1, Math.min(1, v[2]))), Math.atan2(v[1], v[0])]);
    }
    return out;
}

const rad = d => d * Math.PI / 180;

// Renders the globe into `screen` at rect (x, y, cols, rows).
// opts: lon0/lat0 view center in degrees, client/server {latitude, longitude},
// arcProgress 0..1, colors {land, rim, arc, pin, bg}, pulse (bool).
function renderGlobe(screen, x, y, cols, rows, mode, opts) {
    const canvas = new DotCanvas(cols, rows, mode);
    const radius = Math.min(canvas.width, canvas.height) / 2 - 1;
    const cx = canvas.width / 2, cy = canvas.height / 2;
    const lon0 = rad(opts.lon0), lat0 = rad(opts.lat0 === undefined ? 15 : opts.lat0);
    const c = opts.colors;

    // Rim
    const rimSteps = Math.round(radius * 6);
    for (let i = 0; i < rimSteps; i++) {
        const a = i / rimSteps * Math.PI * 2;
        canvas.dot(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, c.rim, 1);
    }
    // Land, brighter towards the center
    for (const [lat, lon] of landPoints()) {
        const p = project(lat, lon, lon0, lat0);
        if (!p) continue;
        canvas.dot(cx + p[0] * radius, cy - p[1] * radius, p[2] > 0.35 ? c.land : c.rim, 2);
    }
    // Route from this server to the client
    const overlays = [];
    if (opts.client && opts.server && opts.arcProgress > 0) {
        const pts = greatCircle([rad(opts.server.latitude), rad(opts.server.longitude)], [rad(opts.client.latitude), rad(opts.client.longitude)], 80);
        const n = Math.round(pts.length * Math.min(1, opts.arcProgress));
        for (let i = 0; i < n; i++) {
            const p = project(pts[i][0], pts[i][1], lon0, lat0);
            if (p) canvas.dot(cx + p[0] * radius, cy - p[1] * radius, c.arc, 3);
        }
    }
    const pin = (loc, ch) => {
        if (!loc) return;
        const p = project(rad(loc.latitude), rad(loc.longitude), lon0, lat0);
        if (!p) return;
        overlays.push([Math.floor((cx + p[0] * radius) / canvas.dx), Math.floor((cy - p[1] * radius) / canvas.dy), ch]);
    };
    // Braille glyphs are single-width everywhere, unlike symbols such as ● or ◆
    const braille = mode === "braille";
    pin(opts.server, braille ? "⠿" : "+");
    if (opts.showClientPin !== false) pin(opts.client, braille ? (opts.pulse ? "⣿" : "⠶") : (opts.pulse ? "@" : "o"));

    canvas.draw(screen, x, y, c.bg);
    for (const [ox, oy, ch] of overlays) {
        if (ox >= 0 && oy >= 0 && ox < cols && oy < rows) screen.set(x + ox, y + oy, ch, 1, c.pin, c.bg, 1);
    }
}

module.exports = { renderGlobe, DotCanvas };
