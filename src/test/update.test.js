const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { compareVersions, pickAsset, signedAssets } = require("../update.js");
const { sign, open } = require("../shared/signed-list.js");

test("versions compare by number, and a pre-release comes before its release", () => {
    assert.strictEqual(compareVersions("0.1.10", "0.1.9"), 1);
    assert.strictEqual(compareVersions("0.2.0", "0.1.10"), 1);
    assert.strictEqual(compareVersions("v0.1.1", "0.1.1"), 0);
    assert.strictEqual(compareVersions("0.1.1", "0.1.1-pre"), 1);
    assert.strictEqual(compareVersions("1.0.0", "0.99.99"), 1);
    assert.strictEqual(compareVersions("0.1.0", "0.1.1"), -1);
});

// File names as electron-builder writes them with the artifactName settings in package.json
const assets = [
    "exDEXex-Linux-arm64.AppImage",
    "exDEXex-Linux-x86_64.AppImage",
    "exDEXex-macOS-x64.dmg",
    "exDEXex-Windows-x64.exe",
    "exdexex_0.1.1_amd64.deb",
    "exdexex_0.1.1_arm64.deb"
].map(name => ({ name }));

test("the installer matching the install type and CPU is picked", () => {
    const pick = (kind, arch) => (pickAsset(assets, kind, arch) || {}).name;
    assert.strictEqual(pick("deb", "x64"), "exdexex_0.1.1_amd64.deb");
    assert.strictEqual(pick("deb", "arm64"), "exdexex_0.1.1_arm64.deb");
    assert.strictEqual(pick("deb", "arm"), undefined);
    assert.strictEqual(pick("appimage", "x64"), "exDEXex-Linux-x86_64.AppImage");
    assert.strictEqual(pick("appimage", "arm"), undefined);
    assert.strictEqual(pick("nsis", "x64"), "exDEXex-Windows-x64.exe");
    assert.strictEqual(pick("dmg", "arm64"), "exDEXex-macOS-x64.dmg");
});

test("downloads are refused without a published digest or from other hosts", async () => {
    const { download, isAllowedUrl } = require("../update.js");
    const base = "https://github.com/JinHo-von-Choi/exdexex/releases/download/v1.0.0/";
    await assert.rejects(download({ name: "a.deb", size: 1, url: base + "a.deb", sha256: null }), /no SHA-256 digest/);
    await assert.rejects(download({ name: "a.deb", size: 1, url: "https://example.com/a.deb", sha256: "0".repeat(64) }), /Refusing/);
    assert.ok(isAllowedUrl(base + "a.deb"));
    assert.ok(isAllowedUrl("https://release-assets.githubusercontent.com/github-production-release-asset/1/2"));
    assert.ok(!isAllowedUrl("https://github.com/someone-else/exdexex/releases/download/v1.0.0/a.deb"));
    assert.ok(!isAllowedUrl("http://release-assets.githubusercontent.com/x"));
    assert.ok(!isAllowedUrl("https://release-assets.githubusercontent.com.evil.example/x"));
});

test("files of a release count only with a signature for exactly that release", () => {
    const pair = () => crypto.generateKeyPairSync("ed25519");
    const a = pair(), other = pair();
    const pub = k => [k.publicKey.export({ format: "der", type: "spki" }).toString("base64")];
    const pem = k => k.privateKey.export({ format: "pem", type: "pkcs8" });
    const file = { name: "a.deb", size: 3, sha256: "0".repeat(64) };
    const list = Buffer.from(JSON.stringify({ version: "1.2.0", tag: "v1.2.0", files: [file, { ...file, name: "not-uploaded.deb" }] }));
    const latest = { version: "1.2.0", tag: "v1.2.0", assets: [{ name: "a.deb", url: "u" }, { name: "extra.exe", url: "x" }] };

    assert.deepStrictEqual(signedAssets(latest, list, sign("release", list, pem(a)), pub(a)), [{ ...file, url: "u" }]);
    assert.throws(() => signedAssets(latest, list, sign("release", list, pem(other)), pub(a)), /signature/);
    assert.throws(() => signedAssets(latest, Buffer.from(list.toString().replace("a.deb", "b.deb")), sign("release", list, pem(a)), pub(a)), /signature/);
    assert.throws(() => signedAssets(latest, list, sign("catalog", list, pem(a)), pub(a)), /signature/, "a signature for another purpose");
    assert.throws(() => signedAssets({ ...latest, version: "1.3.0", tag: "v1.3.0" }, list, sign("release", list, pem(a)), pub(a)), /another release/, "an old list replayed as a newer release");
    assert.throws(() => open("release", list, "", pub(a)), /signature/);
});
