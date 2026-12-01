// The window's tabs and panes (see renderer/workspace/workspace.js). The layout lives in
// memory while the app runs, so a UI reload gets back the same panes with their shells,
// and in a file, so the next start opens the same tabs (with new shells).
const fs = require("fs");
const path = require("path");

const MAX_BYTES = 256 * 1024;
const SAVE_DELAY_MS = 1000;

class WorkspaceStore {
    constructor(file) {
        this.file = file;
        this.layout = null;
        this._timer = null;
        try {
            const text = fs.readFileSync(file, "utf8");
            if (text.length <= MAX_BYTES) this.layout = JSON.parse(text);
        } catch (e) {
            // first start, or an unreadable file: start with one tab
        }
    }

    // Panes whose session id is no longer running get a new shell (see the renderer)
    get() {
        return this.layout;
    }

    set(layout) {
        let text;
        try {
            text = JSON.stringify(layout);
        } catch (e) {
            return false;
        }
        if (!layout || typeof layout !== "object" || text.length > MAX_BYTES) return false;
        this.layout = layout;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this._write(text), SAVE_DELAY_MS);
        return true;
    }

    _write(text) {
        const tmp = `${this.file}.tmp`;
        try {
            fs.mkdirSync(path.dirname(this.file), { recursive: true });
            fs.writeFileSync(tmp, text);
            fs.renameSync(tmp, this.file);
        } catch (e) {
            console.warn("Could not save the workspace layout:", e.message);
        }
    }
}

module.exports = { WorkspaceStore };
