// Adds the shell integration (assets/shell-integration) to local shells, so the terminal can
// tell commands, their output and exit codes apart. The user's startup files are read as
// usual. Shells started with arguments from the settings are left alone.
const fs = require("fs");
const path = require("path");

const SOURCE = path.join(__dirname, "..", "..", "assets", "shell-integration");

// The scripts are copied to the settings folder: shells cannot read files inside app.asar
function copyScripts(targetDir) {
    const copy = (from, to) => {
        fs.mkdirSync(to, { recursive: true });
        for (const name of fs.readdirSync(from)) {
            const src = path.join(from, name), dst = path.join(to, name);
            if (fs.statSync(src).isDirectory()) copy(src, dst);
            else fs.writeFileSync(dst, fs.readFileSync(src));
        }
    };
    copy(SOURCE, targetDir);
}

// { args, env } to start `shell` with, or null when there is no integration for it
function integrate(shell, env, dir, platform = process.platform) {
    const name = path.basename(String(shell).replace(/\\/g, "/")).toLowerCase().replace(/\.exe$/, "");
    const add = extra => Object.assign({}, env, extra);
    switch (name) {
        case "bash":
            if (platform === "win32") return null;
            return { args: ["--rcfile", path.join(dir, "rc.bash")], env: add({}) };
        case "zsh":
            return { args: ["--login"], env: add({ EXDEXEX_ZDOTDIR: env.ZDOTDIR || "", ZDOTDIR: path.join(dir, "zsh") }) };
        case "fish":
            return {
                args: ["--login"],
                env: add({
                    EXDEXEX_XDG_DATA_DIRS: env.XDG_DATA_DIRS || "",
                    XDG_DATA_DIRS: `${path.join(dir, "fish")}:${env.XDG_DATA_DIRS || "/usr/local/share:/usr/share"}`
                })
            };
        case "pwsh":
        case "powershell": {
            // Read as text: script files may be blocked by the execution policy
            const file = path.join(dir, "hooks.ps1").replace(/'/g, "''");
            return { args: ["-NoExit", "-Command", `Invoke-Expression (Get-Content -Raw -LiteralPath '${file}')`], env: add({}) };
        }
        default:
            return null;
    }
}

module.exports = { SOURCE, copyScripts, integrate };
