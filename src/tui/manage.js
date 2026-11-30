// exdexex-tui management commands: autostart on SSH login, GeoIP database, status.
// The login hook (launch.sh) reads the same files, so they stay simple flag files.
const fs = require("fs");
const path = require("path");
const { configDir } = require("./state.js");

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
    if (exists(FILES.systemBlock)) return [false, `blocked by the administrator (${FILES.systemBlock})`];
    if (exists(FILES.userOff())) return [false, "turned off for this user"];
    if (exists(FILES.userOn())) return [true, "turned on for this user"];
    if (exists(FILES.systemOn)) {
        if (root) return [false, "on for the server, but root is excluded unless turned on for root"];
        return [true, "turned on for the server"];
    }
    return [false, "off (default)"];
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
                    out("exdexex-tui will start on your interactive SSH logins.");
                } else {
                    touch(FILES.systemOn);
                    out("exdexex-tui will start on interactive SSH logins of all users except root.");
                    out("Users can opt out with: exdexex-tui --disable-autostart --user");
                }
                return 0;
            case "--disable-autostart":
                if (user) {
                    remove(FILES.userOn());
                    touch(FILES.userOff());
                    out("exdexex-tui will not start on your SSH logins.");
                } else {
                    remove(FILES.systemOn);
                    out("Server-wide autostart is off. Users who turned it on for themselves still get it.");
                }
                return 0;
            case "--reset":
                remove(FILES.failures());
                out("Cleared the startup failure record; autostart is tried again on the next login.");
                return 0;
            case "--update-geoip": {
                const { updateDatabase } = require("./geo.js");
                out(`Downloaded ${await updateDatabase()}`);
                return 0;
            }
            case "--status": {
                const [on, why] = autostartDecision();
                const { dbPath } = require("./geo.js");
                const db = dbPath();
                out(`exdexex-tui ${version}`);
                out(`autostart on SSH login: ${on ? "on" : "off"} - ${why}`);
                out(`GeoIP database: ${db ? db : "not found (run exdexex-tui --update-geoip)"}`);
                if (fs.existsSync(FILES.failures())) out(`startup failures recorded: see ${FILES.failures()} (clear with --reset)`);
                return 0;
            }
            default:
                out(HELP);
                return cmd === "--help" || cmd === "-h" ? 0 : 2;
        }
    } catch (e) {
        if (e.code === "EACCES" || e.code === "EPERM") {
            process.stderr.write(`Permission denied: ${e.path || ""}. Server-wide settings need root (sudo).\n`);
            return 1;
        }
        process.stderr.write(`${e.message}\n`);
        return 1;
    }
}

const HELP = `Usage: exdexex-tui [options]

Runs the exDEXex interface in the terminal, around a real shell.

Display:
  --braille | --blocks | --ascii   glyphs for graphs and the globe (default: detected)
  --no-intro                       skip the startup animation

Autostart on interactive SSH logins (off by default):
  --enable-autostart [--user]      server-wide (needs root, excludes root) or for you
  --disable-autostart [--user]
  --reset                          clear the record of failed starts
  Skip it once:  ssh -t HOST 'EXDEXEX_TUI=0 exec $SHELL -l'
  Block it for everyone: create ${FILES.systemBlock}

Other:
  --update-geoip                   download the GeoLite2 database used for the globe
  --status                         show the autostart setting and database
  --help

Inside the interface, the menu key (default F12) opens the menu.`;

module.exports = { run, autostartDecision, FILES };
