// The list of shared packages: a signed index in the exdexex-catalog repository. The index
// has a serial number that only grows, so an old index cannot be played back, and the list
// of packages that were withdrawn.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const signedList = require("../../shared/signed-list.js");
const { bytes } = require("../../shared/fetch.js");
const { DOWNLOAD_HOSTS } = require("../../update.js");
const { compareVersions } = require("./package.js");

const REPO = "JinHo-von-Choi/exdexex-catalog";
const INDEX_URL = `https://raw.githubusercontent.com/${REPO}/main/index.json`;
const FILE_PREFIX = `https://github.com/${REPO}/releases/download/`;
const MAX_INDEX = 4 * 1024 * 1024;
const MAX_PACKAGE = 8 * 1024 * 1024;

class Catalog {
    // testIndex: address of a local index, for tests from the source tree only
    constructor({ testIndex = null, keys } = {}) {
        this.indexUrl = testIndex || INDEX_URL;
        this.test = testIndex ? new URL(testIndex).origin : null;
        this.keys = keys;
    }

    _allowed(url) {
        let u;
        try { u = new URL(url); } catch (e) { return false; }
        if (this.test) return u.origin === this.test;
        if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
        return url === this.indexUrl || url === `${this.indexUrl}.sig` || url.startsWith(FILE_PREFIX) || DOWNLOAD_HOSTS.includes(u.hostname);
    }

    // minSerial: serial of the last index that was accepted
    async fetchIndex(minSerial = 0) {
        const allowed = url => this._allowed(url);
        const [data, signature] = await Promise.all([bytes(this.indexUrl, allowed, MAX_INDEX), bytes(`${this.indexUrl}.sig`, allowed, 4096)]);
        return openIndex(data, signature.toString("latin1"), minSerial, this.keys);
    }

    // The package file of an index entry; its SHA-256 is the one of the signed index
    async fetchPackage(entry) {
        const data = await bytes(entry.url, url => this._allowed(url), Math.min(entry.size, MAX_PACKAGE));
        return checked(data, entry);
    }
}

// A team's catalog: a folder on this computer (for example a clone of a private repository)
// with index.json, its signature by the team's key, and the packages
class TeamCatalog {
    constructor(folder, key) {
        this.folder = folder;
        this.keys = [String(key).trim()];
    }

    async fetchIndex(minSerial = 0) {
        const file = path.join(this.folder, "index.json");
        if (fs.statSync(file).size > MAX_INDEX) throw new Error("The index is too large");
        return openIndex(fs.readFileSync(file), fs.readFileSync(`${file}.sig`, "latin1"), minSerial, this.keys);
    }

    async fetchPackage(entry) {
        if (entry.url !== path.basename(entry.url) || !entry.url.endsWith(".exdexext")) throw new Error("The package must be in the team folder");
        return checked(fs.readFileSync(path.join(this.folder, entry.url)), entry);
    }
}

function checked(data, entry) {
    if (data.length !== entry.size || crypto.createHash("sha256").update(data).digest("hex") !== entry.sha256) throw new Error("The package does not match the catalog");
    return data;
}

function openIndex(data, signature, minSerial, keys) {
    const index = signedList.open("catalog", data, signature, keys);
    if (!Number.isSafeInteger(index.serial) || index.serial < minSerial) throw new Error("The catalog is older than the one seen before");
    const text = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
    const list = v => Array.isArray(v) ? v.map(String).slice(0, 20) : [];
    const packages = (Array.isArray(index.packages) ? index.packages : []).filter(p => p
        && /^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(p.id) && /^\d+\.\d+\.\d+$/.test(p.version) && /^[0-9a-f]{64}$/.test(p.sha256)
        && Number.isSafeInteger(p.size) && p.size > 0 && p.size <= MAX_PACKAGE && typeof p.url === "string")
        .map(p => ({
            id: p.id, version: p.version, sha256: p.sha256, size: p.size, url: p.url,
            name: text(p.name, 80), publisher: text(p.publisher, 80), description: text(p.description, 300), license: text(p.license, 60),
            contents: list(p.contents), permissions: list(p.permissions), minApp: /^\d+\.\d+\.\d+$/.test(p.minApp) ? p.minApp : null
        }));
    const revoked = (Array.isArray(index.revoked) ? index.revoked : []).filter(r => r && typeof r.id === "string")
        .map(r => ({ id: r.id, versions: Array.isArray(r.versions) ? r.versions.map(String) : null, reason: text(r.reason, 300) }));
    return { serial: index.serial, packages, revoked };
}

// Whether a package was withdrawn: the reason, or null
function revokedReason(revoked, id, version) {
    const r = revoked.find(x => x.id === id && (!x.versions || x.versions.includes(version)));
    return r ? r.reason || "-" : null;
}

module.exports = { Catalog, TeamCatalog, REPO, openIndex, revokedReason, newer: (a, b) => compareVersions(a, b) > 0 };
