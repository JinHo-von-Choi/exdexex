// Downloads the GeoLite2 City database for the globe. The archive is read here instead of
// with a general unpacker: the one regular file GeoLite2-City.mmdb is taken from it and
// nothing else (links, other paths) is ever written.
//
// The checksum comes from the same place as the archive, so it finds broken downloads; it
// does not prove who made the file.
const crypto = require("crypto");
const fs = require("fs");
const https = require("https");
const path = require("path");
const zlib = require("zlib");
const { pipeline } = require("stream/promises");

const BASE = "https://raw.githubusercontent.com/GitSquared/node-geolite2-redist/master/redist/";
const NAME = "GeoLite2-City.mmdb";
const MAX_BYTES = 256 * 1024 * 1024;
const TIMEOUT_MS = 30000;

const agent = new https.Agent({ proxyEnv: process.env });

function get(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { agent, timeout: TIMEOUT_MS, headers: { "User-Agent": "exDEXex" } }, res => {
            if (res.statusCode === 200) return resolve(res);
            res.resume();
            reject(new Error(`${url} answered ${res.statusCode}`));
        });
        req.on("timeout", () => req.destroy(new Error("The download timed out")));
        req.on("error", reject);
    });
}

const octal = buf => parseInt(buf.toString("latin1").replace(/\0.*$/, "").trim() || "0", 8);
const text = buf => buf.toString("utf8").replace(/\0.*$/s, "");

// Yields the content of the regular file `name` in a tar stream
async function* tarFile(source, name) {
    let pending = Buffer.alloc(0);
    let skip = 0;        // bytes to pass over (other entries, padding)
    let take = 0;        // bytes of the wanted file still to come
    let found = false;
    for await (const chunk of source) {
        pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
        while (pending.length) {
            if (take) {
                const part = pending.subarray(0, take);
                pending = pending.subarray(part.length);
                take -= part.length;
                yield part;
                if (!take) return;
                continue;
            }
            if (skip) {
                const n = Math.min(skip, pending.length);
                skip -= n;
                pending = pending.subarray(n);
                continue;
            }
            if (pending.length < 512) break;
            const header = pending.subarray(0, 512);
            pending = pending.subarray(512);
            if (header.every(b => b === 0)) break;
            const size = octal(header.subarray(124, 136));
            if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BYTES) throw new Error("The archive is not valid");
            const type = String.fromCharCode(header[156]);
            const regular = type === "0" || type === "\0";
            if (!found && regular && path.posix.basename(text(header.subarray(0, 100))) === name) {
                found = true;
                take = size;
                if (!size) return;
            } else {
                skip = Math.ceil(size / 512) * 512;
            }
        }
    }
    if (!found || take) throw new Error(`${name} is missing from the archive`);
}

function sha384(file) {
    const hash = crypto.createHash("sha384");
    return pipeline(fs.createReadStream(file), hash).then(() => hash.digest("hex"));
}

// Downloads the database into `dir` unless the copy there is current. Resolves with its path.
async function updateDatabase(dir) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, NAME);
    let expected = "";
    for await (const c of await get(`${BASE}${NAME}.sha384`)) {
        expected += c;
        if (expected.length > 1000) break;
    }
    expected = expected.trim();
    if (!/^[0-9a-f]{96}$/.test(expected)) throw new Error("The checksum of the database is not valid");
    if (fs.existsSync(file) && await sha384(file) === expected) return file;

    const tmp = path.join(dir, `.${NAME}.${process.pid}.tmp`);
    try {
        const res = await get(`${BASE}GeoLite2-City.tar.gz`);
        const gunzip = zlib.createGunzip();
        res.on("error", err => gunzip.destroy(err));
        res.on("aborted", () => gunzip.destroy(new Error("The download was interrupted")));
        await pipeline(tarFile(res.pipe(gunzip), NAME), fs.createWriteStream(tmp, { mode: 0o644 }));
        if (await sha384(tmp) !== expected) throw new Error("The downloaded database does not match its checksum");
        fs.renameSync(tmp, file);
    } finally {
        fs.rmSync(tmp, { force: true });
    }
    return file;
}

module.exports = { updateDatabase, tarFile };
