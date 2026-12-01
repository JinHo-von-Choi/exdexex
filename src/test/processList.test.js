const test = require("node:test");
const assert = require("node:assert");
const { displayRows, byUsage } = require("../process-list.js");

// The rows come from the shared systeminformation cache that other widgets read too
const cached = () => [
    { pid: 30, name: "chrome", cpu: 5, mem: 2 },
    { pid: 10, name: "chrome", cpu: 1, mem: 3 },
    { pid: 20, name: "bash", cpu: 0.5, mem: 0.1 }
];

test("processes with the same name are merged into the lowest PID", () => {
    const rows = displayRows(cached(), true).sort(byUsage);
    assert.deepStrictEqual(rows, [
        { pid: 10, name: "chrome", cpu: 6, mem: 5 },
        { pid: 20, name: "bash", cpu: 0.5, mem: 0.1 }
    ]);
});

test("the cached list and its rows are left unchanged", () => {
    const list = cached();
    const before = JSON.stringify(list);
    displayRows(list, true).sort(byUsage).slice(0, 1);
    displayRows(list, false).sort(byUsage).slice(0, 1)[0].cpu = 99;
    assert.strictEqual(JSON.stringify(list), before);
});
