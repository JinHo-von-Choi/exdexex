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

    let workers = [];
    cluster.on("fork", worker => {
        workers.push(worker.id);
    });

    for (let i = 0; i < numCPUs; i++) {
        cluster.fork();
    }

    signale.success("Multithreaded controller ready");

    var lastID = 0;

    function dispatch(type, id, arg) {
        let selectedID = lastID+1;
        if (selectedID > numCPUs-1) selectedID = 0;

        const worker = cluster.workers[workers[selectedID]];
        if (worker && worker.isConnected()) {
            worker.send(JSON.stringify({
                id,
                type,
                arg
            }));
            lastID = selectedID;
            return true;
        }

        lastID = selectedID;
        return false;
    }

    var queue = {};
    ipc.on("systeminformation-call", (e, type, id, ...args) => {
        if (!si[type]) {
            signale.warn("Illegal request for systeminformation");
            return;
        }

        // Failures are sent back too, otherwise the caller waits forever
        const reply = (res, error) => {
            if (e.sender && !e.sender.isDestroyed()) {
                e.sender.send("systeminformation-reply-"+id, res, error);
            }
        };
        const runHere = callArgs => {
            Promise.resolve().then(() => si[type](...callArgs))
                .then(res => reply(res))
                .catch(err => reply(undefined, String((err && err.message) || err)));
        };

        if (args.length > 1 || workers.length <= 0) {
            runHere(args);
        } else {
            queue[id] = e.sender;
            if (!dispatch(type, id, args[0])) {
                delete queue[id];
                runHere([args[0]]);
            }
        }
    });

    cluster.on("message", (worker, msg) => {
        msg = JSON.parse(msg);
        try {
            if (queue[msg.id] && !queue[msg.id].isDestroyed()) {
                queue[msg.id].send("systeminformation-reply-"+msg.id, msg.res, msg.error);
                delete queue[msg.id];
            }
        } catch(e) {
            // Window has been closed, ignore.
        }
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
