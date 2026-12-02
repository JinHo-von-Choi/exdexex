// Worker process of _multithread.js: runs one systeminformation call per message
const si = require("systeminformation");

process.parentPort.on("message", ({ data: { id, type, arg } }) => {
    Promise.resolve().then(() => si[type](arg)).then(
        // As plain JSON data, as the window has always received it
        res => process.parentPort.postMessage({ id, res: res === undefined ? undefined : JSON.parse(JSON.stringify(res)) }),
        err => process.parentPort.postMessage({ id, error: String((err && err.message) || err) })
    );
});
