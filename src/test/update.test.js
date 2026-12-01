const test = require("node:test");
const assert = require("node:assert");
const { compareVersions, pickAsset } = require("../update.js");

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
    "exdexex_0.1.1_arm64.deb",
    "exdexex_0.1.1_armv7l.deb"
].map(name => ({ name }));

test("the installer matching the install type and CPU is picked", () => {
    const pick = (kind, arch) => (pickAsset(assets, kind, arch) || {}).name;
    assert.strictEqual(pick("deb", "x64"), "exdexex_0.1.1_amd64.deb");
    assert.strictEqual(pick("deb", "arm64"), "exdexex_0.1.1_arm64.deb");
    assert.strictEqual(pick("deb", "arm"), "exdexex_0.1.1_armv7l.deb");
    assert.strictEqual(pick("appimage", "x64"), "exDEXex-Linux-x86_64.AppImage");
    assert.strictEqual(pick("appimage", "arm"), undefined);
    assert.strictEqual(pick("nsis", "x64"), "exDEXex-Windows-x64.exe");
    assert.strictEqual(pick("dmg", "arm64"), "exDEXex-macOS-x64.dmg");
});
