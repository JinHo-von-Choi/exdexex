class Netstat {
    constructor(parentId) {
        if (!parentId) throw "Missing parameters";

        // Create DOM
        this.parent = document.getElementById(parentId);
        this.parent.innerHTML += `<div id="mod_netstat">
            <div id="mod_netstat_inner">
                <h1>${_t("netstat.title")}<i id="mod_netstat_iname"></i></h1>
                <div id="mod_netstat_innercontainer">
                    <div>
                        <h1>${_t("netstat.state")}</h1>
                        <h2>${_t("netstat.unknown")}</h2>
                    </div>
                    <div>
                        <h1>IPv4</h1>
                        <h2>--.--.--.--</h2>
                    </div>
                    <div>
                        <h1>PING</h1>
                        <h2>--ms</h2>
                    </div>
                </div>
            </div>
        </div>`;

        this.offline = false;
        this.lastconn = {finished: false}; // Prevent geoip lookup attempt until maxminddb is loaded
        this.iface = null;
        this.failedAttempts = {};
        this.runsBeforeGeoIPUpdate = 0;

        // Result of the HTTPS reachability check used when the TCP ping is blocked
        this._httpsCheck = {ok: false, at: 0};

        // Init updaters
        this.updateInfo();
        this.infoUpdater = setInterval(() => {
            this.updateInfo();
        }, 2000);

        // GeoIP lookups run in the main process, which downloads and opens the database.
        // Without it the globe shows no location, but the external IP lookup and the
        // online check still run.
        this.geoLookup = {
            get: ip => host.geoip(ip)
        };
        host.geoipReady().finally(() => {
            this.lastconn.finished = true;
        });
    }
    // networkInterfaces() runs external commands per interface and can take seconds of
    // CPU on machines with many interfaces, so the list is refreshed at most every 30s.
    // The online check below still runs on every update.
    getInterfaces() {
        if (this._ifaces && Date.now() - this._ifaces.at < 30000) return Promise.resolve(this._ifaces.data);
        return window.si.networkInterfaces().then(data => {
            this._ifaces = {data, at: Date.now()};
            return data;
        });
    }
    updateInfo() {
        if (this._updating) return;
        this._updating = true;
        if (window.hud && window.hud.isRemote) {
            this.updateRemote().catch(e => {
                console.warn("Network status: remote update failed", e);
            }).finally(() => {
                this._updating = false;
            });
            return;
        }
        this.getInterfaces().then(async data => {
            let offline = false;

            if (!Array.isArray(data) || data.length === 0) {
                this.showNoConnection();
                return;
            }
            let net = data[0];
            let netID = 0;

            if (typeof window.settings.iface === "string") {
                while (net.iface !== window.settings.iface) {
                    netID++;
                    if (data[netID]) {
                        net = data[netID];
                    } else {
                        // No detected interface has the custom iface name, fallback to automatic detection on next loop
                        window.settings.iface = false;
                        return false;
                    }
                }
            } else {
                // Find the first external, IPv4 connected networkInterface that has a MAC address set

                while (net.operstate !== "up" || net.internal === true || net.ip4 === "" || net.mac === "") {
                    netID++;
                    if (data[netID]) {
                        net = data[netID];
                    } else {
                        // No external connection
                        this.showNoConnection();
                        return;
                    }
                }
            }

            if (net.ip4 !== this.internalIPv4) this.runsBeforeGeoIPUpdate = 0;

            this.iface = net.iface;
            this.internalIPv4 = net.ip4;
            document.getElementById("mod_netstat_iname").innerText = _t("netstat.interface", { name: net.iface });

            if (net.ip4 === "127.0.0.1") {
                offline = true;
            } else {
                if (this.runsBeforeGeoIPUpdate === 0 && this.lastconn.finished) {
                    // fetch() goes through Chromium's network stack, which follows the
                    // system proxy configuration
                    this.lastconn = {finished: false};
                    fetch("https://myexternalip.com/json", {cache: "no-store", signal: AbortSignal.timeout(10000)}).then(res => {
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        return res.json();
                    }).then(data => {
                        let record = this.geoLookup.get(data.ip);
                        this.ipinfo = {
                            ip: data.ip,
                            geo: (record && record.location) ? record.location : null
                        };

                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2").innerText = String(data.ip);

                        this.runsBeforeGeoIPUpdate = 10;
                    }).catch(e => {
                        this.failedAttempts[e] = (this.failedAttempts[e] || 0) + 1;
                        if (this.failedAttempts[e] > 2) return;
                        host.log("note", "NetStat: Could not get the external IP from myexternalip.com");
                        host.log("debug", `Error: ${e}`);
                    }).finally(() => {
                        this.lastconn = {finished: true};
                    });
                } else if (this.runsBeforeGeoIPUpdate !== 0) {
                    this.runsBeforeGeoIPUpdate = this.runsBeforeGeoIPUpdate - 1;
                }

                let p = await this.ping(window.settings.pingAddr || "1.1.1.1", 80, net.ip4).catch(() => { offline = true });

                // Networks that block direct connections (e.g. behind a proxy) still count
                // as online when an HTTPS request gets through. Checked at most every 15s.
                if (offline) {
                    offline = !(await this.httpsReachable());
                    p = null;
                }

                this.offline = offline;
                if (offline) {
                    document.querySelector("#mod_netstat_innercontainer > div:first-child > h2").textContent = _t("net.offline");
                    document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2").innerHTML = "--.--.--.--";
                    document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2").innerHTML = "--ms";
                } else {
                    document.querySelector("#mod_netstat_innercontainer > div:first-child > h2").textContent = _t("net.online");
                    document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2").innerHTML = (p === null) ? "--ms" : Math.round(p)+"ms";
                }
            }
        }).catch(e => {
            console.warn("Network status: update failed", e);
        }).finally(() => {
            this._updating = false;
        });
    }
    // While an SSH pane has the focus: the server's address and location, and the round
    // trip time through the SSH connection
    async updateRemote() {
        const route = await window.hud.firstHop();
        if (!route) return;
        const snap = window.hud.snapshot;
        this.iface = snap && snap.network.iface ? snap.network.iface : null;
        const tunnels = (await window.exdex.tunnels.list()).filter(t => t.active && t.hostId === route.target.id);
        const tunnelText = tunnels.length ? ` \u00b7 ${_t("netstat.tunnels", { n: tunnels.length })}` : "";
        document.getElementById("mod_netstat_iname").innerText = _t("netstat.interface", { name: `${this.iface || "--"} @ ${route.target.label}` }) + tunnelText;

        const targetIp = /^\d+\.\d+\.\d+\.\d+$/.test(route.target.hostname) ? route.target.hostname : await host.lookup(route.target.hostname);
        // Round trip through the SSH connection, measured by the remote collector
        const rtt = snap ? snap.network.rttMs : null;

        this.offline = false;
        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2").textContent = "SSH";
        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2").innerText = targetIp || route.target.hostname;
        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2").innerHTML = rtt === null ? "--ms" : Math.round(rtt) + "ms";

        // The globe shows the server; private addresses have no location, so the last hop
        // with a public address is used
        const located = [targetIp, ...[...route.chain].reverse().slice(1).map(h => h.hostname)]
            .map(ip => ip && this.geoLookup ? { ip, record: this.geoLookup.get(ip) } : null)
            .find(x => x && x.record && x.record.location);
        this.ipinfo = { ip: targetIp, geo: located ? located.record.location : null };
        this.runsBeforeGeoIPUpdate = 0;   // back on a local pane, look up this computer again
    }

    // Shown when there is no interface to report on
    showNoConnection() {
        this.iface = null;
        this.offline = true;
        document.getElementById("mod_netstat_iname").innerText = _t("netstat.interface", { name: `(${_t("net.offline")})` });
        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2").textContent = _t("net.offline");
        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2").innerHTML = "--.--.--.--";
        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2").innerHTML = "--ms";
    }
    async httpsReachable() {
        if (Date.now() - this._httpsCheck.at < 15000) return this._httpsCheck.ok;
        let ok = await fetch("https://myexternalip.com/json", {method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000)})
            .then(res => res.status > 0)
            .catch(() => false);
        this._httpsCheck = {ok, at: Date.now()};
        return ok;
    }
    // Time to open a TCP connection to target:port, in ms (measured by the main process)
    ping(target, port, local) {
        return host.ping(target, port, local);
    }
}

module.exports = {
    Netstat
};
