// exdexex-tui management commands: autostart on SSH login, GeoIP database, status.
// The login hook (launch.sh) reads the same files, so they stay simple flag files.
const fs = require("fs");
const path = require("path");
const { configDir } = require("./state.js");
const { tr } = require("./text.js");

const SYSTEM_DIR = "/etc/exdexex";
const FILES = {
    systemOn: path.join(SYSTEM_DIR, "tui-autostart"),
    systemBlock: path.join(SYSTEM_DIR, "tui-disabled"),
    userOn: () => path.join(configDir(), "tui-autostart-on"),
    userOff: () => path.join(configDir(), "tui-autostart-off"),
    failures: () => path.join(configDir(), "tui-failures")
};

function touch(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
}

function remove(file) {
    try { fs.unlinkSync(file); } catch (e) { if (e.code !== "ENOENT") throw e; }
}

// Same decision as launch.sh, for --status
function autostartDecision() {
    const exists = f => fs.existsSync(f);
    const root = process.getuid && process.getuid() === 0;
    if (exists(FILES.systemBlock)) return [false, tr("manage.why.blocked", { file: FILES.systemBlock })];
    if (exists(FILES.userOff())) return [false, tr("manage.why.userOff")];
    if (exists(FILES.userOn())) return [true, tr("manage.why.userOn")];
    if (exists(FILES.systemOn)) {
        if (root) return [false, tr("manage.why.rootExcluded")];
        return [true, tr("manage.why.systemOn")];
    }
    return [false, tr("manage.why.default")];
}

async function run(args, version) {
    const user = args.includes("--user");
    const cmd = args.find(a => a.startsWith("--") && a !== "--user");
    const out = s => process.stdout.write(s + "\n");
    try {
        switch (cmd) {
            case "--enable-autostart":
                if (user) {
                    remove(FILES.userOff());
                    touch(FILES.userOn());
                    out(tr("manage.enabledUser"));
                } else {
                    touch(FILES.systemOn);
                    out(tr("manage.enabledSystem"));
                }
                return 0;
            case "--disable-autostart":
                if (user) {
                    remove(FILES.userOn());
                    touch(FILES.userOff());
                    out(tr("manage.disabledUser"));
                } else {
                    remove(FILES.systemOn);
                    out(tr("manage.disabledSystem"));
                }
                return 0;
            case "--reset":
                remove(FILES.failures());
                out(tr("manage.reset"));
                return 0;
            case "--update-geoip": {
                const { updateDatabase } = require("./geo.js");
                out(tr("manage.downloaded", { file: await updateDatabase() }));
                return 0;
            }
            case "--status": {
                const [on, why] = autostartDecision();
                const { dbPath } = require("./geo.js");
                const db = dbPath();
                out(`exdexex-tui ${version}`);
                out(tr("manage.status.autostart", { state: on ? tr("manage.on") : tr("manage.off"), why }));
                out(tr("manage.status.geoip", { file: db || tr("manage.status.geoipMissing") }));
                if (fs.existsSync(FILES.failures())) out(tr("manage.status.failures", { file: FILES.failures() }));
                return 0;
            }
            case "--check-update":
            case "--update":
                try {
                    return await update(cmd === "--update", version, out);
                } catch (e) {
                    process.stderr.write(tr("manage.update.failed", { error: e.message }) + "\n");
                    return 1;
                }
            default:
                out(tr("manage.help", { blockFile: FILES.systemBlock }));
                return cmd === "--help" || cmd === "-h" ? 0 : 2;
        }
    } catch (e) {
        if (e.code === "EACCES" || e.code === "EPERM") {
            process.stderr.write(tr("manage.permissionDenied", { file: e.path || "" }) + "\n");
            return 1;
        }
        process.stderr.write(`${e.message}\n`);
        return 1;
    }
}

// --check-update compares versions; --update also downloads the matching .deb, checks its
// SHA-256 digest and installs it with dpkg (through sudo unless already root)
async function update(install, version, out) {
    const updater = require("../update.js");
    const r = await updater.check(version);
    out(tr("manage.update.current", { version }));
    out(tr("manage.update.latest", { version: r.latest.version, url: r.latest.url }));
    if (!r.newer) {
        out(tr("manage.update.upToDate"));
        return 0;
    }
    if (r.kind !== "deb") {
        out(tr("manage.update.notDeb", { url: r.latest.url }));
        return install ? 1 : 0;
    }
    if (!r.asset) {
        out(tr("manage.update.noAsset", { arch: process.arch, url: r.latest.url }));
        return install ? 1 : 0;
    }
    if (!install) {
        out(tr("manage.update.available"));
        return 0;
    }

    out(tr("manage.update.downloading", { name: r.asset.name }));
    const tty = process.stdout.isTTY;
    let lastPct = -1;
    const file = await updater.download(r.asset, (received, total) => {
        const pct = total ? Math.floor(received * 100 / total) : 0;
        if (pct === lastPct || (!tty && pct % 25 !== 0)) return;
        lastPct = pct;
        process.stdout.write(tty ? `\r  ${pct}%` : `  ${pct}%\n`);
    });
    if (tty) process.stdout.write("\n");
    if (r.asset.sha256) out(tr("manage.update.verified"));

    const root = process.getuid && process.getuid() === 0;
    const argv = root ? ["dpkg", "-i", file] : ["sudo", "dpkg", "-i", file];
    const quote = a => /^[\w./:-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`;
    out(tr("manage.update.installing", { command: argv.map(quote).join(" ") }));
    const res = require("child_process").spawnSync(argv[0], argv.slice(1), { stdio: "inherit" });
    if (res.error || res.status !== 0) {
        process.stderr.write(tr("manage.update.failed", { error: res.error ? res.error.message : `exit ${res.status}` }) + "\n");
        process.stderr.write(tr("manage.update.manual", { command: `sudo dpkg -i ${quote(file)}` }) + "\n");
        return 1;
    }
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    out(tr("manage.update.done", { version: r.latest.version }));
    return 0;
}

module.exports = { run, autostartDecision, FILES };
