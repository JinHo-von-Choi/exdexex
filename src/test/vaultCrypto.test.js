const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const v = require("../main/vault/vault-crypto.js");

test("secrets round-trip, and a changed header or wrong password is refused", async () => {
    const kdf = Object.assign(v.newKdf(), { N: 1024 });
    const passwordKey = await v.deriveKey("correct horse", kdf);
    const dataKey = crypto.randomBytes(32);
    const header = { version: v.VERSION, keyWrap: "password", kdf };
    const wrapped = v.wrapWithPassword(dataKey, passwordKey, header);
    const file = v.encryptFile({ "host-1": { password: "s3cret" } }, dataKey, { keyWrap: "password", kdf });
    assert.ok(!JSON.stringify(file).includes("s3cret"));

    const again = v.unwrapWithPassword(wrapped, await v.deriveKey("correct horse", kdf), header);
    assert.deepStrictEqual(v.decryptFile(file, again), { "host-1": { password: "s3cret" } });

    await assert.rejects(async () => v.unwrapWithPassword(wrapped, await v.deriveKey("wrong", kdf), header), /Wrong password/);
    const weakened = Object.assign({}, file, { kdf: Object.assign({}, kdf, { N: 512 }) });
    assert.throws(() => v.decryptFile(weakened, dataKey), /damaged or was changed/);
    assert.throws(() => v.checkKdf(Object.assign({}, kdf, { N: 2 ** 24 })), /out of range/);
});

test("a vault export opens with its password only, and a file asking for too much memory is refused", async () => {
    const payload = { hosts: [{ id: "host-1", hostname: "example.org" }], secrets: { "host-1": { password: "s3cret" } } };
    const text = await v.encryptExport(payload, "export password");
    assert.ok(!text.includes("s3cret"));
    assert.deepStrictEqual(await v.decryptExport(text, "export password"), payload);
    await assert.rejects(v.decryptExport(text, "wrong password"), /Wrong password/);
    await assert.rejects(v.encryptExport(payload, "short"), /at least 8/);

    // 128 * N * r = 2 GiB: refused before any key derivation runs
    const file = JSON.parse(text);
    file.kdf = Object.assign({}, file.kdf, { N: 2 ** 20, r: 16 });
    await assert.rejects(v.decryptExport(JSON.stringify(file), "export password"), /more memory than allowed/);
    await assert.rejects(v.decryptExport("{}", "export password"), /not an exDEXex vault file/);
});
