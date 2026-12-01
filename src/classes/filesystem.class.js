class FilesystemDisplay {
    constructor(opts) {
        if (!opts.parentId) throw "Missing options";

        this.cwd = [];
        this.cwd_path = null;
        this.iconcolor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;
        this._formatBytes = (a,b) => {if(0==a)return"0 Bytes";var c=1024,d=b||2,e=["Bytes","KB","MB","GB","TB","PB","EB","ZB","YB"],f=Math.floor(Math.log(a)/Math.log(c));return parseFloat((a/Math.pow(c,f)).toFixed(d))+" "+e[f]};
        this.fileIconsMatcher = require("../assets/misc/file-icons-match.js");
        this.icons = require("../assets/icons/file-icons.json");
        this.edexIcons = {
            theme: {
                width: 24,
                height: 24,
                svg: '<path d="M 17.9994,3.99805L 17.9994,2.99805C 17.9994,2.44604 17.5514,1.99805 16.9994,1.99805L 4.9994,1.99805C 4.4474,1.99805 3.9994,2.44604 3.9994,2.99805L 3.9994,6.99805C 3.9994,7.55005 4.4474,7.99805 4.9994,7.99805L 16.9994,7.99805C 17.5514,7.99805 17.9994,7.55005 17.9994,6.99805L 17.9994,5.99805L 18.9994,5.99805L 18.9994,9.99805L 8.9994,9.99805L 8.9994,20.998C 8.9994,21.55 9.4474,21.998 9.9994,21.998L 11.9994,21.998C 12.5514,21.998 12.9994,21.55 12.9994,20.998L 12.9994,11.998L 20.9994,11.998L 20.9994,3.99805L 17.9994,3.99805 Z"/>'
            },
            themesDir: {
                width: 24,
                height: 24,
                svg: `<path d="m9.9994 3.9981h-6c-1.105 0-1.99 0.896-1.99 2l-0.01 12c0 1.104 0.895 2 2 2h16c1.104 0 2-0.896 2-2v-9.9999c0-1.104-0.896-2-2-2h-8l-1.9996-2z" stroke-width=".2"/><path stroke-linejoin="round" d="m18.8 9.3628v-0.43111c0-0.23797-0.19314-0.43111-0.43111-0.43111h-5.173c-0.23797 0-0.43111 0.19313-0.43111 0.43111v1.7244c0 0.23797 0.19314 0.43111 0.43111 0.43111h5.1733c0.23797 0 0.43111-0.19314 0.43111-0.43111v-0.43111h0.43111v1.7244h-4.3111v4.7422c0 0.23797 0.19314 0.43111 0.43111 0.43111h0.86221c0.23797 0 0.43111-0.19314 0.43111-0.43111v-3.879h3.449v-3.4492z" stroke-width=".086221" fill="${window.theme.colors.light_black}"/>`
            },
            kblayout: {
                width: 24,
                height: 24,
                svg: '<path d="M 18.9994,9.99807L 16.9994,9.99807L 16.9994,7.99807L 18.9994,7.99807M 18.9994,12.9981L 16.9994,12.9981L 16.9994,10.9981L 18.9994,10.9981M 15.9994,9.99807L 13.9994,9.99807L 13.9994,7.99807L 15.9994,7.99807M 15.9994,12.9981L 13.9994,12.9981L 13.9994,10.9981L 15.9994,10.9981M 15.9994,16.9981L 7.99941,16.9981L 7.99941,14.9981L 15.9994,14.9981M 6.99941,9.99807L 4.99941,9.99807L 4.99941,7.99807L 6.99941,7.99807M 6.99941,12.9981L 4.99941,12.9981L 4.99941,10.9981L 6.99941,10.9981M 7.99941,10.9981L 9.99941,10.9981L 9.99941,12.9981L 7.99941,12.9981M 7.99941,7.99807L 9.99941,7.99807L 9.99941,9.99807L 7.99941,9.99807M 10.9994,10.9981L 12.9994,10.9981L 12.9994,12.9981L 10.9994,12.9981M 10.9994,7.99807L 12.9994,7.99807L 12.9994,9.99807L 10.9994,9.99807M 19.9994,4.99807L 3.99941,4.99807C 2.89441,4.99807 2.0094,5.89406 2.0094,6.99807L 1.99941,16.9981C 1.99941,18.1021 2.89441,18.9981 3.99941,18.9981L 19.9994,18.9981C 21.1034,18.9981 21.9994,18.1021 21.9994,16.9981L 21.9994,6.99807C 21.9994,5.89406 21.1034,4.99807 19.9994,4.99807 Z"/>'
            },
            kblayoutsDir: {
                width: 24,
                height: 24,
                svg: `<path d="m9.9994 3.9981h-6c-1.105 0-1.99 0.896-1.99 2l-0.01 12c0 1.104 0.895 2 2 2h16c1.104 0 2-0.896 2-2v-9.9999c0-1.104-0.896-2-2-2h-8l-1.9996-2z" stroke-width=".2"/><path stroke-linejoin="round" d="m17.48 11.949h-1.14v-1.14h1.14m0 2.8499h-1.14v-1.14h1.14m-1.7099-0.56999h-1.14v-1.14h1.14m0 2.8499h-1.14v-1.14h1.14m0 3.4199h-4.56v-1.14h4.56m-5.13-2.85h-1.1399v-1.14h1.14m0 2.8499h-1.1399v-1.14h1.14m0.56998 0h1.14v1.14h-1.14m0-2.8499h1.14v1.14h-1.14m1.7099 0.56999h1.14v1.14h-1.14m0-2.8499h1.14v1.14h-1.14m5.13-2.8494h-9.1199c-0.62982 0-1.1343 0.51069-1.1343 1.14l-0.0057 5.6998c0 0.62925 0.51013 1.14 1.14 1.14h9.1196c0.62925 0 1.14-0.5107 1.14-1.14v-5.6998c0-0.62926-0.5107-1.14-1.14-1.14z" stroke-width="0.114" fill="${window.theme.colors.light_black}"/>`
            },
            settings: {
                width: 24,
                height: 24,
                svg: '<path d="M 11.9994,15.498C 10.0664,15.498 8.49939,13.931 8.49939,11.998C 8.49939,10.0651 10.0664,8.49805 11.9994,8.49805C 13.9324,8.49805 15.4994,10.0651 15.4994,11.998C 15.4994,13.931 13.9324,15.498 11.9994,15.498 Z M 19.4284,12.9741C 19.4704,12.6531 19.4984,12.329 19.4984,11.998C 19.4984,11.6671 19.4704,11.343 19.4284,11.022L 21.5414,9.36804C 21.7294,9.21606 21.7844,8.94604 21.6594,8.73004L 19.6594,5.26605C 19.5354,5.05005 19.2734,4.96204 19.0474,5.04907L 16.5584,6.05206C 16.0424,5.65607 15.4774,5.32104 14.8684,5.06903L 14.4934,2.41907C 14.4554,2.18103 14.2484,1.99805 13.9994,1.99805L 9.99939,1.99805C 9.74939,1.99805 9.5434,2.18103 9.5054,2.41907L 9.1304,5.06805C 8.52039,5.32104 7.95538,5.65607 7.43939,6.05206L 4.95139,5.04907C 4.7254,4.96204 4.46338,5.05005 4.33939,5.26605L 2.33939,8.73004C 2.21439,8.94604 2.26938,9.21606 2.4574,9.36804L 4.5694,11.022C 4.5274,11.342 4.49939,11.6671 4.49939,11.998C 4.49939,12.329 4.5274,12.6541 4.5694,12.9741L 2.4574,14.6271C 2.26938,14.78 2.21439,15.05 2.33939,15.2661L 4.33939,18.73C 4.46338,18.946 4.7254,19.0341 4.95139,18.947L 7.4404,17.944C 7.95639,18.34 8.52139,18.675 9.1304,18.9271L 9.5054,21.577C 9.5434,21.8151 9.74939,21.998 9.99939,21.998L 13.9994,21.998C 14.2484,21.998 14.4554,21.8151 14.4934,21.577L 14.8684,18.9271C 15.4764,18.6741 16.0414,18.34 16.5574,17.9431L 19.0474,18.947C 19.2734,19.0341 19.5354,18.946 19.6594,18.73L 21.6594,15.2661C 21.7844,15.05 21.7294,14.78 21.5414,14.6271L 19.4284,12.9741 Z"/>'
            }
        };

        const container = document.getElementById(opts.parentId);
        container.innerHTML = `
            <h3 class="title"><p>${_t("fs.title")}</p><p id="fs_disp_title_dir"></p></h3>
            <div id="fs_disp_container">
            </div>
            <div id="fs_space_bar">
                <h1>${_t("fs.exitDisplay")}</h1>
                <h3>${_t("fs.calculating")}</h3><progress value="100" max="100"></progress>
            </div>`;
        this.filesContainer = document.getElementById("fs_disp_container");
        this.space_bar = {
            text: document.querySelector("#fs_space_bar > h3"),
            bar: document.querySelector("#fs_space_bar > progress")
        };
        this._diskView = false;
        document.getElementById("fs_space_bar").addEventListener("click", () => {
            if (this._diskView) this.render(this.cwd);
        });
        this.fsBlock = {};
        this.dirpath = "";
        this.failed = false;
        this._noTracking = false;
        this._runNextTick = false;
        this._reading = false;

        this._timer = setInterval(() => {
            if (this._runNextTick === true) {
                this._runNextTick = false;
                this.readFS(this.dirpath);
            }
        }, 1000);

        this.setFailedState = () => {
            this.failed = true;
            container.innerHTML = `
            <h3 class="title"><p>${_t("fs.title")}</p><p id="fs_disp_title_dir">${_t("fs.failed")}</p></h3>
            <h2 id="fs_disp_error">${_t("fs.cwdError")}</h2>`;
        };

        this.followTab = () => {
            // An SSH pane: the panel shows the server's files through SFTP
            const node = window.workspace && window.workspace.focusedNode ? window.workspace.focusedNode() : null;
            const remote = node && node.kind === "ssh" ? { sessionId: node.session, label: node.label } : null;
            const wasRemote = this.remote;
            this.remote = remote;
            if (remote || wasRemote) {
                if (this._fsWatcher) { this._fsWatcher.close(); this._fsWatcher = null; }
                this.failed = false;
            }
            if (remote) return this.followRemote(remote);
            if (wasRemote) this.readFS(window.term[window.currentTerm].cwd || window.settings.cwd);

            // Don't follow tabs when running in detached mode, see #432
            if (this._noTracking) return false;

            let num = window.currentTerm;

            window.term[num].oncwdchange = cwd => {
                // See #501
                if (this._noTracking) return false;

                if (cwd && cwd !== this.cwd_path && window.currentTerm === num) {
                    this.cwd_path = cwd;
                    if (this._fsWatcher) {
                        this._fsWatcher.close();
                    }
                    if (cwd.startsWith("FALLBACK |-- ")) {
                        this.readFS(cwd.slice(13));
                        this._noTracking = true;
                    } else {
                        this.readFS(cwd);
                        this.watchFS(cwd);
                    }
                }
            };
        };

        // The panel follows the shell's directory when the server's shell reports it (OSC 7,
        // see the README); otherwise it starts in the home directory and is moved by clicks
        this.followRemote = async remote => {
            const num = window.currentTerm;
            const term = window.term[num];
            this.remoteFollows = Boolean(term && term.cwd);
            term.oncwdchange = cwd => {
                if (!cwd || window.currentTerm !== num || !this.remote) return;
                this.remoteFollows = true;
                if (cwd !== this.dirpath) this.readFS(cwd);
            };
            clearTimeout(this._remoteRetry);
            let start = term && term.cwd;
            if (!start) {
                try {
                    start = await window.exdex.sftp.home(remote.sessionId);
                } catch (e) {
                    // Not connected yet (the sign-in may still be waiting for the user): try
                    // again while the pane keeps the focus
                    if (this.remote !== remote) return;
                    this.setRemoteMessage(e.message);
                    this._remoteRetry = setTimeout(() => {
                        if (this.remote === remote) this.followRemote(remote);
                    }, 2000);
                    return;
                }
            }
            if (this.remote === remote) this.readFS(start);
        };

        this.setRemoteMessage = text => {
            this.filesContainer.innerHTML = "";
            const msg = document.createElement("h2");
            msg.id = "fs_disp_error";
            msg.textContent = text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
            this.filesContainer.append(msg);
        };

        this.followTab();

        this.watchFS = dir => {
            if (this._fsWatcher) {
                this._fsWatcher.close();
            }
            // The watcher runs in the main process and starts a moment later; closing it
            // before then stops it as soon as it has started
            const watcher = {
                closed: false,
                stop: null,
                close() {
                    this.closed = true;
                    if (this.stop) this.stop();
                }
            };
            this._fsWatcher = watcher;
            // The system may refuse more watchers (ENOSPC: inotify limit) or the folder may
            // not allow it; the list then updates only when the directory changes
            host.watch(dir, eventType => {
                if (eventType != "change") { // #758 - Don't refresh file view if only file contents have changed.
                    this._runNextTick = true;
                }
            }, e => {
                console.warn(`File browser: stopped watching ${dir}: ${e.message}`);
                watcher.close();
                if (this._fsWatcher === watcher) this._fsWatcher = null;
            }).then(stop => {
                watcher.stop = stop;
                if (watcher.closed) stop();
            }, e => {
                console.warn(`File browser: cannot watch ${dir} for changes: ${e.message}`);
                if (this._fsWatcher === watcher) this._fsWatcher = null;
            });
        };

        this.toggleHidedotfiles = () => {
            if (window.settings.hideDotfiles) {
                container.classList.remove("hideDotfiles");
                window.settings.hideDotfiles = false;
            } else {
                container.classList.add("hideDotfiles");
                window.settings.hideDotfiles = true;
            }
        };

        this.toggleListview = () => {
            if (window.settings.fsListView) {
                container.classList.remove("list-view");
                window.settings.fsListView = false;
            } else {
                container.classList.add("list-view");
                window.settings.fsListView = true;
            }
        };

        this.readFS = async dir => {
            if (this.remote) return this.readRemote(dir);
            if (this.failed === true || this._reading) return false;
            this._reading = true;

            document.getElementById("fs_disp_title_dir").innerText = this.dirpath;
            this.filesContainer.setAttribute("class", "");
            this.filesContainer.innerHTML = "";
            if (this._noTracking) {
                document.querySelector("section#filesystem > h3.title > p:first-of-type").innerText = `${_t("fs.title")} - ${_t("fs.detached")}`;
            }

            if (process.platform === "win32" && dir.endsWith(":")) dir = dir+"\\";
            let tcwd = dir;
            // Names with their type, size and date, in one request to the main process
            let content = await host.list(tcwd).catch(err => {
                console.warn(err);
                if (this._noTracking === true && this.dirpath) { // #262
                    this.setFailedState();
                    setTimeout(() => {
                        this.readFS(this.dirpath);
                    }, 1000);
                } else {
                    this.setFailedState();
                }
            });
            if (typeof content === "undefined") {
                this._reading = false;
                return false;
            }

            this.reCalculateDiskUsage(tcwd);

            let entries = content.map(stat => {
                const file = stat.name;
                // Entries the system would not describe (EPERM, EBUSY, ...) are shown as system files
                const fstat = stat.error ? undefined : stat;

                let e = {
                    name: file,
                    path: path.resolve(tcwd, file),
                    type: "other",
                    category: "other",
                    hidden: false
                };

                if (typeof fstat !== "undefined") {
                    e.lastAccessed = fstat.mtimeMs;

                    if (fstat.dir) {
                        e.category = "dir";
                        e.type = "dir";
                    }
                    if (e.category === "dir" && tcwd === settingsDir && file === "themes") e.type="edex-themesDir";
                    if (e.category === "dir" && tcwd === settingsDir && file === "keyboards") e.type = "edex-kblayoutsDir";

                    if (fstat.symlink) {
                        e.category = "symlink";
                        e.type = "symlink";
                    }

                    if (fstat.file) {
                        e.category = "file";
                        e.type = "file";
                        e.size = fstat.size;
                    }
                } else {
                    e.type = "system";
                    e.hidden = true;
                }

                if (e.category === "file" && tcwd === themesDir && file.endsWith(".json")) e.type = "edex-theme";
                if (e.category === "file" && tcwd === keyboardsDir && file.endsWith(".json")) e.type = "edex-kblayout";
                if (e.category === "file" && tcwd === settingsDir && file === "settings.json") e.type = "edex-settings";
                if (e.category === "file" && tcwd === settingsDir && file === "shortcuts.json") e.type = "edex-shortcuts";

                if (file.startsWith(".")) e.hidden = true;

                return e;
            });
            this.cwd = entries;

            if (this.failed) return false;

            let ordering = {
                dir: 0,
                symlink: 1,
                file: 2,
                other: 3
            };

            this.cwd.sort((a, b) => {
                return (ordering[a.category] - ordering[b.category] || a.name.localeCompare(b.name));
            });

            this.cwd.splice(0, 0, {
                name: _t("fs.showDisks"),
                type: "showDisks"
            });

            if (tcwd !== "/" && /^[A-Z]:\\$/i.test(tcwd) === false) {
                this.cwd.splice(1, 0, {
                    name: _t("fs.goUp"),
                    type: "up"
                });
            }

            this.dirpath = tcwd;
            this.render(this.cwd);
            this._reading = false;
        };

        this.readRemote = async dir => {
            const remote = this.remote;
            const title = document.querySelector("section#filesystem > h3.title > p:first-of-type");
            title.innerText = `${_t("fs.title")} - SFTP // ${remote.label}`;
            document.getElementById("fs_disp_title_dir").innerText = dir;
            let list;
            try {
                list = await window.exdex.sftp.list(remote.sessionId, dir);
            } catch (e) {
                if (this.remote === remote) this.setRemoteMessage(e.message);
                return false;
            }
            if (this.remote !== remote) return false;   // the focus moved meanwhile
            const ordering = { dir: 0, symlink: 1, file: 2, other: 3 };
            this.cwd = list.map(f => ({
                name: f.name,
                path: f.path,
                type: f.type === "symlink" && f.target === "dir" ? "remoteLinkDir" : f.type,
                category: f.type,
                size: f.type === "file" ? f.size : undefined,
                lastAccessed: f.mtimeMs,
                hidden: f.name.startsWith(".")
            })).sort((a, b) => ordering[a.category] - ordering[b.category] || a.name.localeCompare(b.name));
            if (dir !== "/") this.cwd.unshift({ name: _t("fs.goUp"), type: "up" });
            this.dirpath = dir;
            this.render(this.cwd);
            window.exdex.sftp.disk(remote.sessionId, dir).then(usage => {
                if (this.remote !== remote) return;
                this.renderDiskUsage(usage ? { mount: dir, use: usage.use, size: usage.size, used: usage.used } : { mount: dir, use: NaN });
            }).catch(() => {});
        };

        this.readDevices = async () => {
            if (this.failed === true) return false;

            let blocks = await window.si.blockDevices();
            let devices = [];
            blocks.forEach(block => {
                if (block.mount && host.fs.existsSync(block.mount)) {
                    let type = (block.type === "rom") ? "rom" : "disk";
                    if (block.removable && block.type !== "rom") {
                        type = "usb";
                    }

                    devices.push({
                        name: (block.label !== "") ? `${block.label} (${block.name})` : `${block.mount} (${block.name})`,
                        type,
                        path: block.mount
                    });
                }
            });

            this.render(devices, true);
        };

        this.render = async (originBlockList, isDiskView) => {
            // Work on a clone of the blocklist to avoid altering fsDisp.cwd
            let blockList = JSON.parse(JSON.stringify(originBlockList));

            if (this.failed === true) return false;

            if (isDiskView) {
                document.getElementById("fs_disp_title_dir").innerText = _t("fs.diskView");
                this.filesContainer.setAttribute("class", "disks");
            } else {
                document.getElementById("fs_disp_title_dir").innerText = this.dirpath;
                this.filesContainer.setAttribute("class", "");
            }
            if (this._noTracking) {
                document.querySelector("section#filesystem > h3.title > p:first-of-type").innerText = `${_t("fs.title")} - ${_t("fs.detached")}`;
            }

            // Click handlers are attached as functions instead of inline onclick strings, so file
            // names never end up inside HTML attributes or JavaScript source.
            const typeInTerminal = (text, enter) => {
                if (text === null) {
                    new Modal({
                        type: "warning",
                        title: _t("fs.badNameTitle"),
                        message: _t("fs.badNameMessage")
                    });
                    return;
                }
                let term = window.term[window.currentTerm];
                if (enter) {
                    term.writelr(text);
                } else {
                    term.write(text);
                }
            };
            // Ctrl+click opens the entry with the system handler, Shift+click types its path
            const withModifiers = (entryPath, action) => () => {
                if (window.keyboard.container.dataset.isCtrlOn == "true" && this.remote) {
                    window.exdex.transfers.download(this.remote.sessionId, [entryPath]);
                } else if (window.keyboard.container.dataset.isCtrlOn == "true") {
                    host.openPath(entryPath);
                    host.window.minimize();
                } else if (window.keyboard.container.dataset.isShiftOn == "true") {
                    typeInTerminal(window._shellQuote(entryPath), false);
                } else {
                    action();
                }
            };

            this.filesContainer.innerHTML = "";
            blockList.forEach((e, blockIndex) => {
                let hidden = e.hidden ? " hidden" : "";
                const rawName = e.name;

                let action = null;
                let useModifiers = true;

                if (!this._noTracking) {
                    if (e.type === "dir" || e.type.endsWith("Dir")) {
                        action = () => typeInTerminal(window._shellCd(e.path), true);
                    } else if (e.type === "up") {
                        action = () => typeInTerminal("cd ..", true);
                    } else if (e.type === "disk" || e.type === "rom" || e.type === "usb") {
                        if (process.platform === "win32") {
                            let drive = String(e.path).replace(/\\/g, "");
                            action = /^[A-Z]:$/i.test(drive) ? () => typeInTerminal(drive, true) : null;
                        } else {
                            action = () => typeInTerminal(window._shellCd(e.path), true);
                        }
                    } else {
                        action = () => typeInTerminal(window._shellQuote(e.path), false);
                    }
                } else {
                    if (e.type === "dir" || e.type.endsWith("Dir")) {
                        action = () => window.fsDisp.readFS(e.path);
                    } else if (e.type === "up") {
                        action = () => window.fsDisp.readFS(path.resolve(window.fsDisp.dirpath, ".."));
                    } else if (e.type === "disk" || e.type === "rom" || e.type === "usb") {
                        action = () => window.fsDisp.readFS(e.path);
                    } else {
                        action = () => typeInTerminal(window._shellQuote(e.path), false);
                    }
                }

                if (e.type === "file") {
                    action = () => window.fsDisp.openFile(blockIndex);
                }

                // Server files: folders are opened in the panel (or with cd when the panel
                // follows the shell), files are edited or downloaded
                if (this.remote) {
                    const follow = this.remoteFollows;
                    const posix = require("path").posix;
                    if (e.type === "dir" || e.type === "remoteLinkDir") {
                        action = follow ? () => typeInTerminal(window._shellCd(e.path), true) : () => window.fsDisp.readFS(e.path);
                    } else if (e.type === "up") {
                        action = follow ? () => typeInTerminal("cd ..", true) : () => window.fsDisp.readFS(posix.dirname(this.dirpath));
                    } else if (e.type === "file") {
                        action = () => window.fsDisp.openFile(blockIndex);
                    } else {
                        action = null;
                    }
                }

                if (e.type === "system") {
                    action = null;
                }

                if (e.type === "showDisks") {
                    action = () => window.fsDisp.readDevices();
                    useModifiers = false;
                }

                if (e.type === "up") {
                    useModifiers = false;
                }

                if (e.type === "edex-theme") {
                    action = () => window.themeChanger(rawName.slice(0, -5));
                }
                if (e.type === "edex-kblayout") {
                    action = () => window.remakeKeyboard(rawName.slice(0, -5));
                }
                if (e.type === "edex-settings") {
                    action = () => window.openSettings();
                }
                if (e.type === "edex-shortcuts") {
                    action = () => window.openShortcutsHelp();
                }

                let icon = "";
                let type = "";
                switch(e.type) {
                    case "showDisks":
                        icon = this.icons.showDisks;
                        type = "--";
                        e.category = "showDisks";
                        break;
                    case "up":
                        icon = this.icons.up;
                        type = "--";
                        e.category = "up";
                        break;
                    case "symlink":
                        icon = this.icons.symlink;
                        break;
                    case "disk":
                        icon = this.icons.disk;
                        break;
                    case "rom":
                        icon = this.icons.rom;
                        break;
                    case "usb":
                        icon = this.icons.usb;
                        break;
                    case "edex-theme":
                        icon = this.edexIcons.theme;
                        type = "exDEXex theme";
                        break;
                    case "edex-kblayout":
                        icon = this.edexIcons.kblayout;
                        type = "exDEXex keyboard layout";
                        break;
                    case "edex-settings":
                    case "edex-shortcuts":
                        icon = this.edexIcons.settings;
                        type = "exDEXex config file";
                        break;
                    case "system":
                        icon = this.edexIcons.settings;
                        break;
                    case "edex-themesDir":
                        icon = this.edexIcons.themesDir;
                        type = "exDEXex themes folder";
                        break;
                    case "edex-kblayoutsDir":
                        icon = this.edexIcons.kblayoutsDir;
                        type = "exDEXex keyboards folder";
                        break;
                    default:
                        // Folders only match folder-name rules (e.g. node_modules), so a folder
                        // called "foo.js" keeps the folder icon
                        let iconName = (e.type === "dir") ? this.fileIconsMatcher.directory(rawName) : this.fileIconsMatcher(rawName);
                        icon = this.icons[iconName];
                        if (typeof icon === "undefined") {
                            if (e.type === "file") icon = this.icons.file;
                            if (e.type === "dir") {
                                icon = this.icons.dir;
                                type = "folder";
                            }
                            if (typeof icon === "undefined") icon = this.icons.other;
                        } else if (e.category !== "dir") {
                            type = iconName.replace("icon-", "");
                        } else {
                            type = "special folder";
                        }
                        break;
                }

                if (type === "") type = e.type;
                e.type = type;

                // Handle displayable media
                if ((e.type === 'video' || e.type === 'audio' || e.type === 'image') && !this.remote) {
                    this.cwd[blockIndex].type = e.type;
                    action = () => window.fsDisp.openMedia(blockIndex);
                }

                if (typeof e.size === "number") {
                    e.size = this._formatBytes(e.size);
                } else {
                    e.size = "--";
                }
                if (typeof e.lastAccessed === "number") {
                    e.lastAccessed = new Date(e.lastAccessed).toLocaleString(_t.locale);
                } else {
                    e.lastAccessed = "--";
                }

                let entry = document.createElement("div");
                entry.className = `fs_disp_${e.type}${hidden} animationWait`;
                entry.innerHTML = `<svg viewBox="0 0 ${icon.width} ${icon.height}" fill="${this.iconcolor}">
                                    ${icon.svg}
                                </svg><h3></h3><h4></h4><h4></h4><h4></h4>`;
                let labels = entry.querySelectorAll("h3, h4");
                labels[0].textContent = rawName;
                labels[1].textContent = _t.has("fs.type." + type) ? _t("fs.type." + type) : type;
                labels[2].textContent = e.size;
                labels[3].textContent = e.lastAccessed;

                if (action) {
                    let handler = (useModifiers && e.path) ? withModifiers(e.path, action) : action;
                    entry.addEventListener("click", handler);
                }
                // Server files: right-click for download, rename, delete, permissions
                if (this.remote && e.path && e.type !== "up") {
                    const entryInfo = this.cwd[blockIndex];
                    entry.addEventListener("contextmenu", ev => {
                        ev.preventDefault();
                        this.remoteActions(entryInfo);
                    });
                }
                this.filesContainer.appendChild(entry);
            });

            if (this.filesContainer.getAttribute("class").endsWith("disks")) {
                // In the disk view, clicking the space bar goes back to the folder
                this._diskView = true;
            } else {
                this._diskView = false;
            }

            // Render animation
            let id = 0;
            while (this.filesContainer.childNodes[id]) {
                let e = this.filesContainer.childNodes[id];
                e.setAttribute("class", e.className.replace(" animationWait", ""));

                if (window.settings.hideDotfiles !== true || e.className.indexOf("hidden") === -1) {
                    window.audioManager.folder.play();
                    await _delay(30);
                }

                id++;
            }
        };

        this.reCalculateDiskUsage = async path => {
            this.fsBlock = null;
            this.space_bar.text.innerHTML = _t("fs.calculating");
            this.space_bar.bar.removeAttribute("value");

            window.si.fsSize().then(d => {
                d.forEach(fsBlock => {
                    if (path.startsWith(fsBlock.mount)) {
                        this.fsBlock = fsBlock;
                    }
                });
                this.renderDiskUsage(this.fsBlock);
            }).catch(() => {
                this.space_bar.text.innerHTML = _t("fs.usageError");
                this.space_bar.bar.value = 100;
            });
        };

        this.renderDiskUsage = async fsBlock => {
            if (this._diskView || fsBlock === null) return;

            let splitter = (process.platform === "win32") ? "\\" : "/";
            let displayMount = (fsBlock.mount.length < 18) ? fsBlock.mount : "..."+splitter+fsBlock.mount.split(splitter).pop();

            // See #226
            if (!isNaN(fsBlock.use)) {
                this.space_bar.text.innerHTML = _t("fs.usage", { mount: `<strong>${window._escapeHtml(displayMount)}</strong>`, percent: `<strong>${Math.round(fsBlock.use)}%</strong>` });
                this.space_bar.bar.value = Math.round(fsBlock.use);
            } else if (fsBlock.size > 0 && Number.isFinite(fsBlock.used)) {
                let usage = Math.round(fsBlock.used / fsBlock.size * 100);

                this.space_bar.text.innerHTML = _t("fs.usage", { mount: `<strong>${window._escapeHtml(displayMount)}</strong>`, percent: `<strong>${usage}%</strong>` });
                this.space_bar.bar.value = usage;
            } else {
                this.space_bar.text.innerHTML = _t("fs.usageError");
                this.space_bar.bar.value = 100;
            }
        };

        // Automatically start indexing supposed beginning CWD
        // See #365
        // ...except if we're hot-reloading, in which case this can mess up the rendering
        // See #392
        if (window.performance.navigation.type === 0) {
            this.readFS(window.term[window.currentTerm].cwd || window.settings.cwd);
        }

        this.openFile = (name, path, type) => { //Might add text formatting at some point, not now though - Surge
            let block;

            if (typeof name === "number") {
                block = this.cwd[name];
                name = block.name;
            }
            if (this.remote) return this.openRemoteFile(block);

            let mime = require("mime-types");

            block.path = block.path.replace(/\\/g, "/");

            let filetype = mime.lookup(name.split(".")[name.split(".").length - 1]);
            switch (filetype) {
                case "application/pdf":
                    let html = `<div>
                        <div class="pdf_options">
                            <button class="zoom_in">
                                <svg viewBox="0 0 ${this.icons["zoom-in"].width} ${this.icons["zoom-in"].height}" fill="${this.iconcolor}">
                                    ${this.icons["zoom-in"].svg}
                                </svg>
                            </button>
                            <button class="zoom_out">
                                <svg viewBox="0 0 ${this.icons["zoom-out"].width} ${this.icons["zoom-out"].height}" fill="${this.iconcolor}">
                                    ${this.icons["zoom-out"].svg}
                                </svg>
                            </button>
                            <button class="previous_page">
                                <svg viewBox="0 0 ${this.icons["backwards"].width} ${this.icons["backwards"].height}" fill="${this.iconcolor}">
                                    ${this.icons["backwards"].svg}
                                </svg>
                            </button>
                            <span>${_t("pdf.page")}: <span class="page_num"/></span><span>/</span> <span class="page_count"></span></span>
                            <button class="next_page">
                                <svg viewBox="0 0 ${this.icons["forwards"].width} ${this.icons["forwards"].height}" fill="${this.iconcolor}">
                                    ${this.icons["forwards"].svg}
                                </svg>
                            </button>
                        </div>
                        <div class="pdf_container fsDisp_mediaDisp">
                            <canvas class="pdf_canvas" />
                        </div>
                    </div>`;
                    const newModal = new Modal(
                        {
                            type: "custom",
                            title: _escapeHtml(name),
                            html: html
                        }
                    );
                    new DocReader(
                        {
                            modalId: newModal.id,
                            path: block.path
                        }
                    );
                    break;
                default:
                    if (mime.charset(filetype) === "UTF-8") {
                        host.openForEdit(block.path).then(data => [null, data], err => [err]).then(([err, data]) => {
                            if (err) {
                                new Modal({
                                    type: "info",
                                    title: _t("fs.loadFailed", { path: window._escapeHtml(block.path) }),
                                    html: window._escapeHtml(String(err))
                                });
                                console.log(err);
                                return;
                            }
                            // The save button refers to the file through this list, not by
                            // putting the path into its onclick attribute
                            this._editTargets = this._editTargets || [];
                            let target = this._editTargets.push(block.path) - 1;
                            window.keyboard.detach();
                            new Modal(
                                {
                                    type: "custom",
                                    title: _escapeHtml(name),
                                    html: `<textarea id="fileEdit" rows="40" cols="150" spellcheck="false">${window._escapeHtml(data)}</textarea><p id="fedit-status"></p>`,
                                    buttons: [
                                        {label:_t("button.saveToDisk"),action: () => window.writeFile(window.fsDisp._editTargets[target])}
                                    ]
                                }, () => {
                                    window.keyboard.attach();
                                    window.term[window.currentTerm].term.focus();
                                }
                            );
                        });
                   break;
                }
            }
        };

        // A server file: text files open in the editor and are saved back over SFTP; other
        // files are downloaded to the downloads folder
        this.openRemoteFile = async block => {
            const remote = this.remote;
            const mime = require("mime-types");
            const filetype = mime.lookup(block.name) || "";
            const looksText = !filetype || mime.charset(filetype) === "UTF-8" || /json|xml|yaml|x-sh|javascript|toml/.test(filetype);
            if (!looksText) {
                window.exdex.transfers.download(remote.sessionId, [block.path]);
                return;
            }
            let text;
            try {
                text = await window.exdex.sftp.read(remote.sessionId, block.path);
            } catch (e) {
                new Modal({ type: "warning", title: _t("fs.loadFailed", { path: window._escapeHtml(block.path) }), message: window._escapeHtml(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")) });
                return;
            }
            const saveRemote = async () => {
                const status = document.getElementById("fedit-status");
                try {
                    await window.exdex.sftp.write(remote.sessionId, block.path, document.getElementById("fileEdit").value);
                    if (status) status.innerHTML = `<i>${_t("editor.saved")}</i>`;
                } catch (e) {
                    if (status) status.innerHTML = `<i>${_t("editor.saveFailed")}</i>`;
                    new Modal({ type: "warning", title: _t("editor.saveFailedTitle"), message: window._escapeHtml(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")) });
                }
            };
            window.keyboard.detach();
            new Modal({
                type: "custom",
                title: `${_escapeHtml(block.name)} <i>(${_escapeHtml(remote.label)})</i>`,
                html: `<textarea id="fileEdit" rows="40" cols="150" spellcheck="false">${window._escapeHtml(text)}</textarea><p id="fedit-status"></p>`,
                buttons: [{ label: _t("button.saveToDisk"), action: () => saveRemote() }]
            }, () => {
                window.keyboard.attach();
                window.term[window.currentTerm].term.focus();
            });
        };

        // Operations on a server file or folder (right-click in the panel)
        this.remoteActions = entry => {
            const remote = this.remote;
            const posix = require("path").posix;
            const fail = e => new Modal({ type: "warning", title: _t("fs.actionFailed"), message: window._escapeHtml(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")) });
            const refresh = () => this.readFS(this.dirpath);
            window.keyboard.detach();
            const runAction = async act => {
                const value = document.getElementById("fs_action_value").value.trim();
                try {
                    if (act === "download") await window.exdex.transfers.download(remote.sessionId, [entry.path]);
                    if (act === "rename" && value && value !== entry.name) await window.exdex.sftp.rename(remote.sessionId, entry.path, posix.join(this.dirpath, value));
                    if (act === "chmod" && /^[0-7]{3,4}$/.test(value)) await window.exdex.sftp.chmod(remote.sessionId, entry.path, parseInt(value, 8));
                    if (act === "mkdir" && value) await window.exdex.sftp.mkdir(remote.sessionId, posix.join(this.dirpath, value));
                    if (act === "delete") await window.exdex.sftp.remove(remote.sessionId, entry.path);
                } catch (e) {
                    fail(e);
                }
                modal.close();
                refresh();
            };
            const isFile = entry.category === "file";
            const modal = new Modal({
                type: "custom",
                title: `${window._escapeHtml(entry.name)} <i>(${window._escapeHtml(remote.label)})</i>`,
                html: `<h5>${_t("fs.actionHint")}</h5><input id="fs_action_value" type="text" spellcheck="false" value="${window._escapeHtml(entry.name)}">`,
                buttons: [
                    ...(isFile ? [{ label: _t("fs.download"), action: () => runAction('download') }] : []),
                    { label: _t("fs.rename"), action: () => runAction('rename') },
                    { label: _t("fs.chmod"), action: () => runAction('chmod') },
                    { label: _t("fs.mkdir"), action: () => runAction('mkdir') },
                    { label: _t("fs.delete"), action: () => runAction('delete') }
                ]
            }, () => window.keyboard.attach());
            document.getElementById("fs_action_value").addEventListener("keydown", ev => ev.stopPropagation());
        };

        // Files dropped on the panel while it shows a server are uploaded to its directory
        container.addEventListener("dragover", e => {
            if (this.remote) e.preventDefault();
        });
        container.addEventListener("drop", e => {
            if (!this.remote) return;
            e.preventDefault();
            const files = Array.from(e.dataTransfer.files).map(f => host.pathForFile(f)).filter(Boolean);
            if (files.length) window.exdex.transfers.upload(this.remote.sessionId, files, this.dirpath);
        });

        this.openMedia = (name, path, type) => {
            let block, html;

            if (typeof name === "number") {
                block = this.cwd[name];
                name = block.name;
            }

            block.path = block.path.replace(/\\/g, "/");

            switch (type || block.type) {
                case "image":
                    html = `<img class="fsDisp_mediaDisp" src="${window._encodePathURI(path || block.path)}" draggable="false">`;
                    break;
                case "audio":
                    html = `<div>
                                <div class="media_container" data-fullscreen="false">
                                    <audio class="media fsDisp_mediaDisp" preload="auto">
                                        <source src="${window._encodePathURI(path || block.path)}">
                                        Unsupported audio format!
                                    </audio>
                                    <div class="media_controls" data-state="hidden">
                                        <div class="playpause media_button" data-state="play">
                                            <svg viewBox="0 0 ${this.icons["play"].width} ${this.icons["play"].height}" fill="${this.iconcolor}">
                                                ${this.icons["play"].svg}
                                            </svg>
                                        </div>
                                        <div class="progress_container">
                                            <div class="progress">
                                                <span class="progress_bar"></span>
                                            </div>
                                        </div>
                                        <div class="media_time">00:00:00</div>
                                        <div class="volume_icon">
                                            <svg viewBox="0 0 ${this.icons["volume"].width} ${this.icons["volume"].height}" fill="${this.iconcolor}">
                                                ${this.icons["volume"].svg}
                                            </svg>
                                        </div>
                                        <div class="volume">
                                            <div class="volume_bkg"></div>
                                            <div class="volume_bar"></div>
                                        </div>
                                    </div>
                                </div>
                            </div>`;
                    break;
                case "video":
                    html = `<div>
                                <div class="media_container" data-fullscreen="false">
                                    <video class="media fsDisp_mediaDisp" preload="auto">
                                        <source src="${window._encodePathURI(path || block.path)}">
                                        Unsupported video format!
                                    </video>
                                    <div class="media_controls" data-state="hidden">
                                        <div class="playpause media_button" data-state="play">
                                            <svg viewBox="0 0 ${this.icons["play"].width} ${this.icons["play"].height}" fill="${this.iconcolor}">
                                                ${this.icons["play"].svg}
                                            </svg>
                                        </div>
                                        <div class="progress_container">
                                            <div class="progress">
                                                <span class="progress_bar"></span>
                                            </div>
                                        </div>
                                        <div class="media_time">00:00:00</div>
                                        <div class="volume_icon">
                                            <svg viewBox="0 0 ${this.icons["volume"].width} ${this.icons["volume"].height}" fill="${this.iconcolor}">
                                                ${this.icons["volume"].svg}
                                            </svg>
                                        </div>
                                        <div class="volume">
                                            <div class="volume_bkg"></div>
                                            <div class="volume_bar"></div>
                                        </div>
                                        <div class="fs media_button" data-state="go-fullscreen">
                                            <svg viewBox="0 0 ${this.icons["fullscreen"].width} ${this.icons["fullscreen"].height}" fill="${this.iconcolor}">
                                                ${this.icons["fullscreen"].svg}
                                            </svg>
                                        </div>
                                    </div>
                                </div>
                            </div>`;
                    break;
                default:
                    throw new Error("fsDisp media displayer: unknown type " + (type || block.type));
            }

            const newModal = new Modal({
                type: "custom",
                title: _escapeHtml(name),
                html
            });
            if (block.type === "audio" || block.type === "video") {
                new MediaPlayer({
                    modalId: newModal.id,
                    path: block.path,
                    type: block.type
                });
            }
        };
    }
}

module.exports = {
    FilesystemDisplay
};
