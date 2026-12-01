// Names the interface scripts use without declaring them. esbuild imports them from here
// into every script that uses one (tools/build-renderer.js), so the window needs no
// globals for them and Node's own `process` and `require` stay undefined.
import host from "../host.js";
import i18nModule from "../../i18n/index.js";

export { host };
export const path = host.path;
export const fs = host.fs;
export const ipc = host.ipc;
export const process = host.process;
export const __dirname = host.dirs.app;
export const i18n = i18nModule;

export const settingsDir = host.dirs.settings;
export const themesDir = host.dirs.themes;
export const keyboardsDir = host.dirs.keyboards;
export const fontsDir = host.dirs.fonts;
export const settingsFile = host.files.settings;
export const shortcutsFile = host.files.shortcuts;
export const lastWindowStateFile = host.files.lastWindowState;
