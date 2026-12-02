const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { zip, unzip, crc32 } = require("../shared/zip.js");
const { readPackage, checkTheme, checkKeyboard } = require("../main/extensions/package.js");
const { ExtensionManager } = require("../main/extensions/manager.js");
const { openIndex, TeamCatalog } = require("../main/extensions/catalog.js");
const { sign } = require("../shared/signed-list.js");

const tron = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/themes/tron.json"), "utf8"));
const manifest = extra => ({ id: "com.example.theme", name: "Example", version: "1.0.0", publisher: "Example", license: "MIT", contributes: { themes: [{ name: "Neon", file: "themes/neon.json" }] }, ...extra });
const pack = (m = manifest(), files = { "themes/neon.json": JSON.stringify(tron) }) =>
    zip(new Map([["exdexex-extension.json", JSON.stringify(m)], ...Object.entries(files)]));

// A zip with one entry whose directory fields can be forged
function forged({ name = "a.json", size, mode = 0o100644, content = "x", packed }) {
    const z = zip(new Map([[name, content]]));
    const data = packed || zlib.deflateRawSync(Buffer.from(content));
    const local = z.subarray(0, 30), nameBuf = Buffer.from(name);
    const dirAt = z.readUInt32LE(z.length - 22 + 16);
    const dir = Buffer.from(z.subarray(dirAt, z.length - 22));
    if (size !== undefined) dir.writeUInt32LE(size, 24);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE((mode << 16) >>> 0, 38);
    const end = Buffer.from(z.subarray(z.length - 22));
    end.writeUInt32LE(30 + nameBuf.length + data.length, 16);
    return Buffer.concat([local, nameBuf, data, dir, end]);
}

test("zip files round-trip, and unsafe ones are refused", () => {
    const files = new Map([["a.json", Buffer.from("{}")], ["b/c d.txt", Buffer.from("한글".repeat(500))]]);
    assert.deepStrictEqual([...unzip(zip(files))], [...files]);
    for (const name of ["../a.json", "/a.json", "a/../b", "a\\b", "C:/a", "a//b", "con.json", "a/.. /b"]) assert.throws(() => unzip(zip(new Map([[name, "x"]]))), /not allowed/, name);
    assert.throws(() => unzip(zip(new Map([["A.json", "x"], ["a.json", "y"]]))), /twice/);
    assert.throws(() => unzip(zip(new Map([["a", "x"], ["a/b", "y"]]))), /file and a folder/);
    assert.throws(() => unzip(forged({ mode: 0o120777, content: "/etc/passwd" })), /link/);
    assert.throws(() => unzip(forged({ size: 21 * 1024 * 1024 })), /20 MB/);
    // Says it is small, unpacks to 30 MB
    assert.throws(() => unzip(forged({ size: 10, packed: zlib.deflateRawSync(Buffer.alloc(30 * 1024 * 1024)) })), /cannot be unpacked/);
    assert.throws(() => unzip(zip(new Map(Array.from({ length: 201 }, (_, i) => [`f${i}`, "x"])))), /too many/);
    assert.strictEqual(crc32(Buffer.from("123456789")), 0xCBF43926);
});

test("a package may only contain what its kind allows", () => {
    assert.strictEqual(readPackage(pack()).content.themes[0].name, "Neon");
    const bad = (m, files, re) => assert.throws(() => readPackage(pack(m, files)), re);
    bad(manifest(), { "themes/neon.json": JSON.stringify({ ...tron, injectCSS: "x" }) }, /injectCSS/);
    bad(manifest(), { "themes/neon.json": JSON.stringify({ ...tron, colors: { ...tron.colors, red: "red;} body{display:none" } }) }, /red/);
    bad(manifest(), { "themes/neon.json": JSON.stringify({ ...tron, cssvars: { ...tron.cssvars, font_main: "../../x" } }) }, /font/);
    bad(manifest(), { "themes/neon.json": JSON.stringify(tron), "run.js": "alert(1)" }, /run\.js is not allowed/);
    bad(manifest(), { "themes/neon.json": JSON.stringify(tron), "widgets/w.html": "x" }, /not allowed/);
    bad(manifest(), {}, /missing/);
    bad(manifest({ id: "../evil" }), undefined, /id/);
    bad(manifest({ contributes: { widgets: [{ id: "w", name: "W", entry: "widgets/w.html", permissions: ["files.read"] }] } }), { "widgets/w.html": "x" }, /does not exist/);
    assert.throws(() => readPackage(pack(manifest({ engines: { exdexex: ">=99.0.0" } })), "0.10.0"), /needs exDEXex/);
    const s = readPackage(pack(manifest({ contributes: { snippets: ["s.json"] } }), { "s.json": JSON.stringify([{ name: "a", command: "ls", autoEnter: true }]) }));
    assert.strictEqual(s.content.snippets[0].autoEnter, false);
    bad(manifest({ contributes: { snippets: ["s.json"] } }), { "s.json": JSON.stringify([{ name: "a", command: "ls\r" }]) }, /no valid command/);
    assert.throws(() => checkKeyboard({ row: [{ name: "a", cmd: "rm -rf ~\r" }] }), /not valid/);
    assert.throws(() => checkKeyboard({ row: [{ name: "a", cmd: "ls\r" }] }), /not valid/);
    assert.throws(() => checkKeyboard({ row: [{ name: "a", cmd: "~~~CTRLSEQ1~~~\r" }] }), /not valid/);
});

test("the built-in themes and keyboards pass the checks (without custom CSS)", () => {
    for (const f of fs.readdirSync(path.join(__dirname, "../assets/themes"))) {
        const { injectCSS, ...t } = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/themes", f), "utf8"));
        checkTheme(t, f);
    }
    for (const f of fs.readdirSync(path.join(__dirname, "../assets/kb_layouts"))) checkKeyboard(JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/kb_layouts", f), "utf8")), f);
});

test("installing, withdrawing and removing a package", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-ext-"));
    const make = opts => new ExtensionManager({ dir, appVersion: "0.10.0", ...opts });
    try {
        const m = make();
        const data = pack();
        const info = m.inspect(data);
        assert.throws(() => m.install(data, info.sha256, false), /unsigned/);
        assert.throws(() => m.install(data, "0".repeat(64), true), /changed/);
        m.acceptIndex({ serial: 5, packages: [{ id: "com.example.theme", version: "1.0.0", sha256: info.sha256 }], revoked: [] });
        m.install(data, info.sha256, false);
        assert.deepStrictEqual(m.names("themes"), ["com.example.theme/Neon"]);
        assert.strictEqual(make().theme("com.example.theme/Neon").theme.colors.r, 170);
        assert.deepStrictEqual(make({ disabled: true }).names("themes"), []);
        assert.throws(() => m.inspect(pack(manifest({ publisher: "Somebody else", version: "2.0.0" }))), /another publisher/);

        // Files changed on disk are not used
        const file = path.join(dir, "extensions/com.example.theme/1.0.0/themes/neon.json");
        const original = fs.readFileSync(file);
        fs.writeFileSync(file, JSON.stringify({ ...tron, injectCSS: "x" }));
        assert.deepStrictEqual(make().names("themes"), []);
        fs.writeFileSync(file, original);

        const revoked = m.acceptIndex({ serial: 6, packages: [], revoked: [{ id: "com.example.theme", versions: null, reason: "test" }] });
        assert.strictEqual(revoked.length, 1);
        assert.deepStrictEqual(make().names("themes"), [], "a withdrawn package stays off after a restart");
        m.remove("com.example.theme");
        assert.deepStrictEqual(make().list(), []);
        assert.ok(!fs.existsSync(path.join(dir, "extensions/com.example.theme")));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("a catalog is accepted only when signed and not older than the last one", () => {
    const k = crypto.generateKeyPairSync("ed25519");
    const keys = [k.publicKey.export({ format: "der", type: "spki" }).toString("base64")];
    const data = Buffer.from(JSON.stringify({ serial: 7, packages: [{ id: "com.example.theme", version: "1.0.0", sha256: "0".repeat(64), size: 10, url: "u" }, { id: "bad id" }], revoked: [] }));
    const sig = sign("catalog", data, k.privateKey.export({ format: "pem", type: "pkcs8" }));
    assert.strictEqual(openIndex(data, sig, 7, keys).packages.length, 1);
    assert.throws(() => openIndex(data, sig, 8, keys), /older/);
    assert.throws(() => openIndex(Buffer.from(data.toString().replace("7", "9")), sig, 0, keys), /signature/);
    assert.throws(() => openIndex(data, sig, 0), /signature/, "the keys of the app did not sign it");
});

test("a team folder works with the team's key only and without leaving the folder", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-team-"));
    try {
        const k = crypto.generateKeyPairSync("ed25519");
        fs.writeFileSync(path.join(dir, "key.pem"), k.privateKey.export({ format: "pem", type: "pkcs8" }));
        const team = path.join(dir, "team");
        fs.mkdirSync(team);
        fs.writeFileSync(path.join(team, "a.exdexext"), pack());
        require("child_process").execFileSync(process.execPath, [path.join(__dirname, "../../tools/build-catalog.js"), team, path.join(dir, "key.pem")]);
        const pub = k.publicKey.export({ format: "der", type: "spki" }).toString("base64");
        const c = new TeamCatalog(team, pub);
        const index = await c.fetchIndex();
        assert.strictEqual(index.packages[0].id, "com.example.theme");
        const data = await c.fetchPackage(index.packages[0]);
        const m = new ExtensionManager({ dir, appVersion: "0.10.0" });
        m.acceptIndex(index, "team");
        m.install(data, m.inspect(data).sha256, false);
        assert.deepStrictEqual(m.names("themes"), ["com.example.theme/Neon"]);
        await assert.rejects(c.fetchPackage({ ...index.packages[0], url: "../key.pem" }), /team folder/);
        const other = crypto.generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).toString("base64");
        await assert.rejects(new TeamCatalog(team, other).fetchIndex(), /signature/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("an exported package installs elsewhere with the same theme and its font", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-ext-"));
    try {
        const font = path.join(dir, "my_font.woff2");
        fs.writeFileSync(font, "wOF2 data");
        const m = new ExtensionManager({ dir, appVersion: "0.10.0", builtinFonts: ["united_sans_light.woff2", "fira_mono.woff2"] });
        const theme = { ...tron, cssvars: { ...tron.cssvars, font_main: "My Font" } };
        const spec = { id: "com.example.mine", name: "Mine", version: "1.0.0", publisher: "Me", license: "MIT", theme: { name: "mine", data: theme }, snippets: [{ name: "a", command: "ls", tags: [], autoEnter: true }] };
        const data = m.exportPackage(spec, f => f === "my_font.woff2" ? font : null);
        const other = new ExtensionManager({ dir: path.join(dir, "other"), appVersion: "0.10.0" });
        fs.mkdirSync(path.join(dir, "other"));
        other.install(data, other.inspect(data).sha256, true);
        const t = other.theme("com.example.mine/mine");
        assert.deepStrictEqual(t.theme, theme);
        assert.strictEqual(fs.readFileSync(t.fonts["my_font.woff2"], "utf8"), "wOF2 data");
        assert.throws(() => m.exportPackage({ ...spec, theme: { name: "x", data: { ...tron, injectCSS: "a" } } }, () => null), /injectCSS/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
