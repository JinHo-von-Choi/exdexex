// Builds the signed index of a catalog from a folder of extension packages. Run by the
// maintainer (or a team), on the computer that holds the private key.
//
//   node tools/build-catalog.js <folder with .exdexext files> <private key> [options]
//     --base-url <url>      where the packages can be downloaded (default: relative, for a
//                           team folder)
//     --revoke <id>[@version]=<reason>    withdraw a package (may be repeated)
//
// Writes index.json and index.json.sig into the folder. The serial number goes up by one, and
// packages withdrawn before stay withdrawn.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { sign } = require("../src/shared/signed-list.js");
const { readPackage, compareVersions } = require("../src/main/extensions/package.js");

const args = process.argv.slice(2);
const options = { revoke: [] };
const rest = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === "--base-url") options.baseUrl = args[++i].replace(/\/$/, "");
    else if (args[i] === "--revoke") options.revoke.push(args[++i]);
    else rest.push(args[i]);
}
const [folder, keyFile] = rest;
if (!folder || !keyFile) {
    console.error("usage: node tools/build-catalog.js <folder> <private key> [--base-url url] [--revoke id[@version]=reason]");
    process.exit(2);
}

const indexFile = path.join(folder, "index.json");
const old = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, "utf8")) : { serial: 0, revoked: [] };
const newest = new Map();
for (const name of fs.readdirSync(folder).filter(f => f.endsWith(".exdexext")).sort()) {
    const data = fs.readFileSync(path.join(folder, name));
    const { manifest, content, permissions } = readPackage(data);
    const entry = {
        id: manifest.id, version: manifest.version, name: manifest.name, publisher: manifest.publisher,
        description: manifest.description, license: manifest.license, minApp: manifest.minApp,
        contents: Object.keys(content).filter(k => content[k].length), permissions,
        sha256: crypto.createHash("sha256").update(data).digest("hex"), size: data.length,
        url: options.baseUrl ? `${options.baseUrl}/${encodeURIComponent(name)}` : name
    };
    const other = newest.get(entry.id);
    if (!other || compareVersions(entry.version, other.version) > 0) newest.set(entry.id, entry);
}
const revoked = old.revoked.slice();
for (const r of options.revoke) {
    const m = /^([^@=]+)(?:@([^=]+))?=(.+)$/.exec(r);
    if (!m) throw new Error(`--revoke ${r}: expected id[@version]=reason`);
    revoked.push({ id: m[1], versions: m[2] ? [m[2]] : null, reason: m[3] });
}
const index = { serial: old.serial + 1, packages: [...newest.values()], revoked };
const data = Buffer.from(JSON.stringify(index, null, 2) + "\n");
fs.writeFileSync(indexFile, data);
fs.writeFileSync(`${indexFile}.sig`, sign("catalog", data, fs.readFileSync(keyFile)));
console.log(`Catalog ${index.serial}: ${index.packages.map(p => `${p.id} ${p.version}`).join(", ") || "no packages"}`);
