// Reads hosts from an OpenSSH client configuration (~/.ssh/config) for the host list.
//
// Imported per "Host" alias: HostName, User, Port, IdentityFile, ProxyJump, ForwardAgent.
// As in ssh, the first value found for a keyword wins. Not imported, and listed as skipped
// so the user can see them: Host patterns with wildcards or negations (including "Host *"),
// Match blocks, and ProxyCommand / LocalCommand. ForwardAgent is never turned on by an
// import; a host that asks for it is marked so the user can turn it on deliberately.
const fs = require("fs");
const os = require("os");
const path = require("path");

const MAX_INCLUDE_DEPTH = 5;
const IMPORTED = ["hostname", "user", "port", "identityfile", "proxyjump", "forwardagent"];
const SKIPPED_KEYWORDS = ["proxycommand", "localcommand"];

// "Keyword value", "Keyword=value", values may be quoted
function tokenize(line) {
    const m = line.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*(?:=\s*|\s+)(.*)$/);
    if (!m) return null;
    const args = [];
    const re = /"([^"]*)"|(\S+)/g;
    let a;
    while ((a = re.exec(m[2])) !== null) args.push(a[1] !== undefined ? a[1] : a[2]);
    return { keyword: m[1].toLowerCase(), args };
}

function expandHome(p, home) {
    return p === "~" ? home : p.startsWith("~/") ? path.join(home, p.slice(2)) : p;
}

// Files named by an Include argument: relative paths are under ~/.ssh, "*" and "?" glob
// within one directory
function includeFiles(arg, home) {
    let p = expandHome(arg, home);
    if (!path.isAbsolute(p)) p = path.join(home, ".ssh", p);
    const dir = path.dirname(p), base = path.basename(p);
    if (!/[*?]/.test(base)) return [p];
    const re = new RegExp("^" + base.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
    try {
        return fs.readdirSync(dir).filter(n => re.test(n)).sort().map(n => path.join(dir, n));
    } catch (e) {
        return [];
    }
}

// Lines of the configuration with Include expanded in place.
// Each line: { file, line, keyword, args }
function readLines(file, home, depth, seen, skipped) {
    let real;
    try { real = fs.realpathSync(file); } catch (e) { return []; }
    if (seen.has(real)) {
        skipped.push({ file, reason: "include-loop" });
        return [];
    }
    if (depth > MAX_INCLUDE_DEPTH) {
        skipped.push({ file, reason: "include-depth" });
        return [];
    }
    let text;
    try { text = fs.readFileSync(real, "utf8"); } catch (e) { return []; }
    seen.add(real);
    const out = [];
    text.split(/\r?\n/).forEach((raw, i) => {
        if (/^\s*(#|$)/.test(raw)) return;
        const t = tokenize(raw);
        if (!t) return;
        if (t.keyword === "include") {
            for (const arg of t.args) {
                for (const f of includeFiles(arg, home)) {
                    if (!f.startsWith(path.join(home, ".ssh") + path.sep)) skipped.push({ file: f, reason: "include-outside-ssh-dir" });
                    out.push(...readLines(f, home, depth + 1, seen, skipped));
                }
            }
            return;
        }
        out.push({ file: real, line: i + 1, keyword: t.keyword, args: t.args });
    });
    seen.delete(real);
    return out;
}

const isConcrete = pattern => !/[*?!]/.test(pattern);

function importConfig(file = path.join(os.homedir(), ".ssh", "config"), home = os.homedir()) {
    const skipped = [];
    const lines = readLines(file, home, 0, new Set(), skipped);
    const hosts = new Map();      // alias -> settings (first value wins)
    let current = null;           // aliases of the current Host block, or null in a Match block / before any Host
    let inMatch = false;

    for (const l of lines) {
        if (l.keyword === "host") {
            inMatch = false;
            current = [];
            for (const pattern of l.args) {
                if (isConcrete(pattern)) {
                    current.push(pattern);
                    if (!hosts.has(pattern)) hosts.set(pattern, { alias: pattern, identityFiles: [], skippedKeywords: [] });
                } else {
                    skipped.push({ file: l.file, line: l.line, reason: "host-pattern", value: pattern });
                }
            }
            continue;
        }
        if (l.keyword === "match") {
            inMatch = true;
            current = null;
            skipped.push({ file: l.file, line: l.line, reason: "match-block", value: l.args.join(" ") });
            continue;
        }
        if (inMatch || !current || current.length === 0) continue;
        for (const alias of current) {
            const h = hosts.get(alias);
            const v = l.args[0];
            if (SKIPPED_KEYWORDS.includes(l.keyword)) {
                if (!h.skippedKeywords.includes(l.keyword)) h.skippedKeywords.push(l.keyword);
                continue;
            }
            if (!IMPORTED.includes(l.keyword) || v === undefined) continue;
            switch (l.keyword) {
                case "hostname": if (h.hostname === undefined) h.hostname = v; break;
                case "user": if (h.user === undefined) h.user = v; break;
                case "port": {
                    const port = Number(v);
                    if (h.port === undefined && Number.isInteger(port) && port > 0 && port < 65536) h.port = port;
                    break;
                }
                case "identityfile": h.identityFiles.push(expandHome(v, home)); break;
                case "proxyjump": if (h.proxyJump === undefined) h.proxyJump = v.toLowerCase() === "none" ? null : l.args.join(""); break;
                case "forwardagent": if (h.forwardAgentRequested === undefined) h.forwardAgentRequested = /^(yes|true)$/i.test(v); break;
            }
        }
    }

    const list = [...hosts.values()].map(h => ({
        alias: h.alias,
        hostname: h.hostname || h.alias,
        user: h.user || null,
        port: h.port || 22,
        identityFiles: h.identityFiles,
        proxyJump: h.proxyJump || null,
        // Imported as off; shown to the user when the config asked for it
        forwardAgent: false,
        forwardAgentRequested: Boolean(h.forwardAgentRequested),
        skippedKeywords: h.skippedKeywords
    }));
    return { hosts: list, skipped };
}

module.exports = { importConfig, tokenize };
