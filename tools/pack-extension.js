// Packs a folder into an extension package and checks it.
//
//   node tools/pack-extension.js <folder> [output file]
const fs = require("fs");
const path = require("path");
const { zip } = require("../src/shared/zip.js");
const { readPackage, MANIFEST } = require("../src/main/extensions/package.js");

const [folder, output] = process.argv.slice(2);
if (!folder) {
    console.error("usage: node tools/pack-extension.js <folder> [output file]");
    process.exit(2);
}
const files = new Map();
const walk = rel => {
    for (const e of fs.readdirSync(path.join(folder, rel), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
        const name = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(name);
        else files.set(name, fs.readFileSync(path.join(folder, name)));
    }
};
walk("");
try {
    const ordered = new Map([[MANIFEST, files.get(MANIFEST) || Buffer.alloc(0)], ...files]);
    const data = zip(ordered);
    const { manifest, permissions } = readPackage(data);
    const file = output || `${manifest.id}-${manifest.version}.exdexext`;
    fs.writeFileSync(file, data);
    console.log(`${file}: ${manifest.name} ${manifest.version}, ${data.length} bytes${permissions.length ? `, permissions: ${permissions.join(", ")}` : ""}`);
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
