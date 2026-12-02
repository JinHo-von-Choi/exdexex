// Signs a draft release and publishes it. Run by the maintainer, on the computer that holds
// the private key; the key is never stored on GitHub.
//
//   node tools/sign-release.js v1.2.3 <private key file> [--publish]
//
// 1. downloads every installer of the draft,
// 2. writes release.json (version, tag, name, size and SHA-256 of each file) and its signature,
// 3. uploads both, and with --publish makes the draft the latest release.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { sign, open } = require("../src/shared/signed-list.js");
const { REPO } = require("../src/update.js");

const [tag, keyFile] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const publish = process.argv.includes("--publish");
if (!/^v\d+\.\d+\.\d+$/.test(tag || "") || !keyFile) {
    console.error("usage: node tools/sign-release.js v1.2.3 <private key file> [--publish]");
    process.exit(2);
}
const version = tag.slice(1);
const pkg = require("../src/package.json").version;
if (pkg !== version) throw new Error(`src/package.json has version ${pkg}, not ${version}`);

const gh = (...args) => execFileSync("gh", [...args, "--repo", REPO], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-sign-"));
try {
    const info = JSON.parse(gh("release", "view", tag, "--json", "assets,isDraft,tagName"));
    if (!info.isDraft) throw new Error(`${tag} is already published`);
    gh("release", "download", tag, "--dir", dir, "--pattern", "*.deb", "--pattern", "*.AppImage", "--pattern", "*.exe", "--pattern", "*.dmg");
    const files = fs.readdirSync(dir).sort().map(name => {
        const data = fs.readFileSync(path.join(dir, name));
        return { name, size: data.length, sha256: crypto.createHash("sha256").update(data).digest("hex") };
    });
    if (!files.length) throw new Error("The draft has no installers");
    for (const f of files) {
        const asset = info.assets.find(a => a.name === f.name);
        if (!asset || asset.size !== f.size) throw new Error(`${f.name} was not downloaded completely`);
    }
    const list = Buffer.from(JSON.stringify({ version, tag, files }, null, 2) + "\n");
    const signature = sign("release", list, fs.readFileSync(keyFile));
    open("release", list, signature);   // the app must accept it
    fs.writeFileSync(path.join(dir, "release.json"), list);
    fs.writeFileSync(path.join(dir, "release.json.sig"), signature);
    gh("release", "upload", tag, path.join(dir, "release.json"), path.join(dir, "release.json.sig"), "--clobber");
    if (publish) gh("release", "edit", tag, "--draft=false", "--latest");
    console.log(`${publish ? "Published" : "Signed"} ${tag}:`);
    files.forEach(f => console.log(`  ${f.sha256}  ${f.name}`));
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
