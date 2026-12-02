// Small HTTPS downloads from a fixed list of places, following redirects only within it.
// Requests follow HTTPS_PROXY / NO_PROXY (Node's built-in proxy support).
const https = require("https");

const MAX_REDIRECTS = 5;
const agent = new https.Agent({ proxyEnv: process.env });

// Response stream of `url`. allowed(url): whether this address may be used; proxyEnv: proxy
// variables instead of those of the environment
function get(url, allowed, { headers = {}, timeoutMs = 30000, proxyEnv } = {}, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (!allowed(url)) return reject(new Error(`Refusing to download from ${url}`));
        // Local test servers of the integration test use plain HTTP (see catalog.js)
        const client = url.startsWith("http:") ? require("http") : https;
        const req = client.get(url, { agent: client !== https ? undefined : proxyEnv ? new https.Agent({ proxyEnv }) : agent, timeout: timeoutMs, headers: Object.assign({ "User-Agent": "exDEXex" }, headers) }, res => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
                res.resume();
                if (redirects >= MAX_REDIRECTS) return reject(new Error("Too many redirects"));
                return resolve(get(new URL(res.headers.location, url).toString(), allowed, { headers, timeoutMs, proxyEnv }, redirects + 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`${new URL(url).hostname} answered ${res.statusCode}`));
            }
            resolve(res);
        });
        req.on("timeout", () => req.destroy(new Error("The download timed out")));
        req.on("error", reject);
    });
}

// Whole body of a download of at most `max` bytes
async function bytes(url, allowed, max, options) {
    const parts = [];
    let size = 0;
    for await (const chunk of await get(url, allowed, options)) {
        size += chunk.length;
        if (size > max) throw new Error("The download is larger than expected");
        parts.push(chunk);
    }
    return Buffer.concat(parts);
}

module.exports = { get, bytes };
