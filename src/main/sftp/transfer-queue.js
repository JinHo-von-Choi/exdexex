// File transfers between this computer and SSH servers, three at a time.
//
// A download is written to "<name>.part" and renamed when complete; an upload to a hidden
// temporary name on the server, renamed when complete. A cancelled or failed transfer
// removes its partial file. When the connection drops during an upload, the server's
// temporary file cannot be removed then; it is remembered (leftovers file) and removed the
// next time the host is connected.
const EventEmitter = require("events");
const fs = require("fs");
const path = require("path");
const posix = path.posix;
const { randomUUID } = require("crypto");
const { sftpOf, replaceRemote } = require("./sftp-service.js");

const CONCURRENCY = 3;
const PROGRESS_MS = 200;

class TransferQueue extends EventEmitter {
    // leftoversFile: JSON { hostId: [remote paths] }; backups: BackupJournal
    constructor(leftoversFile, backups = null) {
        super();
        this.jobs = [];
        this.leftoversFile = leftoversFile;
        this.backups = backups;
    }

    // direction "download": remote -> local file; "upload": local file -> remote
    add({ direction, client, hostId, remote, local }) {
        const job = {
            id: randomUUID(), direction, hostId, remote, local,
            name: direction === "download" ? posix.basename(remote) : path.basename(local),
            size: 0, done: 0, rate: 0, status: "queued", error: null,
            client, streams: []
        };
        this.jobs.push(job);
        // SFTP streams are not always told when the connection drops; end them here
        client.once("close", () => {
            job.connectionLost = true;
            if (job.status === "queued") {
                job.status = "failed";
                job.error = "The connection was closed";
                this._changed(job);
            } else if (job.status === "running") {
                job.streams.forEach(st => st.destroy(new Error("The connection was closed")));
            }
        });
        this._changed(job);
        this._next();
        return job.id;
    }

    list() {
        return this.jobs.map(j => ({ id: j.id, direction: j.direction, name: j.name, size: j.size, done: j.done, rate: j.rate, status: j.status, error: j.error }));
    }

    cancel(id) {
        const job = this.jobs.find(j => j.id === id);
        if (!job || !["queued", "running"].includes(job.status)) return false;
        job.cancelled = true;
        if (job.status === "queued") {
            job.status = "cancelled";
            this._changed(job);
        } else {
            job.streams.forEach(s => s.destroy(new Error("cancelled")));
        }
        return true;
    }

    // Removes finished jobs from the list
    clear() {
        this.jobs = this.jobs.filter(j => ["queued", "running"].includes(j.status));
        this.emit("update", this.list());
    }

    _changed(job) {
        const now = Date.now();
        if (job.status === "running" && job._lastEmit && now - job._lastEmit < PROGRESS_MS) return;
        job._lastEmit = now;
        this.emit("update", this.list());
    }

    _next() {
        while (this.jobs.filter(j => j.status === "running").length < CONCURRENCY) {
            const job = this.jobs.find(j => j.status === "queued");
            if (!job) return;
            job.status = "running";
            this._run(job).then(() => {
                job.status = "done";
            }, err => {
                job.status = job.cancelled ? "cancelled" : "failed";
                job.error = job.cancelled ? null : err.message;
            }).finally(() => {
                job.streams = [];
                job.client = null;
                job._lastEmit = 0;
                this._changed(job);
                this._next();
            });
        }
    }

    async _run(job) {
        const sftp = await sftpOf(job.client);
        const started = Date.now();
        const progress = n => {
            job.done += n;
            job.rate = job.done / Math.max(0.001, (Date.now() - started) / 1000);
            this._changed(job);
        };
        if (job.direction === "download") {
            job.size = (await new Promise((res, rej) => sftp.stat(job.remote, (e, st) => e ? rej(e) : res(st)))).size;
            const part = `${job.local}.part`;
            await this._pipe(job, sftp.createReadStream(job.remote), fs.createWriteStream(part), progress)
                .catch(err => { fs.rmSync(part, { force: true }); throw err; });
            fs.renameSync(part, job.local);
        } else {
            const local = fs.statSync(job.local);
            job.size = local.size;
            const tmp = posix.join(posix.dirname(job.remote), `.${posix.basename(job.remote)}.exdexex-upload-${Date.now()}`);
            this._remember(job.hostId, tmp, true);
            try {
                // The new file gets the local file's permissions, as with OpenSSH's sftp "put"
                // (ssh2's default, 0666, would leave it writable by everyone under umask 0)
                await this._pipe(job, fs.createReadStream(job.local), sftp.createWriteStream(tmp, { mode: local.mode & 0o777 }), progress);
                // Replaces a file of the same name (plain SFTP rename would refuse it)
                await replaceRemote(sftp, tmp, job.remote, this.backups && this.backups.forHost(job.hostId, "upload"));
            } catch (err) {
                // Removed now if the connection is still there, otherwise at the next
                // connection. A closed SFTP channel never answers, so this waits at most 5 s.
                if (!job.connectionLost) {
                    const removed = await Promise.race([
                        new Promise(res => sftp.unlink(tmp, e => res(!e))),
                        new Promise(res => setTimeout(() => res(false), 5000))
                    ]);
                    if (removed) this._remember(job.hostId, tmp, false);
                }
                throw err;
            }
            this._remember(job.hostId, tmp, false);
        }
    }

    _pipe(job, from, to, progress) {
        job.streams = [from, to];
        return new Promise((resolve, reject) => {
            let settled = false;
            const fail = err => {
                if (settled) return;
                settled = true;
                from.destroy();
                to.destroy();
                reject(err);
            };
            from.on("data", chunk => progress(chunk.length));
            from.on("error", fail);
            to.on("error", fail);
            to.on("close", () => {
                if (settled) return;
                if (job.cancelled) return fail(new Error("cancelled"));
                if (job.done < job.size) return fail(new Error("The transfer ended early"));
                settled = true;
                resolve();
            });
            from.pipe(to);
        });
    }

    // Server temporary files of uploads that may need removing later
    _leftovers() {
        try { return JSON.parse(fs.readFileSync(this.leftoversFile, "utf8")); } catch (e) { return {}; }
    }

    _remember(hostId, remotePath, add) {
        if (!hostId) return;
        const all = this._leftovers();
        const list = new Set(all[hostId] || []);
        if (add) list.add(remotePath); else list.delete(remotePath);
        if (list.size) all[hostId] = [...list]; else delete all[hostId];
        try { fs.writeFileSync(this.leftoversFile, JSON.stringify(all), { mode: 0o600 }); } catch (e) { console.warn("Could not record upload leftovers:", e.message); }
    }

    // Called when a host is connected: removes temporary files of interrupted uploads
    async cleanLeftovers(hostId, client) {
        const paths = this._leftovers()[hostId] || [];
        if (!paths.length) return;
        const sftp = await sftpOf(client);
        for (const p of paths) {
            const err = await new Promise(res => sftp.unlink(p, e => res(e)));
            if (!err || /no such file/i.test(err.message)) this._remember(hostId, p, false);
        }
    }
}

module.exports = { TransferQueue };
