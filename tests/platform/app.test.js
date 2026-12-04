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
const os = require("os");
const path = require("path");
const { _electron: electron } = require("playwright-core");
const { zip } = require("../../src/shared/zip.js");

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

    await t.test("widgets run apart from the interface", async () => {
        const file = path.join(work, "platform.exdexext");
        fs.writeFileSync(file, WIDGETS);
        await page.evaluate(() => {
            const dir = window.exdexBridge.hostSync("info").userData;
            const sep = window.exdexBridge.hostSync("info").sep;
            window.exdexBridge.hostSync("writeFile", `${dir}${sep}settings.json`, JSON.stringify({ ...window.settings, developerExtensions: true }));
        });
        await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, file);
        await page.evaluate(async () => {
            const info = await window.exdex.extensions.openFile();
            await window.exdex.extensions.install(info.sha256);
            await window.widgets.place("test.platform/probe", "mod_globe");
            await window.widgets.place("test.platform/loop", "mod_conninfo");
        });
        const frame = await until("the probe widget", async () => page.frames().find(f => f.url().endsWith("probe.html")));
        const result = await until("the probe's result", () => frame.evaluate(() => window.result && window.cpu !== undefined ? window.result : null));
        assert.deepStrictEqual(result, { fetch: "blocked", parent: "blocked", storage: "blocked", node: "undefinedundefinedundefinedundefined" });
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
