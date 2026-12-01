// Node's "path" for the window, which has no Node.js. The functions follow Node's results for
// the inputs the interface uses: absolute paths from the main process and names joined to them.
// On Windows the win32 rules apply (drive letters, UNC prefixes, "\" and "/" both separate).

function normalizeParts(parts, absolute) {
    const out = [];
    for (const part of parts) {
        if (!part || part === ".") continue;
        if (part === "..") {
            if (out.length && out[out.length - 1] !== "..") out.pop();
            else if (!absolute) out.push("..");
        } else {
            out.push(part);
        }
    }
    return out;
}

const posix = {
    sep: "/",
    delimiter: ":",
    isAbsolute: p => String(p).startsWith("/"),
    normalize(p) {
        p = String(p);
        if (p === "") return ".";
        const absolute = p.startsWith("/");
        const trailing = p.endsWith("/");
        let body = normalizeParts(p.split("/"), absolute).join("/");
        if (!body && !absolute) body = ".";
        if (body && trailing) body += "/";
        return (absolute ? "/" : "") + body;
    },
    join(...parts) {
        const joined = parts.filter(p => String(p) !== "").join("/");
        return joined ? posix.normalize(joined) : ".";
    },
    resolve(...parts) {
        let resolved = "";
        for (let i = parts.length - 1; i >= 0 && !resolved.startsWith("/"); i--) {
            const p = String(parts[i]);
            if (p) resolved = resolved ? `${p}/${resolved}` : p;
        }
        if (!resolved.startsWith("/")) resolved = `${posix._cwd()}/${resolved}`;
        const out = posix.normalize(resolved);
        return out.length > 1 && out.endsWith("/") ? out.slice(0, -1) : out;
    },
    dirname(p) {
        p = String(p);
        if (!p) return ".";
        const trimmed = p.replace(/\/+$/, "") || "/";
        if (trimmed === "/") return "/";
        const i = trimmed.lastIndexOf("/");
        if (i < 0) return ".";
        if (i === 0) return "/";
        return trimmed.slice(0, i);
    },
    basename(p, ext) {
        p = String(p).replace(/\/+$/, "");
        let base = p.slice(p.lastIndexOf("/") + 1);
        if (ext && base.endsWith(ext) && base !== ext) base = base.slice(0, -ext.length);
        return base;
    },
    extname(p) {
        const base = posix.basename(p);
        const i = base.lastIndexOf(".");
        return i <= 0 || base === ".." ? "" : base.slice(i);
    },
    relative(from, to) {
        const a = posix.resolve(from).split("/").filter(Boolean);
        const b = posix.resolve(to).split("/").filter(Boolean);
        let i = 0;
        while (i < a.length && i < b.length && a[i] === b[i]) i++;
        return [...Array(a.length - i).fill(".."), ...b.slice(i)].join("/");
    },
    _cwd: () => "/"
};

// "C:", "\\server\share" or "" for a win32 path
function winRoot(p) {
    const unc = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)/.exec(p);
    if (unc) return { device: `\\\\${unc[1]}\\${unc[2]}`, rest: p.slice(unc[0].length), absolute: true };
    const drive = /^([a-zA-Z]:)/.exec(p);
    const device = drive ? drive[1] : "";
    const rest = p.slice(device.length);
    return { device, rest, absolute: /^[\\/]/.test(rest) };
}

const win32 = {
    sep: "\\",
    delimiter: ";",
    isAbsolute: p => winRoot(String(p)).absolute,
    normalize(p) {
        p = String(p);
        if (p === "") return ".";
        const { device, rest, absolute } = winRoot(p);
        const trailing = /[\\/]$/.test(rest);
        let body = normalizeParts(rest.split(/[\\/]+/), absolute).join("\\");
        if (!body && !absolute) body = ".";
        if (body && trailing) body += "\\";
        return device + (absolute ? "\\" : "") + body;
    },
    join(...parts) {
        const joined = parts.filter(p => String(p) !== "").join("\\");
        return joined ? win32.normalize(joined) : ".";
    },
    resolve(...parts) {
        let device = "";
        let tail = "";
        let absolute = false;
        for (let i = parts.length - 1; i >= 0; i--) {
            const r = winRoot(String(parts[i]));
            if (r.device && device && r.device.toLowerCase() !== device.toLowerCase()) continue;
            if (!device) device = r.device;
            if (!absolute) {
                tail = tail ? `${r.rest}\\${tail}` : r.rest;
                absolute = r.absolute;
            }
            if (device && absolute) break;
        }
        if (!device || !absolute) {
            const cwd = winRoot(win32._cwd());
            if (!device) device = cwd.device;
            if (!absolute) tail = `${cwd.rest}\\${tail}`;
        }
        const out = win32.normalize(`${device}\\${tail}`);
        // The root keeps its separator ("C:\\", "\\\\server\\share\\"), other paths lose it
        return out.endsWith("\\") && out !== `${device}\\` ? out.slice(0, -1) : out;
    },
    dirname(p) {
        p = String(p);
        const { device, rest, absolute } = winRoot(p);
        const trimmed = rest.replace(/[\\/]+$/, "");
        if (!trimmed && device.startsWith("\\\\")) return device;
        const i = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
        if (i < 0) return device ? device + (absolute ? "\\" : "") : ".";
        if (i === 0) return device + "\\";
        return device + trimmed.slice(0, i).replace(/[\\/]+$/, "");
    },
    basename(p, ext) {
        const { device, rest: full } = winRoot(String(p));
        const rest = full.replace(/[\\/]+$/, "") || (device.startsWith("\\\\") ? device : "");
        let base = rest.slice(Math.max(rest.lastIndexOf("\\"), rest.lastIndexOf("/")) + 1);
        if (ext && base.endsWith(ext) && base !== ext) base = base.slice(0, -ext.length);
        return base;
    },
    extname(p) {
        const base = win32.basename(p);
        const i = base.lastIndexOf(".");
        return i <= 0 || base === ".." ? "" : base.slice(i);
    },
    relative(from, to) {
        const a = win32.resolve(from);
        const b = win32.resolve(to);
        if (winRoot(a).device.toLowerCase() !== winRoot(b).device.toLowerCase()) return b;
        const pa = a.split("\\").filter(Boolean);
        const pb = b.split("\\").filter(Boolean);
        let i = 0;
        while (i < pa.length && i < pb.length && pa[i].toLowerCase() === pb[i].toLowerCase()) i++;
        return [...Array(pa.length - i).fill(".."), ...pb.slice(i)].join("\\");
    },
    _cwd: () => "C:\\"
};

posix.posix = win32.posix = posix;
posix.win32 = win32.win32 = win32;

// The platform of the computer; the main process tells it before the interface loads
function forPlatform(platform, cwd) {
    const p = platform === "win32" ? win32 : posix;
    if (cwd) p._cwd = () => cwd;
    return p;
}

module.exports = { posix, win32, forPlatform };
