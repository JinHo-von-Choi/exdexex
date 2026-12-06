// Checks of a built app that differ between operating systems: it starts, the system panels
// get data, the shell integration works, and HUD widgets are separated from the interface.
//
//   EXDEXEX_APP=<app executable> node --test tests/platform/app.test.js
//
// The app has to allow the test driver (fuse EnableNodeCliInspectArguments). It uses the
// settings folder of the current user on macOS, so run it on a machine made for tests.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { _electron: electron } = require("playwright-core");
const { zip } = require("../../src/shared/zip.js");
const fakeServer = require("./fake-server.js");
const T = require("../../src/i18n/en.json");

const APP = process.env.EXDEXEX_APP;
const delay = ms => new Promise(r => setTimeout(r, ms));

// Two widgets: one tries to leave its frame, the other never stops
const WIDGETS = zip(new Map([
    ["exdexex-extension.json", JSON.stringify({
        id: "test.platform", name: "Platform test", version: "1.0.0", publisher: "test", license: "MIT",
        contributes: { widgets: [{ id: "probe", name: "Probe", entry: "widgets/probe.html", permissions: ["hud.cpu"] }, { id: "loop", name: "Loop", entry: "widgets/loop.html" }] }
    })],
    ["widgets/probe.html", `<!doctype html><script src="/exdexex-widget.js"></script><body><script src="probe.js"></script>`],
    ["widgets/probe.js", `
        const r = {};
        const t = async (name, fn) => { try { r[name] = String(await fn()); } catch (e) { r[name] = "blocked"; } };
        (async () => {
            await t("fetch", () => fetch("https://example.com"));
            await t("parent", () => parent.document.title);
            await t("storage", () => localStorage.length);
            await t("popup", () => { if (!window.open("https://example.com")) throw 0; });
            await t("top", () => { top.location = "https://example.com"; });
            r.node = typeof require + typeof exdexBridge + typeof RTCPeerConnection + typeof WebTransport;
            window.result = r;
        })();
        exdexex.on("hud.cpu", cpu => { window.cpu = cpu.load; });`],
    ["widgets/loop.html", `<!doctype html><script src="/exdexex-widget.js"></script><script src="loop.js"></script>`],
    ["widgets/loop.js", "setTimeout(() => { for (;;) {} }, 4000);"]
]));

test("exDEXex on this operating system", { skip: APP ? false : "set EXDEXEX_APP", timeout: 600000 }, async t => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-platform-"));
    const env = Object.assign({}, process.env, { APPDATA: work, XDG_CONFIG_HOME: work, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" });
    // The bash of macOS is too old for the shell integration; zsh is the usual shell there
    if (process.platform === "darwin") {
        const settings = path.join(os.homedir(), "Library", "Application Support", "exDEXex");
        fs.mkdirSync(settings, { recursive: true });
        fs.writeFileSync(path.join(settings, "settings.json"), JSON.stringify({ shell: "zsh", shellArgs: "", cwd: os.homedir(), keyboard: "en-US", theme: "tron", language: "en", termFontSize: 15, audio: false, pingAddr: "1.1.1.1", clockHours: 24, forceFullscreen: true, excludeThreadsFromToplist: true }));
    }
    const app = await electron.launch({ executablePath: APP, args: ["--nointro"].concat((process.env.EXDEXEX_APP_ARGS || "").split(" ").filter(Boolean)), env, timeout: 200000 });
    t.after(() => app.close().catch(() => {}));
    const page = await app.firstWindow();
    const errors = [];
    page.on("pageerror", e => errors.push(e.stack || e.message));
    await page.waitForFunction(() => window.workspace && window.widgets && window.term[window.currentTerm], null, { timeout: 120000 });
    const until = async (what, fn, ms = 30000) => {
        const end = Date.now() + ms;
        let last;
        while (Date.now() < end) {
            last = await fn();
            if (last) return last;
            await delay(300);
        }
        await page.screenshot({ path: path.join(process.env.EXDEXEX_SHOTS || work, "failure-platform.png") }).catch(() => {});
        return assert.fail(`${what} did not happen`);
    };

    await t.test("system information arrives", async () => {
        await until("memory values", () => page.evaluate(() => window.si.mem().then(m => m.total > 0)));
        // What the panels show, not only what arrives
        await until("the system panels", () => page.evaluate(() => {
            const text = id => (document.getElementById(id) || { innerText: "" }).innerText;
            return /\d/.test(text("mod_ramwatcher")) && /\d+%/.test(text("mod_cpuinfo")) && document.querySelectorAll("#mod_toplist_table tr").length >= 3 && /\d/.test(text("mod_sysinfo"));
        }), 60000);
        await until("CPU load", () => page.evaluate(() => window.si.currentLoad().then(c => c.cpus.length > 0)));
    });

    await t.test("the shell runs commands and reports their exit codes", async () => {
        await until("a shell prompt", () => page.evaluate(() => Boolean(window.term[window.currentTerm].blocks.prompt)), 60000);
        for (const command of ["echo exdexex", process.platform === "win32" ? "Get-Item C:\\exdexex-nothing-here" : "false"]) {
            await page.evaluate(() => window.term[window.currentTerm].term.focus());
            await page.keyboard.type(command, { delay: 20 });
            await page.keyboard.press("Enter");
            await until(`the end of "${command}"`, () => page.evaluate(c => window.term[window.currentTerm].blocks.list().some(b => b.command === c && b.duration !== null), command));
        }
        const list = await page.evaluate(() => window.term[window.currentTerm].blocks.list());
        assert.deepStrictEqual(list.slice(-2).map(b => b.exit), [0, 1]);
    });

    // Installs a package file the way the window does
    const install = async (name, data) => {
        const file = path.join(work, name);
        fs.writeFileSync(file, data);
        await page.evaluate(() => {
            const { userData, sep } = window.exdexBridge.hostSync("info");
            window.exdexBridge.hostSync("writeFile", `${userData}${sep}settings.json`, JSON.stringify({ ...window.settings, developerExtensions: true }));
        });
        await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
        await page.evaluate(async () => {
            const info = await window.exdex.extensions.openFile();
            await window.exdex.extensions.install(info.sha256);
        });
    };

    await t.test("a widget shows the server of the focused SSH pane", async () => {
        const server = await fakeServer.start();
        t.after(() => server.close());
        const folder = path.join(__dirname, "../../examples/widgets/server-load");
        const files = new Map();
        for (const f of ["exdexex-extension.json", "widgets/load.html", "widgets/load.css", "widgets/load.js"]) files.set(f, fs.readFileSync(path.join(folder, f)));
        await install("load.exdexext", zip(files));
        await page.evaluate(() => window.widgets.place("exdexex.server-load/load", "mod_globe"));
        const frame = await until("the widget", async () => page.frames().find(f => f.url().endsWith("load.html")));
        const shown = () => frame.evaluate(() => ({ host: document.getElementById("host").textContent, memory: document.getElementById("mem").textContent }));
        await until("values of this computer", async () => /^\d+%$/.test((await shown()).memory));
        const localPane = await page.evaluate(() => window.currentTerm);

        const id = await page.evaluate(port => window.exdex.hosts.save({ label: "faked", hostname: "127.0.0.1", port, username: "u", useAgent: false, identityFiles: ["/nothing"] }).then(h => h.id), server.port);
        await page.evaluate(h => window.workspace.openSsh(h), id);
        const box = title => page.locator(".modal_popup", { has: page.locator("h1", { hasText: title }) }).last();
        await box(T["ssh.hostkeyTitle"]).locator(".modal_buttons button", { hasText: T["ssh.hostkeyAccept"] }).click({ timeout: 30000 });
        await box(T["ssh.passwordTitle"]).locator("input[type=password]").first().fill(server.password, { timeout: 30000 });
        await box(T["ssh.passwordTitle"]).locator(".modal_buttons button", { hasText: T["ssh.ok"] }).click();
        await until("the values of the server", async () => { const s = await shown(); return s.host === "faked" && s.memory === "90%"; }, 40000);
        // Back to this computer
        await page.evaluate(p => window.workspace.focusTab(window.workspace.tabs.findIndex(x => window.workspace._panesOf(x.root).some(n => n.pane === p))), localPane);
        await until("values of this computer again", async () => (await shown()).host === "", 20000);

        // In and out of the widget with the keyboard
        await page.evaluate(() => window.widgets.running.get("exdexex.server-load/load").frame.focus());
        assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), "IFRAME");
        await page.evaluate(() => window.useAppShortcut("FOCUS_NEXT_AREA"));
        assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest(".xterm"))));
        await page.evaluate(() => window.useAppShortcut("FOCUS_PREVIOUS_AREA"));
        assert.strictEqual(await page.evaluate(() => document.activeElement.tagName), "IFRAME");
        await page.evaluate(() => window.widgets.place("exdexex.server-load/load", ""));
    });

    await t.test("widgets run apart from the interface", async () => {
        await install("platform.exdexext", WIDGETS);
        await page.evaluate(async () => {
            await window.widgets.place("test.platform/probe", "mod_globe");
        });
        const frame = await until("the probe widget", async () => page.frames().find(f => f.url().endsWith("probe.html")));
        const result = await until("the probe's result", () => frame.evaluate(() => window.result && window.cpu !== undefined ? window.result : null));
        assert.deepStrictEqual(result, { fetch: "blocked", parent: "blocked", storage: "blocked", popup: "blocked", top: "blocked", node: "undefinedundefinedundefinedundefined" });
        // Leaving its own pages: nothing reaches another place, and no other page is shown
        const reached = [];
        const web = http.createServer((q, r) => { reached.push(q.url); r.end("outside"); }).listen(0, "127.0.0.1");
        web.on("connection", () => reached.push("connection"));
        t.after(() => web.close());
        await new Promise(r => web.once("listening", r));
        for (const url of [`http://127.0.0.1:${web.address().port}/?secret`, "https://example.com/?secret", "exdexext://other/widgets/x.html?secret", "data:text/html,outside"]) {
            // The frame of the widget placed before can still be listed for a moment after it
            // is removed; the navigation goes to the one that is still attached
            await until("the probe widget", async () => {
                const probe = page.frames().filter(f => f.url().endsWith("probe.html") && !f.isDetached()).pop();
                return probe && probe.evaluate(u => { setTimeout(() => { location.href = u; }, 0); return true; }, url).catch(e => {
                    if (/detached/i.test(e.message)) return false;
                    throw e;
                });
            });
            await delay(1500);
            const other = page.frames().filter(f => f !== page.mainFrame()).map(f => f.url()).filter(u => /example\.com|127\.0\.0\.1|^data:|other/.test(u));
            assert.deepStrictEqual(other, [], url);
            assert.match(page.url(), /ui\.html$/);
            await page.evaluate(async () => {
                await window.widgets.place("test.platform/probe", "");
                await window.widgets.place("test.platform/probe", "mod_globe");
            });
        }
        assert.deepStrictEqual(reached, []);
        await page.evaluate(() => window.widgets.place("test.platform/loop", "mod_conninfo"));
        await until("both widgets", () => page.evaluate(() => window.exdex.widgets.stats().then(x => x.length === 2)));
        const stats = await page.evaluate(() => window.exdex.widgets.stats());
        assert.strictEqual(stats.length, 2);
        assert.ok(stats.every(s => s.isolated), JSON.stringify(stats));
        await app.evaluate(({ BrowserWindow }) => {
            global.windowCrashes = [];
            BrowserWindow.getAllWindows()[0].webContents.on("render-process-gone", (e, d) => global.windowCrashes.push(d.reason));
        });
        // Playwright takes the end of a widget's process for a crash of the whole page, so from
        // here on the window is asked through the main process
        const inWindow = code => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(c), code);
        // The looping widget is stopped, and the interface answers all the time
        const slow = [];
        await until("the end of the looping widget", async () => {
            const start = Date.now();
            const stopped = await inWindow("!document.querySelector(\"iframe[src*='loop.html']\")");
            slow.push(Date.now() - start);
            return stopped;
        }, 40000);
        assert.ok(Math.max(...slow) < 4000, `an answer took ${Math.max(...slow)} ms`);
        await delay(1000);
        assert.deepStrictEqual(await app.evaluate(() => global.windowCrashes), []);
        await inWindow("window.exdex.extensions.remove('test.platform')");
    });

    await t.test("the window had no uncaught errors", () => assert.deepStrictEqual(errors, []));
});
