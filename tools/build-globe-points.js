// Extracts the land points of the GUI globe (src/assets/misc/grid.json, ~1 MB) into the
// small file the terminal UI draws its globe from (src/tui/globe-points.json).
// Run after changing grid.json: node tools/build-globe-points.js
const fs = require("fs");
const path = require("path");

const grid = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "src", "assets", "misc", "grid.json"), "utf8"));
const points = grid.tiles.map(t => [Math.round(t.lat * 10) / 10, Math.round(t.lon * 10) / 10]);
fs.writeFileSync(path.join(__dirname, "..", "src", "tui", "globe-points.json"), JSON.stringify(points));
console.log(`Wrote ${points.length} points`);
