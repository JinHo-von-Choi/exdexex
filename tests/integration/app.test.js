// Integration test of a built exDEXex against the SSH servers of setup.sh. It drives the app
// window with Playwright and checks what the user would see: the terminal text, files whose
// SHA-256 matches on both ends, and connections through the three kinds of tunnel.
//
//   tests/integration/setup.sh "$WORK"
//   EXDEXEX_APP=/opt/exDEXex/exdexex EXDEXEX_IT_WORK="$WORK" xvfb-run -a npm run test-integration
//   tests/integration/teardown.sh
//
// EXDEXEX_APP is the app's executable. To test the source tree instead of a package, set
// EXDEXEX_APP=node_modules/electron/dist/electron and EXDEXEX_APP_ARGS="src --no-sandbox"
// (build the window bundle first: node tools/build-renderer.js).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const fs = require("fs");
const net = require("net");
const http = require("http");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { _electron: electron } = require("playwright-core");

const APP = process.env.EXDEXEX_APP;
const WORK = process.env.EXDEXEX_IT_WORK;
const T = require("../../src/i18n/en.json");

const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
// Runs a shell command on one of the SSH servers. Asynchronous: the -R check needs this
// process to answer an HTTP request while the command runs.
const docker = (container, script) => new Promise((resolve, reject) => {
    execFile("docker", ["exec", "-u", "tester", container, "bash", "-c", script], { encoding: "utf8", timeout: 20000 },
        (err, stdout) => err ? reject(err) : resolve(stdout));
});
const delay = ms => new Promise(r => setTimeout(r, ms));

// First bytes a TCP server sends (an SSH server sends its version line)
function banner(port, viaSocks) {
    return new Promise((resolve, reject) => {
        const s = net.connect(port, "127.0.0.1");
        const timer = setTimeout(() => { s.destroy(); reject(new Error(`no answer on port ${port}`)); }, 10000);
        let step = viaSocks ? "greeting" : "data";
        s.on("connect", () => {
            // SOCKS5: no authentication, then CONNECT to exdexex-it-target:22 by name
            if (viaSocks) s.write(Buffer.from([5, 1, 0]));
        });
        s.on("data", d => {
            if (step === "greeting") {
                step = "connect";
                const name = Buffer.from(viaSocks.host);
                s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([viaSocks.port >> 8, viaSocks.port & 255])]));
            } else if (step === "connect") {
                if (d[1] !== 0) { clearTimeout(timer); s.destroy(); return reject(new Error(`SOCKS5 reply ${d[1]}`)); }
                step = "data";
                if (d.length > 10) { clearTimeout(timer); s.destroy(); resolve(d.subarray(10).toString()); }
            } else {
                clearTimeout(timer);
                s.destroy();
                resolve(d.toString());
            }
        });
        s.on("error", e => { clearTimeout(timer); reject(e); });
    });
}

test("exDEXex: SSH, jump host, SFTP transfers and tunnels", { skip: !APP || !WORK ? "set EXDEXEX_APP and EXDEXEX_IT_WORK" : false, timeout: 300000 }, async t => {
    const home = path.join(WORK, "home");
    const env = Object.assign({}, process.env, {
        HOME: home,
        XDG_CONFIG_HOME: path.join(WORK, "config"),
        LANG: "en_US.UTF-8",
        LC_ALL: "en_US.UTF-8"
    });
    delete env.SSH_AUTH_SOCK;
    const args = (process.env.EXDEXEX_APP_ARGS || "").split(" ").filter(Boolean).concat(["--nointro"]);
    const app = await electron.launch({ executablePath: APP, args, env, timeout: 60000 });
    t.after(() => app.close().catch(() => {}));
    const page = await app.firstWindow();
    // Uncaught errors of the window show an error box over the interface; none may happen
    const pageErrors = [];
    page.on("pageerror", e => pageErrors.push(e.stack || e.message));
    await page.waitForFunction(() => window.workspace && window.fsDisp && window.term[window.currentTerm], null, { timeout: 60000 });

    const terminalText = () => page.evaluate(() => {
        const b = window.term[window.currentTerm].term.buffer.active;
        return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true)).join("\n");
    });
    // A screenshot of the window next to the work folder, for a failed step
    const failWithScreenshot = async (name, message) => {
        await page.screenshot({ path: path.join(WORK, `failure-${name}.png`) }).catch(() => {});
        assert.fail(message);
    };
    const waitForText = async (re, timeout = 30000) => {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
            if (re.test(await terminalText())) return;
            await delay(300);
        }
        await failWithScreenshot("terminal", `The terminal did not show ${re}; it shows:\n${(await terminalText()).trim().split("\n").slice(-8).join("\n")}`);
    };
    const typeInTerminal = async text => {
        await page.evaluate(() => window.term[window.currentTerm].term.focus());
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
    };
    const modal = title => page.locator(".modal_popup", { has: page.locator("h1", { hasText: title }) }).last();
    // Answers the questions of a new connection: host keys are trusted, passwords typed
    const answerPrompts = async (until, password) => {
        const end = Date.now() + 40000;
        while (Date.now() < end) {
            if (await until()) return;
            // A question box closes with a short animation; it is answered once
            const answer = async (box, button) => {
                const handle = await box.elementHandle();
                await box.locator(".modal_buttons button", { hasText: button }).click({ timeout: 5000 });
                await handle.waitForElementState("hidden", { timeout: 5000 }).catch(() => {});
            };
            const hostkey = modal(T["ssh.hostkeyTitle"]);
            if (await hostkey.count()) {
                await answer(hostkey, T["ssh.hostkeyAccept"]);
                continue;
            }
            const ask = modal(T["ssh.passwordTitle"]);
            if (await ask.count()) {
                await ask.locator("input[type=password]").first().fill(password);
                await answer(ask, T["ssh.ok"]);
                continue;
            }
            await delay(300);
        }
        await failWithScreenshot("connection", `The connection did not finish; the terminal shows:\n${(await terminalText()).trim().split("\n").slice(-6).join("\n")}`);
    };
    const openHost = async label => {
        await page.evaluate(() => window.sshUi.open("palette"));
        await page.locator("#host_panel .host_list li", { hasText: label }).first().click();
    };
    const tabs = () => page.evaluate(() => window.workspace.tabs.length);

    await t.test("hosts are imported from ~/.ssh/config", async () => {
        await page.evaluate(() => window.sshUi.open("palette"));
        await page.locator("#host_panel button", { hasText: T["ssh.importConfig"] }).click();
        const result = modal(T["ssh.importTitle"]);
        await result.waitFor();
        assert.match(await result.innerText(), /3 hosts added/);
        await result.locator(".modal_buttons button").last().click();
        await page.evaluate(() => window.sshUi.close());
    });

    await t.test("a key sign-in opens a shell on the bastion", async () => {
        const before = await tabs();
        await openHost("it-bastion");
        await answerPrompts(async () => (await tabs()) > before && /tester@exdexex-it-bastion:~\$/.test(await terminalText()), "");
        await typeInTerminal("echo IT_$((6*7))");
        await waitForText(/^IT_42$/m);
    });

    let target;
    await t.test("a password sign-in reaches the target through the bastion", async () => {
        const before = await tabs();
        await openHost("it-target");
        await answerPrompts(async () => (await tabs()) > before && /tester@exdexex-it-target:~\$/.test(await terminalText()), "test-password");
        await typeInTerminal("hostname");
        await waitForText(/^exdexex-it-target$/m);
        target = await page.evaluate(() => window.workspace.focusedNode().session);
    });

    await t.test("ProxyJump with two hosts passes both", async () => {
        const before = await tabs();
        await openHost("it-two-hops");
        await answerPrompts(async () => (await tabs()) > before && /tester@exdexex-it-target:~\$/.test(await terminalText()), "test-password");
        await typeInTerminal("echo from_${SSH_CONNECTION%% *}");
        await waitForText(/^from_127\.0\.0\.1$/m);
        await page.evaluate(() => window.workspace.closeFocusedPane());
        await page.waitForFunction(s => window.workspace.focusedNode(), null);
        await page.evaluate(s => {
            const i = window.workspace.tabs.findIndex(x => window.workspace._panesOf(x.root).some(n => n.session === s));
            window.workspace.focusTab(i);
        }, target);
    });

    await t.test("SFTP upload and download keep the file content", async () => {
        const local = path.join(WORK, "it-upload.bin");
        const transfersDone = async () => {
            const end = Date.now() + 60000;
            while (Date.now() < end) {
                const list = await page.evaluate(() => window.exdex.transfers.list());
                const failed = list.find(j => j.status === "failed");
                if (failed) assert.fail(`The transfer failed: ${failed.error}`);
                if (list.length && list.every(j => j.status === "done")) return;
                await delay(500);
            }
            await failWithScreenshot("transfer", "The transfer did not finish");
        };
        const upload = async () => {
            await page.evaluate(() => window.exdex.transfers.clear());
            await page.evaluate(([s, file]) => window.exdex.transfers.upload(s, [file], "/home/tester"), [target, local]);
            await transfersDone();
        };

        // Upload into the folder the file panel shows (the target's home)
        await page.waitForFunction(() => window.fsDisp.remote && window.fsDisp.dirpath === "/home/tester", null, { timeout: 20000 }).catch(async () => {
            const state = await page.evaluate(() => JSON.stringify({ remote: window.fsDisp.remote, dir: window.fsDisp.dirpath }));
            await failWithScreenshot("sftp", `The file panel does not show the target's home: ${state}`);
        });
        fs.writeFileSync(local, crypto.randomBytes(4 * 1024 * 1024), { mode: 0o640 });
        fs.chmodSync(local, 0o640);
        await upload();
        // A second upload replaces the file; it keeps the local file's permissions
        fs.writeFileSync(local, crypto.randomBytes(8 * 1024 * 1024));
        const expected = sha256(local);
        await upload();
        const [hash, mode] = (await docker("exdexex-it-target", "sha256sum ~/it-upload.bin | cut -d' ' -f1; stat -c %a ~/it-upload.bin")).trim().split("\n");
        assert.strictEqual(hash, expected);
        assert.strictEqual(mode, "640");

        // Download it again from the file panel: right click, Download
        await page.evaluate(() => window.fsDisp.readFS(window.fsDisp.dirpath));
        const entry = page.locator("#fs_disp_container > div", { hasText: "it-upload.bin" }).first();
        await entry.click({ button: "right" });
        await page.evaluate(() => window.exdex.transfers.clear());
        await modal("it-upload.bin").locator(".modal_buttons button", { hasText: T["fs.download"] }).click();
        await transfersDone();
        assert.strictEqual(sha256(path.join(home, "Downloads", "it-upload.bin")), expected);
    });

    await t.test("local, remote and SOCKS5 tunnels carry connections", async () => {
        const web = http.createServer((q, r) => r.end("hello through -R")).listen(0, "127.0.0.1");
        t.after(() => web.close());
        await new Promise(r => web.once("listening", r));

        await page.evaluate(() => window.toolsUi.openTunnels());
        const bastionId = await page.evaluate(() => window.exdex.hosts.list().then(l => l.find(h => h.label === "it-bastion").id));
        const add = async (type, bindPort, dstHost, dstPort) => {
            await page.selectOption("#tun_host", bastionId);
            await page.selectOption("#tun_type", type);
            await page.fill("#tun_bindPort", String(bindPort));
            await page.fill("#tun_dstHost", dstHost);
            await page.fill("#tun_dstPort", dstPort ? String(dstPort) : "");
            await modal(T["tunnels.title"]).locator(".modal_buttons button", { hasText: T["tunnels.addButton"] }).click();
            await page.locator(`#tunnel_table tr[data-id] td:nth-child(3)`, { hasText: `:${bindPort}` }).waitFor();
        };
        await add("local", 15122, "exdexex-it-target", 22);
        await add("remote", 18180, "127.0.0.1", web.address().port);
        await add("dynamic", 11180, "", 0);
        for (const port of [15122, 18180, 11180]) {
            const row = page.locator("#tunnel_table tr[data-id]", { has: page.locator("td:nth-child(3)", { hasText: `:${port}` }) });
            await row.locator("button[data-act=start]").click();
            await row.locator("button[data-act=stop]").waitFor({ timeout: 20000 });
        }

        assert.match(await banner(15122), /^SSH-2\.0-OpenSSH/);
        const viaR = await docker("exdexex-it-bastion", "exec 3<>/dev/tcp/127.0.0.1/18180; printf 'GET / HTTP/1.0\\r\\n\\r\\n' >&3; cat <&3");
        assert.match(viaR, /hello through -R/);
        assert.match(await banner(11180, { host: "exdexex-it-target", port: 22 }), /^SSH-2\.0-OpenSSH/);
    });

    await t.test("a lost connection comes back in the same pane, with its tmux session, files and tunnels", async () => {
        await page.evaluate(async () => {
            const b = (await window.exdex.hosts.list()).find(h => h.label === "it-bastion");
            await window.exdex.hosts.save({ ...b, multiplexer: "tmux", tags: ["production"] });
        });
        const before = await tabs();
        await openHost("it-bastion");
        await answerPrompts(async () => (await tabs()) > before && /\[exdexex[^\]]*\]|tester@/.test(await terminalText()), "");
        await delay(1500);
        await typeInTerminal("sleep 98765 &");
        await typeInTerminal("echo MARK_$((40+2))");
        await waitForText(/MARK_42/);
        const pane = await page.evaluate(() => window.currentTerm);
        const started = await docker("exdexex-it-bastion", "pgrep -f 'sleep 98765'");

        await page.evaluate(() => window.workspace.split("row"));
        await page.evaluate(() => { window.workspace.toggleBroadcast(); });
        await modal(T["terminal.broadcastConfirmTitle"]).locator(".modal_buttons button", { hasText: T["terminal.broadcastConfirmButton"] }).click();
        await page.waitForFunction(() => window.workspace.broadcast);
        await page.evaluate(p => window.workspace.focusPane(p), pane);
        await docker("exdexex-it-bastion", "pkill -u tester sshd; true").catch(() => {});
        await page.waitForFunction(p => window.term[p] && window.term[p].connection === "lost", pane, { timeout: 20000 });
        assert.strictEqual(await page.evaluate(() => window.workspace.broadcast), false, "broadcast stops when a pane loses its connection");
        await page.waitForFunction(p => window.term[p].connection === "connected", pane, { timeout: 30000 });
        await waitForText(/MARK_42/);
        assert.strictEqual(await docker("exdexex-it-bastion", "pgrep -f 'sleep 98765'"), started, "the program kept running");
        await page.waitForFunction(() => window.fsDisp.remote && window.fsDisp.dirpath === "/home/tester" && !window.fsDisp.failed, null, { timeout: 20000 });
        const end = Date.now() + 20000;
        while (!(await page.evaluate(() => window.exdex.tunnels.list())).every(x => x.active)) {
            if (Date.now() > end) await failWithScreenshot("tunnels", `Not all tunnels came back: ${JSON.stringify(await page.evaluate(() => window.exdex.tunnels.list()))}`);
            await delay(300);
        }
        assert.match(await banner(15122), /^SSH-2\.0-OpenSSH/);
        // The password of it-target is not saved: nothing asks for it until Enter is pressed
        assert.strictEqual(await modal(T["ssh.passwordTitle"]).count(), 0);
        await page.waitForFunction(() => Object.values(window.term).some(x => x.connection === "waiting"), null, { timeout: 60000 }).catch(async () => {
            const panes = await page.evaluate(() => Object.values(window.term).map(t => {
                const b = t.term.buffer.active;
                return `${t.connection}: ${Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true)).join("\n").trim().split("\n").slice(-8).join(" | ")}`;
            }));
            await failWithScreenshot("waiting", `No pane waits for the password:\n${panes.join("\n")}`);
        });
        assert.strictEqual(await modal(T["ssh.passwordTitle"]).count(), 0);
    });

    await t.test("the shell integration installs on a server and is removed without a trace", async () => {
        const state = () => docker("exdexex-it-bastion", "cd ~; sha256sum .bashrc .zshrc 2>&1; ls -d .config/exdexex .config/fish 2>/dev/null; true");
        await docker("exdexex-it-bastion", "printf 'PS1=\"z> \"' > ~/.zshrc");
        const clean = await state();
        const session = await page.evaluate(() => window.workspace.sessionOfHost ? window.exdex.sessions.list().then(l => l.find(s => s.meta.label === "it-bastion").id) : null);
        for (let i = 0; i < 2; i++) await page.evaluate(s => window.exdex.shellIntegration.install(s), session);
        assert.match(await docker("exdexex-it-bastion", "grep -c 'exDEXex shell integration >>>' ~/.bashrc ~/.zshrc"), /bashrc:1\n.*zshrc:1/);
        const marks = await docker("exdexex-it-bastion", "printf 'false\\nexit\\n' | script -qc 'bash -i' /dev/null | od -c | tr -d ' \\n' | grep -o '133;[ABCD]' | sort -u | tr '\\n' ' '");
        assert.match(marks, /133;A 133;B 133;C 133;D/);
        await page.evaluate(s => window.exdex.shellIntegration.remove(s), session);
        assert.strictEqual(await state(), clean);
    });

    await t.test("a runbook stays with the session it was started in, and a widget shows the focused server", async () => {
        await page.evaluate(() => window.exdex.runbooks.save({ name: "It runbook", tags: [], inputs: [{ name: "word" }], steps: [{ description: "first", command: "echo run_{{word}}_$((1+1))" }, { description: "second", command: "echo second_$((2+2))" }] }));
        await page.evaluate(async () => {
            const tab = window.workspace.tabs.findIndex(x => window.workspace._panesOf(x.root).some(n => n.label === "it-bastion" && window.term[n.pane].connection === "connected"));
            window.workspace.focusTab(tab);
            const n = window.workspace._panesOf(window.workspace.tabs[tab].root).find(x => x.label === "it-bastion");
            window.workspace.focusPane(n.pane);
        });
        const pane = await page.evaluate(() => window.currentTerm);
        await page.evaluate(() => window.useAppShortcut("RUNBOOKS"));
        await page.locator(".runbooks li", { hasText: "It runbook" }).click();
        await page.locator("#snip_val_word").fill("hello");
        await modal("It runbook").locator(".modal_buttons button", { hasText: T["snippets.run"] }).click();
        const step = page.locator(".runbook_run button", { hasText: T["runbooks.runStep"] });
        await step.click();
        await waitForText(/run_hello_2/);
        // Another pane gets the focus: the next step still goes to the server
        await page.evaluate(() => window.workspace.newTab());
        await delay(1500);
        await step.click();
        await delay(1500);
        const textOf = p => page.evaluate(id => {
            const b = window.term[id].term.buffer.active;
            return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true)).join("\n");
        }, p);
        assert.match(await textOf(pane), /second_4/);
        assert.doesNotMatch(await terminalText(), /second_/);
        await page.locator(".runbook_run button", { hasText: T["modal.close"] }).click();

        if (await page.evaluate(() => window.exdexBridge.hostSync("info").isPackaged)) return;
        const file = path.join(WORK, "server-load.exdexext");
        await new Promise((resolve, reject) => execFile(process.execPath, [path.join(__dirname, "../../tools/pack-extension.js"), path.join(__dirname, "../../examples/widgets/server-load"), file], err => err ? reject(err) : resolve()));
        await page.evaluate(() => window.exdexBridge.hostSync("writeFile", window.exdexBridge.hostSync("info").userData + "/settings.json", JSON.stringify({ ...window.settings, developerExtensions: true })));
        await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
        await page.evaluate(async () => {
            const info = await window.exdex.extensions.openFile();
            await window.exdex.extensions.install(info.sha256);
            await window.widgets.place("exdexex.server-load/load", "mod_globe");
        });
        await page.evaluate(p => window.workspace.focusPane(p) || window.workspace.focusTab(window.workspace.tabs.findIndex(x => window.workspace._panesOf(x.root).some(n => n.pane === p))), pane);
        const end = Date.now() + 20000;
        let shown = "";
        while (Date.now() < end && shown !== "it-bastion") {
            const frame = page.frames().find(f => f.url().endsWith("load.html"));
            shown = frame ? await frame.evaluate(() => document.getElementById("host").textContent).catch(() => "") : "";
            await delay(500);
        }
        assert.strictEqual(shown, "it-bastion");
    });

    await t.test("a host whose address a sync changed is not signed in to without a question", async () => {
        const folder = path.join(WORK, "sync");
        fs.mkdirSync(folder, { recursive: true });
        const id = await page.evaluate(async f => {
            await window.exdex.sync.set(f);
            return (await window.exdex.hosts.list()).find(h => h.label === "it-bastion").id;
        }, folder);
        const mine = fs.readdirSync(folder).find(f => f.endsWith(".json"));
        const data = JSON.parse(fs.readFileSync(path.join(folder, mine), "utf8"));
        assert.ok(!JSON.stringify(data).includes("it_key"), "key paths are not shared");
        const value = { ...data.items.hosts[id].value, hostname: "localhost", multiplexer: null };
        fs.writeFileSync(path.join(folder, "exdexex-other.json"), JSON.stringify({ version: 1, device: "other", items: { hosts: { [id]: { updatedAt: Date.now() + 1000, value } } } }));
        await page.evaluate(() => window.exdex.sync.run());
        const before = await tabs();
        await openHost("it-bastion");
        const ask = modal(T["ssh.addressChangedTitle"]);
        await ask.waitFor({ timeout: 10000 });
        assert.match(await ask.innerText(), /tester@127\.0\.0\.1:22231[\s\S]*tester@localhost:22231/);
        await ask.locator(".modal_buttons button", { hasText: T["modal.close"] }).click();
        await waitForText(/not confirmed/);
        await page.keyboard.press("Enter");
        await ask.waitFor({ timeout: 10000 });
        await ask.locator(".modal_buttons button", { hasText: T["ssh.addressAccept"] }).click();
        await answerPrompts(async () => (await tabs()) > before && /tester@exdexex-it-bastion:~\$/.test(await terminalText()), "");
        await page.evaluate(() => window.exdex.sync.set(""));
        assert.ok(!fs.existsSync(path.join(folder, mine)), "stopping takes the file out of the folder");
    });

    await t.test("the window had no uncaught errors", () => {
        assert.deepStrictEqual(pageErrors, []);
    });
});
