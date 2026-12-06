// Backups of files replaced on servers without the OpenSSH rename extension.
//
// There the original is renamed to "<name>.exdexex-bak" while the new file takes its name,
// and the backup is removed at the end. When the connection drops in between, the backup
// stays on the server. Each backup is written down here before it is made, and the next
// time the host is connected the server is checked for the ones that were left behind.
const fs = require("fs");

const NO_SUCH_FILE = 2;   // SSH_FX_NO_SUCH_FILE

const stat = (sftp, p) => new Promise(res => sftp.stat(p, (err, st) => res(err ? { err } : { st })));

class BackupJournal {
    // file: JSON { hostId: [{ kind, target, backup, temp }] }
    constructor(file) {
        this.file = file;
    }

    // An unreadable list is moved aside to "<file>.corrupt", so that the next write does
    // not replace what it held
    _read() {
        try {
            return JSON.parse(fs.readFileSync(this.file, "utf8"));
        } catch (e) {
            if (e.code === "ENOENT") return {};
            console.warn("Could not read the SFTP backup list, moved to .corrupt:", e.message);
            try { fs.renameSync(this.file, `${this.file}.corrupt`); } catch (err) { console.warn("Could not move the SFTP backup list:", err.message); }
            return {};
        }
    }

    // Written to a temporary file first, so that a crash never leaves half a list
    _write(all) {
        const tmp = `${this.file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }

    _change(hostId, fn) {
        const all = this._read();
        const list = fn(all[hostId] || []);
        if (list.length) all[hostId] = list; else delete all[hostId];
        this._write(all);
    }

    // What replaceRemote() calls before making a backup and after removing it. add() throws
    // when the list cannot be written: the backup is then not made at all.
    // kind: "save" (the editor) or "upload". Without a host there is nothing to record. The
    // temporary file of an upload is not kept: it is removed at the next connection
    // (TransferQueue leftovers), and the uploaded file is still on this computer.
    forHost(hostId, kind) {
        if (!hostId) return null;
        return {
            add: entry => this._change(hostId, list => [
                ...list.filter(e => e.backup !== entry.backup),
                { kind, target: entry.target, backup: entry.backup, temp: kind === "save" ? entry.temp : null }
            ]),
            // A record that cannot be removed only means a backup that is gone is looked for
            // once more at the next connection
            remove: entry => {
                try { this._change(hostId, list => list.filter(e => e.backup !== entry.backup)); } catch (e) { console.warn("Could not update the SFTP backup list:", e.message); }
            }
        };
    }

    has(hostId) {
        return (this._read()[hostId] || []).length > 0;
    }

    // Backups of this host still on the server, as { kind, target, backup, temp, replaced }.
    // replaced: the new file has the original name and the backup holds the old content;
    // otherwise the original name is missing and the backup holds the original. temp is the
    // file with the content being saved, when it is still there. Reported backups are taken
    // off the list; backups that are gone are dropped without a report.
    async check(hostId, sftp) {
        const found = [];
        for (const entry of this._read()[hostId] || []) {
            const backup = await stat(sftp, entry.backup);
            if (backup.err) {
                if (backup.err.code !== NO_SUCH_FILE) break;   // connection trouble: try again next time
                this.forHost(hostId).remove(entry);
                continue;
            }
            const target = await stat(sftp, entry.target);
            if (target.err && target.err.code !== NO_SUCH_FILE) break;
            const temp = entry.temp ? await stat(sftp, entry.temp) : { err: true };
            found.push({
                kind: entry.kind, target: entry.target, backup: entry.backup,
                temp: temp.err ? null : entry.temp, replaced: !target.err
            });
            this.forHost(hostId).remove(entry);
        }
        return found;
    }
}

module.exports = { BackupJournal };
