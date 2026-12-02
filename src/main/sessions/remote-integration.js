// Installs the shell integration for the signed-in user of an SSH server, and removes it.
//
// The hooks go to ~/.config/exdexex/, and a marked block at the end of ~/.bashrc and ~/.zshrc
// loads them; for fish, one file in ~/.config/fish/conf.d. Installing again replaces the
// block, and removing restores the startup files byte for byte.
const fs = require("fs");
const path = require("path");
const posix = path.posix;
const { SOURCE } = require("./shell-integration.js");

const START = "# >>> exDEXex shell integration >>>";
const END = "# <<< exDEXex shell integration <<<";
// What has to be undone besides the block itself
const NEW_FILE = "# (exDEXex created this file)";
const NEW_LINE = "# (exDEXex added the line break before this block)";

const SHELLS = {
    bash: { rc: ".bashrc", hooks: "hooks.bash" },
    zsh: { rc: ".zshrc", hooks: "hooks.zsh" }
};

// Text of a startup file with the block; text: current content, or null when there is no file
function withBlock(text, hooks) {
    const base = text === null ? null : withoutBlock(text);
    const lines = [START];
    if (base === null) lines.push(NEW_FILE);
    else if (base && !base.endsWith("\n")) lines.push(NEW_LINE);
    lines.push(`[ -r "$HOME/.config/exdexex/${hooks}" ] && . "$HOME/.config/exdexex/${hooks}"`, END);
    return `${base === null ? "" : base && !base.endsWith("\n") ? base + "\n" : base}${lines.join("\n")}\n`;
}

// Content without the block; null when exDEXex created the file and nothing else is in it
function withoutBlock(text) {
    const from = text.indexOf(START);
    const to = text.indexOf(END, from);
    if (from < 0 || to < 0) return text;
    const block = text.slice(from, to);
    let before = text.slice(0, from);
    const after = text.slice(to + END.length).replace(/^\n/, "");
    if (block.includes(NEW_LINE) && before.endsWith("\n")) before = before.slice(0, -1);
    if (block.includes(NEW_FILE) && !before && !after) return null;
    return before + after;
}

// sftp: SftpService. Startup files are handled as bytes (latin1), whatever their encoding.
async function read(sftp, file) {
    const data = await sftp.readBytes(file);
    return data === null ? null : data.toString("latin1");
}

async function targets(sftp) {
    const home = await sftp.home();
    const list = Object.values(SHELLS).map(s => ({ rc: posix.join(home, s.rc), hooks: s.hooks }));
    return { home, list, fish: posix.join(home, ".config/fish/conf.d/exdexex.fish") };
}

// Files that installing would change, for the question to the user
async function plan(sftp) {
    const { home, list, fish } = await targets(sftp);
    const files = [];
    for (const t of list) if (await sftp.readBytes(t.rc) !== null) files.push(t.rc);
    if (!files.length) files.push(list[0].rc);
    if (await sftp.exists(posix.join(home, ".config/fish"))) files.push(fish);
    const installed = (await Promise.all(list.map(t => read(sftp, t.rc)))).some(text => text && text.includes(START)) || await sftp.readBytes(fish) !== null;
    return { files, installed };
}

async function install(sftp) {
    const { home, list, fish } = await targets(sftp);
    const { files } = await plan(sftp);
    const dir = posix.join(home, ".config/exdexex");
    await sftp.mkdirs(dir);
    for (const t of list) {
        if (!files.includes(t.rc)) continue;
        await sftp.writeTextAtomic(posix.join(dir, t.hooks), fs.readFileSync(path.join(SOURCE, t.hooks)));
        await sftp.writeTextAtomic(t.rc, Buffer.from(withBlock(await read(sftp, t.rc), t.hooks), "latin1"));
    }
    if (files.includes(fish)) {
        await sftp.mkdirs(posix.dirname(fish));
        await sftp.writeTextAtomic(fish, fs.readFileSync(path.join(SOURCE, "fish/fish/vendor_conf.d/exdexex.fish")));
    }
    return files;
}

async function remove(sftp) {
    const { home, list, fish } = await targets(sftp);
    const changed = [];
    for (const t of list) {
        const text = await read(sftp, t.rc);
        if (text === null || !text.includes(START)) continue;
        const rest = withoutBlock(text);
        if (rest === null) await sftp.remove(t.rc);
        else await sftp.writeTextAtomic(t.rc, Buffer.from(rest, "latin1"));
        changed.push(t.rc);
    }
    for (const file of [fish, ...list.map(t => posix.join(home, ".config/exdexex", t.hooks))]) {
        if (await sftp.readBytes(file) === null) continue;
        await sftp.remove(file);
        changed.push(file);
    }
    // Only when nothing else is in it
    await sftp.remove(posix.join(home, ".config/exdexex")).catch(() => {});
    return changed;
}

module.exports = { withBlock, withoutBlock, plan, install, remove };
