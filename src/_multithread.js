const cluster = require("cluster");

if (cluster.isMaster) {
    const electron = require("electron");
    const ipc = electron.ipcMain;
    const signale = require("signale");
    // Also, leave a core available for the renderer process
    const osCPUs = require("os").cpus().length - 1;
    // See #904
    // Calls are deduplicated and spaced out by the renderer, so a few workers are enough;
    // each worker is a full Node.js process (~140 MB)
    const numCPUs = Math.max(1, Math.min(osCPUs, 3));

    const si = require("systeminformation");

    cluster.setupMaster({
        exec: require("path").join(__dirname, "_multithread.js")
    });

    // Live worker ids; a worker that exits is removed and replaced, unless the app is
    // quitting or workers keep dying (then calls run in this process instead)
    let workers = [];
    let stopping = false;
    let restarts = [];
    electron.app.on("before-quit", () => { stopping = true; });

    cluster.on("fork", worker => {
        workers.push(worker.id);
    });

    // Requests sent to a worker: id -> { sender, workerId }
    var queue = {};
    const replyTo = (sender, id, res, error) => {
        try {
            if (sender && !sender.isDestroyed()) sender.send("systeminformation-reply-"+id, res, error);
        } catch(e) {
            // Window has been closed, ignore.
        }
    };

    cluster.on("exit", (worker, code, signal) => {
        workers = workers.filter(id => id !== worker.id);
        for (const [id, pending] of Object.entries(queue)) {
            if (pending.workerId !== worker.id) continue;
            delete queue[id];
            replyTo(pending.sender, id, undefined, "systeminformation worker exited");
        }
        if (stopping) return;
        const now = Date.now();
        restarts = restarts.filter(t => now - t < 60000);
        if (restarts.length >= 5) {
            signale.warn("Multithread workers keep exiting; running calls in the main process");
            return;
        }
        restarts.push(now);
        signale.warn(`Multithread worker ${worker.process.pid} exited (${signal || code}), starting a new one`);
        cluster.fork();
    });

    for (let i = 0; i < numCPUs; i++) {
        cluster.fork();
    }

    signale.success("Multithreaded controller ready");

    var nextWorker = 0;

    // Sends the call to the next live worker; returns its id, or null when none is usable
    function dispatch(type, id, arg) {
        for (let tries = 0; tries < workers.length; tries++) {
            nextWorker = (nextWorker + 1) % workers.length;
            const worker = cluster.workers[workers[nextWorker]];
            if (worker && worker.isConnected()) {
                worker.send(JSON.stringify({
                    id,
                    type,
                    arg
                }));
                return worker.id;
            }
        }
        return null;
    }

    ipc.on("systeminformation-call", (e, type, id, ...args) => {
        if (!si[type]) {
            signale.warn("Illegal request for systeminformation");
            return;
        }

        // Failures are sent back too, otherwise the caller waits forever
        const runHere = callArgs => {
            Promise.resolve().then(() => si[type](...callArgs))
                .then(res => replyTo(e.sender, id, res))
                .catch(err => replyTo(e.sender, id, undefined, String((err && err.message) || err)));
        };

        if (args.length > 1 || workers.length <= 0) {
            runHere(args);
        } else {
            const workerId = dispatch(type, id, args[0]);
            if (workerId === null) runHere([args[0]]);
            else queue[id] = { sender: e.sender, workerId };
        }
    });

    cluster.on("message", (worker, msg) => {
        msg = JSON.parse(msg);
        const pending = queue[msg.id];
        if (!pending) return;
        delete queue[msg.id];
        replyTo(pending.sender, msg.id, msg.res, msg.error);
    });
} else if (cluster.isWorker) {
    const signale = require("signale");
    const si = require("systeminformation");

    signale.info("Multithread worker started at "+process.pid);

    process.on("message", msg => {
        msg = JSON.parse(msg);
        Promise.resolve().then(() => si[msg.type](msg.arg)).then(res => {
            process.send(JSON.stringify({
                id: msg.id,
                res
            }));
        }).catch(err => {
            process.send(JSON.stringify({
                id: msg.id,
                error: String((err && err.message) || err)
            }));
        });
    });
}
