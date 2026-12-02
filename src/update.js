// Checks GitHub for a newer release, downloads the installer that matches how this copy
// was installed, and verifies it against the signed list of the release (release.json).
// Used by the desktop interface (classes/updateChecker.class.js) and by exdexex-tui.
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const signedList = require("./shared/signed-list.js");

const REPO = "JinHo-von-Choi/exdexex";
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const USER_AGENT = "exDEXex-updater";
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 5;

// "0.1.10" > "0.1.9"; a pre-release ("0.2.0-pre") sorts before its release
function compareVersions(a, b) {
    const parse = v => {
        const [core, pre] = String(v).replace(/^v/, "").split("-", 2);
        return { nums: core.split(".").map(n => parseInt(n, 10) || 0), pre: pre || "" };
    };
    const x = parse(a), y = parse(b);
    for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
        const d = (x.nums[i] || 0) - (y.nums[i] || 0);
        if (d !== 0) return Math.sign(d);
    }
    if (x.pre === y.pre) return 0;
    if (!x.pre) return 1;
    if (!y.pre) return -1;
    return x.pre < y.pre ? -1 : 1;
}

// Requests follow HTTPS_PROXY / NO_PROXY (Node's built-in proxy support)
const agent = new https.Agent({ proxyEnv: process.env });

// Where the updater may connect: the release API, release downloads of this repository,
// and the storage hosts GitHub redirects downloads to
const API_PREFIX = `https://api.github.com/repos/${REPO}/releases/`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const DOWNLOAD_HOSTS = ["release-assets.githubusercontent.com", "objects.githubusercontent.com"];

function isAllowedUrl(url) {
    let u;
    try { u = new URL(url); } catch (e) { return false; }
    if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
    return url.startsWith(API_PREFIX) || url.startsWith(DOWNLOAD_PREFIX) || DOWNLOAD_HOSTS.includes(u.hostname);
}

function get(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (!isAllowedUrl(url)) return reject(new Error(`Refusing to download from ${url}`));
        const req = https.get(url, { agent, headers: { "User-Agent": USER_AGENT, "Accept": "application/vnd.github+json, */*" } }, res => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                res.resume();
                if (redirects >= MAX_REDIRECTS) return reject(new Error("Too many redirects"));
                return resolve(get(new URL(res.headers.location, url).toString(), redirects + 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode} from ${new URL(url).host}`));
            }
            resolve(res);
        });
        req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("Connection timed out")));
        req.on("error", reject);
    });
}

// Body of a small download
async function fetchBytes(url, max = 4 * 1024 * 1024) {
    const parts = [];
    let size = 0;
    for await (const chunk of await get(url)) {
        size += chunk.length;
        if (size > max) throw new Error("The answer is too large");
        parts.push(chunk);
    }
    return Buffer.concat(parts);
}

// Latest published release: { version, tag, url, assets: [{ name, size, url }] }
async function fetchLatest() {
    const data = JSON.parse((await fetchBytes(`https://api.github.com/repos/${REPO}/releases/latest`)).toString("utf8"));
    const tag = String(data.tag_name || "");
    if (!/^v?\d+\.\d+\.\d+/.test(tag)) throw new Error(`Unexpected release tag: ${tag}`);
    return {
        version: tag.replace(/^v/, ""),
        tag,
        url: /^https:\/\/github\.com\//.test(String(data.html_url)) ? String(data.html_url) : RELEASES_URL,
        assets: (data.assets || []).map(a => ({
            name: String(a.name),
            size: Number(a.size) || 0,
            url: String(a.browser_download_url)
        }))
    };
}

// Assets of a release that its signed list names, with the size and SHA-256 of the list.
// The list must be signed and made for exactly this release.
function signedAssets(latest, listBytes, signature, keys) {
    const list = signedList.open("release", listBytes, signature, keys);
    if (list.version !== latest.version || list.tag !== latest.tag) throw new Error("The signed list belongs to another release");
    return (Array.isArray(list.files) ? list.files : []).flatMap(f => {
        const asset = latest.assets.find(a => a.name === f.name);
        return asset && /^[0-9a-f]{64}$/.test(f.sha256) && Number.isSafeInteger(f.size)
            ? [{ name: asset.name, url: asset.url, size: f.size, sha256: f.sha256 }] : [];
    });
}

async function fetchSignedAssets(latest) {
    const url = name => (latest.assets.find(a => a.name === name) || {}).url;
    if (!url("release.json") || !url("release.json.sig")) throw new Error(`Release ${latest.tag} is not signed, so it is not installed`);
    const [list, signature] = await Promise.all([fetchBytes(url("release.json")), fetchBytes(url("release.json.sig"), 4096)]);
    return signedAssets(latest, list, signature.toString("latin1"));
}

// How this copy was installed, which decides the file to download and how to apply it:
// "appimage", "deb", "nsis" (Windows installer), "dmg", or null (source checkout or unknown)
function installKind({ platform = process.platform, env = process.env, execPath = process.execPath, packaged = true } = {}) {
    if (!packaged) return null;
    if (platform === "linux") {
        if (env.APPIMAGE) return "appimage";
        if (execPath.startsWith("/opt/exDEXex/") && fs.existsSync("/var/lib/dpkg/info/exdexex.list")) return "deb";
        return null;
    }
    if (platform === "win32") return "nsis";
    if (platform === "darwin") return "dmg";
    return null;
}

const ARCH_NAMES = {
    deb: { x64: "amd64", arm64: "arm64" },
    appimage: { x64: "x86_64", arm64: "arm64" },
    nsis: { x64: "x64" },
    dmg: { x64: "x64", arm64: "x64" }       // only an Intel build is published; Rosetta runs it
};

function pickAsset(assets, kind, arch = process.arch) {
    const a = ARCH_NAMES[kind] && ARCH_NAMES[kind][arch];
    if (!a) return null;
    const pattern = {
        deb: new RegExp(`^exdexex_[\\d.]+_${a}\\.deb$`),
        appimage: new RegExp(`^exDEXex-Linux-${a}\\.AppImage$`),
        nsis: new RegExp(`^exDEXex-Windows-${a}\\.exe$`),
        dmg: new RegExp(`^exDEXex-macOS-${a}\\.dmg$`)
    }[kind];
    return assets.find(x => pattern.test(x.name)) || null;
}

// Compares the running version with the latest release. An older or equal release is never
// offered, and a newer one only with a valid signature.
async function check(currentVersion, opts) {
    const latest = await fetchLatest();
    const kind = installKind(opts);
    const newer = compareVersions(latest.version, currentVersion) > 0;
    const assets = newer ? await fetchSignedAssets(latest) : [];
    return {
        current: currentVersion,
        latest,
        newer,
        kind,
        asset: kind ? pickAsset(assets, kind, opts && opts.arch) : null
    };
}

// Downloads the asset into a new private temporary folder. Rejects when the size or the
// SHA-256 of the signed list does not match. onProgress(receivedBytes, totalBytes)
async function download(asset, onProgress) {
    // Only files of a signed list have a digest
    if (!asset.sha256) throw new Error(`The signed list has no SHA-256 digest for ${asset.name}, so it is not installed`);
    const res = await get(asset.url);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-update-"));
    const file = path.join(dir, path.basename(asset.name));
    const total = Number(res.headers["content-length"]) || asset.size;
    const hash = crypto.createHash("sha256");
    const out = fs.createWriteStream(file, { mode: 0o600 });
    let received = 0;
    try {
        await new Promise((resolve, reject) => {
            res.on("data", chunk => {
                received += chunk.length;
                hash.update(chunk);
                if (onProgress) onProgress(received, total);
            });
            res.on("error", reject);
            out.on("error", reject);
            out.on("finish", resolve);
            res.pipe(out);
        });
        if (asset.size && received !== asset.size) throw new Error(`Download incomplete (${received} of ${asset.size} bytes)`);
        if (hash.digest("hex") !== asset.sha256) throw new Error("Downloaded file does not match the signed list of the release");
    } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
    }
    return file;
}

// Puts a downloaded AppImage in place of the running one. The new file is written next to
// the old one first so the swap is a single rename on the same file system.
function replaceAppImage(downloaded, target) {
    const tmp = `${target}.update`;
    fs.copyFileSync(downloaded, tmp);
    fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, target);
}

module.exports = { REPO, RELEASES_URL, DOWNLOAD_HOSTS, isAllowedUrl, signedAssets, compareVersions, fetchLatest, installKind, pickAsset, check, download, replaceAppImage };
