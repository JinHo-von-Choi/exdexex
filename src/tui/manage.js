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


module.exports = { run, autostartDecision, FILES };
