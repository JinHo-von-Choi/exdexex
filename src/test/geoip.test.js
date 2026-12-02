const test = require("node:test");
const assert = require("node:assert");
const { tarFile } = require("../shared/geoip.js");

// One tar entry: header block and padded content
function entry(name, type, content = "", link = "") {
    const h = Buffer.alloc(512);
    h.write(name, 0);
    h.write(content.length.toString(8).padStart(11, "0"), 124);
    h.write(type, 156);
    h.write(link, 157);
    return Buffer.concat([h, Buffer.from(content), Buffer.alloc((512 - content.length % 512) % 512)]);
}
async function read(buffer, step) {
    async function* chunks() { for (let i = 0; i < buffer.length; i += step) yield buffer.subarray(i, i + step); }
    const out = [];
    for await (const part of tarFile(chunks(), "db.mmdb")) out.push(part);
    return Buffer.concat(out).toString();
}

test("only the regular database file of the archive is read, however the data arrives", async () => {
    const tar = Buffer.concat([entry("x/LICENSE", "0", "text"), entry("x/db.mmdb", "2", "", "/etc/passwd"), entry("x/db.mmdb", "0", "D".repeat(1300)), Buffer.alloc(1024)]);
    for (const step of [1, 100, 512, 5000]) assert.strictEqual(await read(tar, step), "D".repeat(1300));
    await assert.rejects(read(entry("x/db.mmdb", "2", "", "/etc/passwd"), 512), /missing/);
    await assert.rejects(read(tar.subarray(0, 2100), 512), /missing/);
});
