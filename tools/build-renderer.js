// Builds the window's script bundle, src/renderer/dist/renderer.js, from src/renderer/entry.js.
// The window has no Node.js: "path" and the Node globals the scripts use come from
// src/renderer/shims, and Node modules that need the computer (fs, net, ...) are not allowed.
//
//   node tools/build-renderer.js [app folder] [--minify]
//
// The app folder defaults to src; the release build passes prebuild-src.
const path = require("path");
const esbuild = require("esbuild");

const args = process.argv.slice(2);
const minify = args.includes("--minify");
const appDir = path.resolve(__dirname, "..", args.find(a => !a.startsWith("--")) || "src");

const NODE_ONLY = ["fs", "os", "net", "dns", "child_process", "electron", "@electron/remote", "https", "http", "crypto", "stream", "util"];

esbuild.build({
    entryPoints: [path.join(appDir, "renderer", "entry.js")],
    outfile: path.join(appDir, "renderer", "dist", "renderer.js"),
    bundle: true,
    platform: "browser",
    format: "iife",
    target: "chrome140",
    minify,
    sourcemap: minify ? false : "linked",
    legalComments: "none",
    inject: [path.join(appDir, "renderer", "shims", "inject.js")],
    alias: { path: path.join(appDir, "renderer", "shims", "path-current.js") },
    nodePaths: [path.join(appDir, "node_modules")],
    logLevel: "warning",
    plugins: [{
        name: "no-node-modules",
        setup(build) {
            const filter = new RegExp(`^(node:)?(${NODE_ONLY.map(m => m.replace(/[/@]/g, "\\$&")).join("|")})(/.*)?$`);
            build.onResolve({ filter }, a => ({
                errors: [{ text: `"${a.path}" needs Node.js, which the window does not have; ask the main process through renderer/host.js` }]
            }));
        }
    }]
}).then(() => {
    // A minified build has no source map; drop one left by an earlier development build
    if (minify) require("fs").rmSync(path.join(appDir, "renderer", "dist", "renderer.js.map"), { force: true });
    console.log(`Built ${path.relative(process.cwd(), path.join(appDir, "renderer", "dist", "renderer.js"))}`);
}).catch(() => process.exit(1));
