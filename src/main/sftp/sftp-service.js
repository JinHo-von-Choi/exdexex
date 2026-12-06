// SFTP on the connection of an SSH session: directory listings, text files for the editor,
// and the file operations of the file panel.
const path = require("path").posix;

const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const S_IFMT = 0o170000, S_IFDIR = 0o040000, S_IFREG = 0o100000, S_IFLNK = 0o120000;

const typeOf = mode => {
    switch (mode & S_IFMT) {
        case S_IFDIR: return "dir";
        case S_IFREG: return "file";
        case S_IFLNK: return "symlink";
        default: return "other";
    }
};

// One SFTP channel per ssh2 client, opened on first use
const channels = new WeakMap();
function sftpOf(client) {
    let p = channels.get(client);
    if (!p) {
        p = new Promise((resolve, reject) => client.sftp((err, sftp) => {
            if (err) { channels.delete(client); return reject(err); }
            sftp.on("close", () => channels.delete(client));
            resolve(sftp);
        }));
        channels.set(client, p);
    }
    return p;
}

const call = (sftp, method, ...args) => new Promise((resolve, reject) => sftp[method](...args, (err, result) => err ? reject(err) : resolve(result)));

// Clean-up requests: true when done. A closed SFTP channel never answers a request, so this
// waits at most 5 s.
const tryCall = (sftp, method, ...args) => Promise.race([
    call(sftp, method, ...args).then(() => true, () => false),
    new Promise(resolve => setTimeout(() => resolve(false), 5000).unref())
]);

// Moves `from` over `to`. With the OpenSSH extension this is one atomic rename. Without
// it, plain SFTP rename refuses an existing target, so the original is moved aside first
// and restored if the second rename fails. journal (BackupJournal.forHost) records the backup
// while it exists, so that one left by a dropped connection is reported at the next one.
async function replaceRemote(sftp, from, to, journal = null) {
    if (typeof sftp.ext_openssh_rename === "function") {
        try {
            await call(sftp, "ext_openssh_rename", from, to);
            return;
        } catch (e) {
            // ssh2: "Server does not support this extended request"
            if (!/not support|unsupported/i.test(e.message)) throw e;
        }
    }
    // A backup an earlier dropped connection left behind keeps its name; this one takes the next
    let backup = `${to}.exdexex-bak`;
    for (let i = 1; await call(sftp, "lstat", backup).then(() => true, () => false); i++) backup = `${to}.exdexex-bak-${i}`;
    const entry = { target: to, backup, temp: from };
    if (journal) journal.add(entry);
    let hadOriginal = true;
    try {
        await call(sftp, "rename", to, backup);
    } catch (e) {
        if (journal) journal.remove(entry);
        // There is no original only when the name is free (some servers answer a plain failure
        // instead of SSH_FX_NO_SUCH_FILE); any other refusal stops the save here
        const free = e.code === 2 || await call(sftp, "lstat", to).then(() => false, err => err.code === 2);
        if (!free) throw e;
        hadOriginal = false;
    }
    try {
        await call(sftp, "rename", from, to);
    } catch (e) {
        if (hadOriginal) {
            const restored = await tryCall(sftp, "rename", backup, to);
            if (restored && journal) journal.remove(entry);
        }
        throw e;
    }
    if (hadOriginal) {
        const removed = await tryCall(sftp, "unlink", backup);
        if (removed && journal) journal.remove(entry);
    }
}

class SftpService {
    // journal: BackupJournal.forHost(hostId, "save"), or null
    constructor(client, journal = null) {
        this.client = client;
        this.journal = journal;
    }

    sftp() {
        return sftpOf(this.client);
    }

    async home() {
        return call(await this.sftp(), "realpath", ".");
    }

    // Entries of a directory: { name, path, type, size, mtimeMs, mode }. Symbolic links to
    // directories are reported as "symlink" with target "dir" so the panel can open them.
    async list(dir) {
        const sftp = await this.sftp();
        const entries = await call(sftp, "readdir", dir);
        return Promise.all(entries.filter(e => e.filename !== "." && e.filename !== "..").map(async e => {
            const full = path.join(dir, e.filename);
            const item = { name: e.filename, path: full, type: typeOf(e.attrs.mode), size: e.attrs.size, mtimeMs: e.attrs.mtime * 1000, mode: e.attrs.mode & 0o7777 };
            if (item.type === "symlink") {
                try { item.target = typeOf((await call(sftp, "stat", full)).mode); } catch (err) { item.target = "broken"; }
            }
            return item;
        }));
    }

    // Free space of the file system holding `dir` (OpenSSH statvfs extension), or null
    async diskUsage(dir) {
        const sftp = await this.sftp();
        if (typeof sftp.ext_openssh_statvfs !== "function") return null;
        try {
            const st = await call(sftp, "ext_openssh_statvfs", dir);
            // ssh2 names the fields as in struct statvfs (f_blocks, f_frsize, ...)
            const size = st.f_blocks * st.f_frsize, free = st.f_bavail * st.f_frsize;
            return size > 0 ? { size, used: size - free, use: 100 * (size - free) / size } : null;
        } catch (e) {
            return null;
        }
    }

    async readText(file) {
        const sftp = await this.sftp();
        const st = await call(sftp, "stat", file);
        if (st.size > MAX_TEXT_BYTES) throw new Error(`The file is larger than ${MAX_TEXT_BYTES / 1024 / 1024} MB`);
        return (await call(sftp, "readFile", file)).toString("utf8");
    }

    // Content of a file, or null when there is none
    async readBytes(file) {
        const sftp = await this.sftp();
        try {
            const st = await call(sftp, "stat", file);
            if (st.size > MAX_TEXT_BYTES) throw new Error(`The file is larger than ${MAX_TEXT_BYTES / 1024 / 1024} MB`);
            return await call(sftp, "readFile", file);
        } catch (e) {
            if (e.code === 2) return null;   // SSH_FX_NO_SUCH_FILE
            throw e;
        }
    }

    async exists(target) {
        return call(await this.sftp(), "stat", target).then(() => true, () => false);
    }

    // Creates a folder and the folders above it
    async mkdirs(dir) {
        if (await this.exists(dir)) return;
        if (path.dirname(dir) !== dir) await this.mkdirs(path.dirname(dir));
        await this.mkdir(dir);
    }

    // Saves a text file (a string or bytes) so that an interrupted save leaves either the old or the new content:
    // the text goes to a temporary file next to it, which then replaces the original. The
    // original's permissions are kept, and a symbolic link is followed (the link stays).
    async writeTextAtomic(file, text) {
        const sftp = await this.sftp();
        let target = file, mode = 0o644;
        try {
            target = await call(sftp, "realpath", file);
            mode = (await call(sftp, "stat", target)).mode & 0o7777;
        } catch (e) {
            // new file
        }
        const tmp = path.join(path.dirname(target), `.${path.basename(target)}.exdexex-${process.pid}-${Date.now()}`);
        await call(sftp, "writeFile", tmp, Buffer.isBuffer(text) ? text : Buffer.from(text, "utf8"), { mode });
        try {
            await call(sftp, "chmod", tmp, mode);
            await replaceRemote(sftp, tmp, target, this.journal);
        } catch (e) {
            await tryCall(sftp, "unlink", tmp);
            throw e;
        }
    }

    async mkdir(dir) { return call(await this.sftp(), "mkdir", dir); }
    async rename(from, to) { return call(await this.sftp(), "rename", from, to); }
    async chmod(file, mode) { return call(await this.sftp(), "chmod", file, mode); }

    async remove(target) {
        const sftp = await this.sftp();
        const st = await call(sftp, "lstat", target);
        if (typeOf(st.mode) === "dir") return call(sftp, "rmdir", target);
        return call(sftp, "unlink", target);
    }
}

module.exports = { SftpService, sftpOf, typeOf, replaceRemote };
