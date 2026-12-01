const test = require("node:test");
const assert = require("node:assert");
const nodePath = require("path");
const shim = require("../renderer/shims/path.js");

// The window builds paths with this module on every platform, so it must give Node's results
// for Windows paths too, even when the tests run on Linux or macOS.
const cases = {
    posix: {
        cwd: "/home/user",
        paths: ["/", "/home/user/.config/exDEXex/", "/a/./b/../c", "/a//b", "/var/log/syslog.1.gz", "docs/a.txt", "..", "../x", ".bashrc"],
        names: ["themes", "tron.json", "..", ".hidden", "a/b"]
    },
    win32: {
        cwd: "C:\\Users\\user",
        paths: ["C:\\", "C:\\Users\\user\\AppData\\Roaming\\exDEXex\\", "C:/a/./b/../c", "D:\\x\\..\\y", "\\\\server\\share\\dir", "\\\\server\\share", "a\\b/c", "..", ".gitignore"],
        names: ["themes", "tron.json", "..", ".hidden", "a/b"]
    }
};

for (const [kind, { cwd, paths, names }] of Object.entries(cases)) {
    const s = shim[kind];
    const n = nodePath[kind];
    s._cwd = () => cwd;

    test(`${kind}: normalize, dirname, basename, extname and isAbsolute match Node`, () => {
        for (const p of paths) {
            for (const f of ["normalize", "dirname", "basename", "extname", "isAbsolute"]) {
                assert.strictEqual(s[f](p), n[f](p), `${f}(${JSON.stringify(p)})`);
            }
        }
    });

    test(`${kind}: join and resolve match Node`, () => {
        for (const p of paths) {
            for (const name of names) {
                assert.strictEqual(s.join(p, name), n.join(p, name), `join(${JSON.stringify(p)}, ${JSON.stringify(name)})`);
                assert.strictEqual(s.resolve(cwd, p, name), n.resolve(cwd, p, name), `resolve(${JSON.stringify(p)}, ${JSON.stringify(name)})`);
            }
        }
    });

    test(`${kind}: relative matches Node between absolute paths`, () => {
        const absolute = paths.filter(p => n.isAbsolute(p) && !p.startsWith("\\\\"));
        for (const a of absolute) {
            for (const b of absolute) {
                assert.strictEqual(s.relative(a, b), n.relative(a, b), `relative(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
            }
        }
    });
}
