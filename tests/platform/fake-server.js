// An SSH server for the platform test: accepts one password, offers a small shell, and answers
// the request for server data with the numbers of a computer that does not exist.
const { Server, utils } = require("../../src/node_modules/ssh2");

const MARK = "@@EXDEXEX@@";
const PASSWORD = "platform-password";

// Half of the CPU time busy, 90% of 4 GB memory in use
function sample(n) {
    const t = n * 100;
    return [
        `${MARK} stat`, `cpu ${t} 0 0 ${t} 0 0 0 0 0 0`, `cpu0 ${t} 0 0 ${t} 0 0 0 0 0 0`,
        `${MARK} meminfo`, "MemTotal: 4000000 kB", "MemFree: 200000 kB", "MemAvailable: 400000 kB", "Buffers: 0 kB", "Cached: 0 kB", "SReclaimable: 0 kB", "SwapTotal: 0 kB", "SwapFree: 0 kB",
        `${MARK} loadavg`, "0.50 0.40 0.30 1/100 1000",
        `${MARK} netdev`, "Inter-|   Receive |  Transmit", " face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed", `  eth0: ${n * 1000} 0 0 0 0 0 0 0 ${n * 1000} 0 0 0 0 0 0 0`,
        `${MARK} route`, "Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT", "eth0 00000000 0100000A 0003 0 0 0 00000000 0 0 0",
        `${MARK} procs`, "1 5 1000 faked",
        `${MARK} end`, ""
    ].join("\n");
}

function start() {
    // ssh2 now and then writes an ed25519 key that it cannot read back (about 1 in 200), so a
    // new one is made until it can
    let hostKey;
    do hostKey = utils.generateKeyPairSync("ed25519").private;
    while (utils.parseKey(hostKey) instanceof Error);
    const timers = new Set();
    const server = new Server({ hostKeys: [hostKey] }, client => {
        client.on("error", () => {});
        client.on("authentication", ctx => ctx.method === "password" && ctx.password === PASSWORD ? ctx.accept() : ctx.reject(["password"]));
        client.on("ready", () => client.on("session", accept => {
            const session = accept();
            session.on("pty", ok => ok && ok());
            session.on("window-change", ok => ok && ok());
            session.on("env", ok => ok && ok());
            session.on("shell", ok => { const s = ok(); s.write("fake$ "); s.on("data", d => s.write(d)); s.on("error", () => {}); });
            session.on("exec", (ok, no, info) => {
                if (!info.command.includes(MARK)) return no && no();
                const s = ok();
                let n = 1;
                s.write(`${MARK} pagesize 4096\n${MARK} hostname fake\n${MARK} cpus 1\n${MARK} model Fake CPU\n${MARK} stat0\ncpu 0 0 0 0 0 0 0 0 0 0\ncpu0 0 0 0 0 0 0 0 0 0 0\n`);
                s.write(sample(n));
                const timer = setInterval(() => s.write(sample(++n)), 1000);
                timers.add(timer);
                const stop = () => { clearInterval(timer); timers.delete(timer); };
                s.on("close", stop);
                s.on("error", stop);
            });
        }));
    });
    return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({
        port: server.address().port,
        password: PASSWORD,
        close: () => { timers.forEach(clearInterval); server.close(); }
    })));
}

module.exports = { start };
