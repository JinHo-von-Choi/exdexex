const test = require("node:test");
const assert = require("node:assert");
const { parseProcStat } = require("../shared/proc-parser.js");

// A /proc/<pid>/stat line whose name contains a space and ")"; 2,000 resident pages
const line = "4242 (my) proc) S 1 4242 4242 0 -1 4194304 100 0 0 0 150 50 0 0 20 0 1 0 12345 104857600 2000 18446744073709551615";

test("resident memory uses the page size, and odd process names do not shift fields", () => {
    const p = parseProcStat(line, 65536);
    assert.strictEqual(p.name, "my) proc");
    assert.strictEqual(p.ticks, 200);
    assert.strictEqual(p.start, "12345");
    assert.strictEqual(p.rss, 2000 * 65536);
    assert.strictEqual(parseProcStat(line, 4096).rss, 2000 * 4096);
});
