// Locations for the globe: where the SSH client connects from and where this server is.
// Uses the GeoLite2 database the GUI already downloaded; nothing blocks the UI and
// nothing is printed when lookups fail.
const fs = require("fs");
const net = require("net");
const path = require("path");
const https = require("https");
const { configDir } = require("./state.js");

function ipv4ToInt(ip) {
    return ip.split(".").reduce((a, b) => (a << 8) + Number(b), 0) >>> 0;
}

function inRange(ip, base, bits) {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

// True for addresses that cannot be placed on a map (private, loopback, link-local, CGNAT)
function isLocalAddress(ip) {
    if (!ip) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) ip = mapped[1];
    if (net.isIPv4(ip)) {
        return [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8], ["169.254.0.0", 16],
            ["100.64.0.0", 10], ["0.0.0.0", 8]].some(([b, n]) => inRange(ip, b, n));
    }
    if (net.isIPv6(ip)) {
        const lower = ip.toLowerCase();
        return lower === "::1" || lower === "::" || /^fe[89ab]/.test(lower) || /^f[cd]/.test(lower);
    }
    return true;
}

// The user's own copy (downloaded by the GUI or --update-geoip) or the server-wide one
const SYSTEM_DB_DIR = "/var/lib/exdexex/geoIPcache";
function dbCandidates() {
    return [path.join(configDir(), "geoIPcache"), SYSTEM_DB_DIR].map(d => path.join(d, "GeoLite2-City.mmdb"));
}
function dbPath() {
    return dbCandidates().find(f => fs.existsSync(f)) || null;
}

// Looks up several IPs at once, then drops the reader so its ~60 MB is freed
async function lookup(ips) {
    const file = dbPath();
    if (!file) return {};
    try {
        const maxmind = require("maxmind");
        let reader = await maxmind.open(file, { watchForUpdates: false, cache: { max: 10 } });
        const out = {};
        for (const ip of ips) {
            if (!ip || isLocalAddress(ip)) continue;
            const r = reader.get(ip);
            if (r && r.location && typeof r.location.latitude === "number") {
                out[ip] = {
                    latitude: r.location.latitude,
                    longitude: r.location.longitude,
                    city: r.city && r.city.names && r.city.names.en || "",
                    country: r.country && r.country.iso_code || ""
                };
            }
        }
        reader = null;
        return out;
    } catch (e) {
        return {};
    }
}

// Public IP of this server as seen from the internet (null on any failure)
function externalIp(timeoutMs = 5000) {
    return new Promise(resolve => {
        const req = https.get({ host: "myexternalip.com", path: "/json", timeout: timeoutMs }, res => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", c => { body += c; if (body.length > 10000) req.destroy(); });
            res.on("end", () => {
                try {
                    const ip = JSON.parse(body).ip;
                    resolve(net.isIP(ip) ? ip : null);
                } catch (e) {
                    resolve(null);
                }
            });
        });
        req.on("timeout", () => req.destroy());
        req.on("error", () => resolve(null));
    });
}

function clientIp(env) {
    const first = String(env.SSH_CONNECTION || env.SSH_CLIENT || "").split(" ")[0];
    return net.isIP(first) ? first : null;
}

// Downloads or refreshes the database (used by `exdexex-tui --update-geoip`)
// root updates the server-wide copy, other users their own
async function updateDatabase() {
    const isRoot = process.getuid && process.getuid() === 0;
    const dir = isRoot ? SYSTEM_DB_DIR : path.join(configDir(), "geoIPcache");
    fs.mkdirSync(dir, { recursive: true });
    const geolite2 = require("geolite2-redist");
    await geolite2.downloadDbs({ path: dir, dbList: ["GeoLite2-City"] });
    return dbPath();
}

module.exports = { isLocalAddress, lookup, externalIp, clientIp, updateDatabase, dbPath };
