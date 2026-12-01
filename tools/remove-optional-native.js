// Removes optional native modules from the dependencies of the packaged app, before
// electron-builder rebuilds the native modules for Electron.
//
// cpu-features is an optional dependency of ssh2, used only to pick the cipher order. It does
// not compile against Electron's headers, and ssh2 works without it.
//
//   node tools/remove-optional-native.js <app folder>
const fs = require("fs");
const path = require("path");

const appDir = path.resolve(__dirname, "..", process.argv[2] || "prebuild-src");
for (const name of ["cpu-features"]) {
    const dir = path.join(appDir, "node_modules", name);
    if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
        console.log(`Removed ${path.relative(process.cwd(), dir)}`);
    }
}
