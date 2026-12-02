// Port forwarding over SSH connections:
//   local   (-L) a port on this computer leads to dstHost:dstPort as seen from the server
//   remote  (-R) a port on the server leads to dstHost:dstPort as seen from this computer
//   dynamic (-D) a SOCKS5 proxy on this computer; connections leave from the server
//
// Listeners bind to 127.0.0.1 unless the tunnel says otherwise (the user is warned in the
// window). A tunnel keeps its SSH connection open (also when its tab is closed) until it is
// stopped or the connection drops.
const EventEmitter = require("events");
const net = require("net");

const SOCKS_HANDSHAKE_MS = 10000;
const MAX_CONNECTIONS = 256;

class Tunnel extends EventEmitter {
    // spec: { id, type, bindHost, bindPort, dstHost, dstPort }; conn: SshConnection (ready)
    constructor(spec, conn) {
        super();
        this.spec = spec;
        this.conn = conn;
        this.client = conn.client;
        this.server = null;
        this.sockets = new Set();
        this.bytesIn = 0;
        this.bytesOut = 0;
        this.active = false;
        this.error = null;
        this.lost = false;
        this._onClose = () => {
            this.lost = this.active;
            this.stop("The SSH connection was closed");
        };
        this.client.once("close", this._onClose);
    }

    status() {
        return {
            id: this.spec.id, type: this.spec.type, active: this.active, error: this.error,
            bind: `${this.spec.bindHost || "127.0.0.1"}:${this.boundPort || this.spec.bindPort}`,
            destination: this.spec.type === "dynamic" ? "SOCKS5" : `${this.spec.dstHost}:${this.spec.dstPort}`,
            connections: this.sockets.size, bytesIn: this.bytesIn, bytesOut: this.bytesOut
        };
    }

    // Counts bytes both ways. The end of one side reaches the other through the pipes (an
    // SSH channel then sends EOF); when one side closes, the other is closed too. SSH
    // channels are closed with close(), which tells the server; destroy() would not.
    _join(a, b) {
        this.sockets.add(a);
        a.on("data", d => { this.bytesOut += d.length; });
        b.on("data", d => { this.bytesIn += d.length; });
        const shut = x => { if (typeof x.close === "function" && !(x instanceof net.Socket)) x.close(); else x.destroy(); };
        let done = false;
        const end = () => {
            if (done) return;
            done = true;
            shut(a); shut(b);
            this.sockets.delete(a);
            this.emit("change");
        };
        a.on("close", end); b.on("close", end);
        a.on("error", end); b.on("error", end);
        a.pipe(b).pipe(a);
        this.emit("change");
    }

    async start() {
        const s = this.spec;
        const bindHost = s.bindHost || "127.0.0.1";
        if (s.type === "remote") {
            await new Promise((resolve, reject) => this.client.forwardIn(bindHost, s.bindPort, (err, port) => {
                if (err) return reject(err);
                // The server reports the port only when port 0 (any) was asked for
                this.boundPort = port || s.bindPort;
                resolve();
            }));
            this._onTcp = (info, accept, reject) => {
                // Only connections for this tunnel's port; anything else the server sends is refused
                if (info.destPort !== this.boundPort || info.destIP !== bindHost) return;
                if (this.sockets.size >= MAX_CONNECTIONS) return reject();
                const local = net.connect(s.dstPort, s.dstHost);
                local.once("connect", () => this._join(accept(), local));
                local.once("error", () => reject());
            };
            this.client.on("tcp connection", this._onTcp);
        } else {
            this.server = net.createServer(socket => {
                if (this.sockets.size >= MAX_CONNECTIONS) return socket.destroy();
                if (s.type === "local") this._forward(socket, s.dstHost, s.dstPort);
                else this._socks(socket);
            });
            await new Promise((resolve, reject) => {
                this.server.once("error", reject);
                this.server.listen(s.bindPort, bindHost, () => {
                    this.boundPort = this.server.address().port;
                    resolve();
                });
            });
        }
        this.active = true;
        this.error = null;
        this.emit("change");
    }

    _forward(socket, host, port, onReady) {
        socket.pause();
        this.client.forwardOut(socket.remoteAddress || "127.0.0.1", socket.remotePort || 0, host, port, (err, stream) => {
            if (onReady) onReady(err);
            if (err) return socket.destroy();
            socket.resume();
            this._join(socket, stream);
        });
    }

    // SOCKS5 (RFC 1928): no authentication, CONNECT only, IPv4 / domain / IPv6 addresses
    _socks(socket) {
        let buf = Buffer.alloc(0), stage = "greeting";
        const timer = setTimeout(() => socket.destroy(), SOCKS_HANDSHAKE_MS);
        const reply = code => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]);
        const onData = chunk => {
            buf = Buffer.concat([buf, chunk]);
            if (stage === "greeting") {
                if (buf.length < 2) return;
                if (buf[0] !== 5) return socket.destroy();
                const n = buf[1];
                if (buf.length < 2 + n) return;
                const methods = buf.subarray(2, 2 + n);
                buf = buf.subarray(2 + n);
                if (!methods.includes(0)) { socket.end(Buffer.from([5, 0xff])); return; }
                socket.write(Buffer.from([5, 0]));
                stage = "request";
            }
            if (stage === "request") {
                if (buf.length < 5) return;
                if (buf[0] !== 5) return socket.destroy();
                const cmd = buf[1], atyp = buf[3];
                let host, offset;
                if (atyp === 1) { if (buf.length < 10) return; host = [...buf.subarray(4, 8)].join("."); offset = 8; }
                else if (atyp === 3) { const len = buf[4]; if (buf.length < 7 + len) return; host = buf.subarray(5, 5 + len).toString("utf8"); offset = 5 + len; }
                else if (atyp === 4) { if (buf.length < 22) return; host = buf.subarray(4, 20).toString("hex").match(/.{4}/g).join(":"); offset = 20; }
                else { socket.end(reply(8)); return; }
                const port = buf.readUInt16BE(offset);
                const rest = buf.subarray(offset + 2);
                if (cmd !== 1) { socket.end(reply(7)); return; }
                stage = "connecting";
                clearTimeout(timer);
                socket.removeListener("data", onData);
                this._forward(socket, host, port, err => {
                    if (err) { socket.end(reply(/refused/i.test(err.message) ? 5 : 1)); return; }
                    socket.write(reply(0));
                    if (rest.length) socket.unshift(rest);
                });
            }
        };
        socket.on("data", onData);
        socket.on("error", () => socket.destroy());
        socket.on("close", () => clearTimeout(timer));
    }

    stop(error = null) {
        if (this.stopped) return;
        this.stopped = true;
        this.active = false;
        this.error = error;
        this.client.removeListener("close", this._onClose);
        if (this._onTcp) {
            this.client.removeListener("tcp connection", this._onTcp);
            try { this.client.unforwardIn(this.spec.bindHost || "127.0.0.1", this.boundPort, () => {}); } catch (e) { /* connection already gone */ }
        }
        if (this.server) { this.server.close(); this.server = null; }
        this.sockets.forEach(s => s.destroy());
        this.sockets.clear();
        this.conn.release();
        this.emit("change");
    }
}

class TunnelManager extends EventEmitter {
    constructor() {
        super();
        this.tunnels = new Map();   // tunnel id -> Tunnel
    }

    // conn: an SshConnection the tunnel may keep (its reference is released on stop)
    async start(hostId, spec, conn) {
        if (this.tunnels.has(spec.id) && this.tunnels.get(spec.id).active) return;
        const t = new Tunnel(spec, conn);
        t.hostId = hostId;
        t.on("change", () => this.emit("change", this.list()));
        this.tunnels.set(spec.id, t);
        try {
            await t.start();
        } catch (e) {
            t.stop(e.message);
            throw e;
        }
    }

    stop(id) {
        const t = this.tunnels.get(id);
        if (!t) return;
        t.lost = false;
        t.stop();
    }

    // Ids of the tunnels of a host that stopped because their connection dropped. Each is
    // handed out once, to the first pane of the host that is connected again.
    takeLost(hostId) {
        const lost = [...this.tunnels.values()].filter(t => t.hostId === hostId && t.lost && !t.active);
        lost.forEach(t => { t.lost = false; });
        return lost.map(t => t.spec.id);
    }

    list() {
        return [...this.tunnels.values()].map(t => Object.assign({ hostId: t.hostId }, t.status()));
    }
}

module.exports = { TunnelManager, Tunnel };
