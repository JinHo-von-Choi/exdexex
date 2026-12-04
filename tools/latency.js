// Measures the input latency of the terminal: the time from a key press in the window to the
// frame in which its character is drawn, with the whole interface running.
//
//   node tools/latency.js [app executable] [app arguments...]
//
// Without arguments it starts the source tree (build the bundle first:
// node tools/build-renderer.js). Each layout gets 200 key presses; the result is the median
// and the 95th percentile in milliseconds. Compare numbers of the same computer only.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { _electron: electron } = require("playwright-core");

const KEYS = 200;
const root = path.join(__dirname, "..");
const [executable, ...appArgs] = process.argv.slice(2);

(async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-latency-"));
    const app = await electron.launch({
        executablePath: executable || require("electron"),
        args: [...(executable ? appArgs : [path.join(root, "src"), "--no-sandbox"]), "--nointro"],
        env: Object.assign({}, process.env, { HOME: home, XDG_CONFIG_HOME: path.join(home, "config") })
    });
    try {
        const page = await app.firstWindow();
        await page.waitForFunction(() => window.workspace && window.updateCheck && window.term[window.currentTerm], null, { timeout: 60000 });
        // cat shows each key as the terminal driver echoes it, without a shell in between
        await page.evaluate(() => window.term[window.currentTerm].writelr("stty -icanon min 1; clear; cat > /dev/null"));
        await page.waitForTimeout(3000);
        for (const layout of ["fullhud", "workbench", "zen"]) {
            await page.evaluate(m => window.applyLayoutMode(m), layout);
            await page.waitForTimeout(3000);
            await page.evaluate(() => {
                const { term } = window.term[window.currentTerm];
                term.focus();
                window.__latency = [];
                let pressed = 0;
                window.__onKey = e => { if (e.key === "x") pressed = e.timeStamp; };
                window.addEventListener("keydown", window.__onKey, true);
                window.__sub = term.onRender(() => {
                    if (!pressed) return;
                    const from = pressed;
                    pressed = 0;
                    // The frame that shows what was just drawn
                    requestAnimationFrame(() => window.__latency.push(performance.now() - from));
                });
            });
            for (let i = 0; i < KEYS; i++) {
                await page.keyboard.press("x");
                // One key at a time: the next one waits until this one was drawn
                await page.waitForFunction(n => window.__latency.length >= n, i + 1, { timeout: 5000 }).catch(() => {});
                await page.waitForTimeout(40 + (i % 7) * 3);
            }
            const values = await page.evaluate(() => {
                window.removeEventListener("keydown", window.__onKey, true);
                window.__sub.dispose();
                return window.__latency;
            });
            values.sort((a, b) => a - b);
            const at = p => values[Math.min(values.length - 1, Math.floor(values.length * p))].toFixed(1);
            console.log(`${layout.padEnd(10)} median ${at(0.5)} ms   95% ${at(0.95)} ms   (${values.length} keys)`);
        }
    } finally {
        await app.close();
        fs.rmSync(home, { recursive: true, force: true });
    }
})().catch(e => { console.error(e); process.exit(1); });
