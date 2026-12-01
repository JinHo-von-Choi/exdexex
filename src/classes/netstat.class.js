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

        // Init GeoIP integrated backend
        this.geoLookup = {
            get: () => null
        };
        let geolite2 = require("geolite2-redist");
        let maxmind = require("maxmind");
        // The databases are stored in the config dir: the default location inside the
        // package is read-only in installed builds
        let geoDir = require("path").join(require("@electron/remote").app.getPath("userData"), "geoIPcache");
        require("fs").mkdirSync(geoDir, {recursive: true});
        geolite2.downloadDbs({path: geoDir, dbList: ["GeoLite2-City"]}).then(() => {
            return geolite2.open('GeoLite2-City', path => {
                return maxmind.open(path);
            }, geoDir);
        }).then(lookup => {
            this.geoLookup = lookup;
        }).catch(e => {
            // Without the GeoIP database the globe shows no location, but the external IP
            // lookup and the online check still run
            let electron = require("electron");
            electron.ipcRenderer.send("log", "note", "NetStat: Could not load the GeoIP database");
            electron.ipcRenderer.send("log", "debug", `Error: ${e}`);
        }).finally(() => {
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
        this.getInterfaces().then(async data => {
            let offline = false;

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
                        // No external connection!
                        this.iface = null;
                        document.getElementById("mod_netstat_iname").innerText = _t("netstat.interface", { name: `(${_t("net.offline")})` });

                        this.offline = true;
                        document.querySelector("#mod_netstat_innercontainer > div:first-child > h2").textContent = _t("net.offline");
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(2) > h2").innerHTML = "--.--.--.--";
                        document.querySelector("#mod_netstat_innercontainer > div:nth-child(3) > h2").innerHTML = "--ms";
                        break;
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
                        let electron = require("electron");
                        electron.ipcRenderer.send("log", "note", "NetStat: Could not get the external IP from myexternalip.com");
                        electron.ipcRenderer.send("log", "debug", `Error: ${e}`);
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
    async httpsReachable() {
        if (Date.now() - this._httpsCheck.at < 15000) return this._httpsCheck.ok;
        let ok = await fetch("https://myexternalip.com/json", {method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000)})
            .then(res => res.status > 0)
            .catch(() => false);
        this._httpsCheck = {ok, at: Date.now()};
        return ok;
    }
    ping(target, port, local) {
        return new Promise((resolve, reject) => {
            let s = new require("net").Socket();
            let start = process.hrtime();

            s.connect({
                port,
                host: target,
                localAddress: local,
                family: 4
            }, () => {
                let time_arr = process.hrtime(start);
                let time = (time_arr[0] * 1e9 + time_arr[1]) / 1e6;
                resolve(time);
                s.destroy();
            });
            s.on('error', e => {
                s.destroy();
                reject(e);
            });
            s.setTimeout(1900, function() {
                s.destroy();
                reject(new Error("Socket timeout"));
            });
        });
    }
}

module.exports = {
    Netstat
};
