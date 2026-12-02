// System information calls of the window, spread over a few worker processes so that slow
// calls do not block the interface. The workers are Electron utility processes
// (main/si-worker.js): they also run in builds where Electron cannot act as plain Node.js.
const { app, ipcMain: ipc, utilityProcess } = require("electron");
const path = require("path");
const signale = require("signale");
const si = require("systeminformation");
const { fromWindow } = require("./main/sender.js");

// Leave a core for the window. Calls are deduplicated and spaced out by the window, so a few
// workers are enough; each is a full process
const workerCount = Math.max(1, Math.min(require("os").cpus().length - 1, 3));

let workers = [];       // { process, ready }
let next = 0;
let stopping = false;
let restarts = [];
// Requests sent to a worker: id -> { sender, worker }
const queue = new Map();

app.on("before-quit", () => { stopping = true; });

const replyTo = (sender, id, res, error) => {
    try {
        if (sender && !sender.isDestroyed()) sender.send("systeminformation-reply-" + id, res, error);
    } catch (e) {
        // The window has been closed
    }
};

function startWorker() {
    const worker = { process: utilityProcess.fork(path.join(__dirname, "main", "si-worker.js"), [], { serviceName: "exDEXex system information" }), ready: false };
    workers.push(worker);
    worker.process.on("spawn", () => { worker.ready = true; });
    worker.process.on("message", msg => {
        const pending = queue.get(msg.id);
        if (!pending) return;
        queue.delete(msg.id);
        replyTo(pending.sender, msg.id, msg.res, msg.error);
    });
    worker.process.on("exit", code => {
        workers = workers.filter(w => w !== worker);
        for (const [id, pending] of queue) {
            if (pending.worker !== worker) continue;
            queue.delete(id);
            replyTo(pending.sender, id, undefined, "systeminformation worker exited");
        }
        if (stopping) return;
        const now = Date.now();
        restarts = restarts.filter(t => now - t < 60000);
        if (restarts.length >= 5) {
            signale.warn("System information workers keep exiting; running calls in the main process");
            return;
        }
        restarts.push(now);
        signale.warn(`System information worker exited (${code}), starting a new one`);
        startWorker();
    });
}
for (let i = 0; i < workerCount; i++) startWorker();
signale.success("System information workers started");

ipc.on("systeminformation-call", (e, type, id, ...args) => {
    if (!fromWindow(e) || !Object.hasOwn(si, type) || typeof si[type] !== "function") {
        signale.warn("Illegal request for systeminformation");
        return;
    }
    const ready = workers.filter(w => w.ready);
    if (args.length > 1 || !ready.length) {
        // Failures are sent back too, otherwise the caller waits forever
        Promise.resolve().then(() => si[type](...args))
            .then(res => replyTo(e.sender, id, res))
            .catch(err => replyTo(e.sender, id, undefined, String((err && err.message) || err)));
        return;
    }
    next = (next + 1) % ready.length;
    queue.set(id, { sender: e.sender, worker: ready[next] });
    ready[next].process.postMessage({ id, type, arg: args[0] });
});
