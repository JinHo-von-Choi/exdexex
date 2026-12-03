// Commands of a terminal as blocks: where each command's prompt and output are, its exit
// code and how long it ran. The shell integration marks them with OSC 133:
//   A  prompt starts    B  prompt ends, the command line starts
//   C  output starts    D;<exit code>  the command ended
// and OSC 633;E;<command> carries the command line (as in VS Code).
//
// Any program, also one on a server, can print these marks. They are only used to show
// things: nothing is run and nothing is decided because of them.

const MAX_BLOCKS = 200;
const MAX_COMMAND = 4000;

// Command text of an OSC 633;E mark: \\ is a backslash, \xHH a character
function unescapeCommand(text) {
    return text.replace(/\\(\\|x([0-9a-fA-F]{2}))/g, (m, all, hex) => hex ? String.fromCharCode(parseInt(hex, 16)) : "\\");
}
const printable = text => text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, " ").trim().slice(0, MAX_COMMAND);

function formatDuration(ms) {
    if (ms < 1000) return `${Math.round(ms)} ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
    const s = Math.round(ms / 1000);
    return s < 3600 ? `${Math.floor(s / 60)} m ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} m`;
}

class CommandBlocks {
    // term: xterm.js terminal; onChange() after a command started or ended; onMenu(block, event)
    constructor(term, { onChange = () => {}, onMenu = () => {} } = {}) {
        this.term = term;
        this.onChange = onChange;
        this.onMenu = onMenu;
        this.blocks = [];
        this.prompt = null;       // { marker, inputMarker, inputX } of the prompt on screen
        this.pendingCommand = null;
        this.position = null;     // block the navigation is at
        term.parser.registerOscHandler(133, data => { this._mark(data); return true; });
        term.parser.registerOscHandler(633, data => {
            if (data.startsWith("E;")) this.pendingCommand = printable(unescapeCommand(data.slice(2, 2 + MAX_COMMAND * 4)));
            return true;
        });
    }

    _mark(data) {
        const buffer = this.term.buffer.active;
        if (buffer.type === "alternate") return;
        const [kind, ...args] = data.split(";");
        switch (kind) {
            case "A": {
                const marker = this.term.registerMarker(0);
                if (!marker) return;
                if (this.prompt) this._dropPrompt();
                this.prompt = { marker, inputMarker: null, inputX: 0 };
                // Blocks whose place on the screen was cleared and is written again
                this.blocks.filter(b => b.marker.line >= marker.line).forEach(b => this._drop(b));
                this.position = null;
                break;
            }
            case "B":
                if (!this.prompt) return;
                this.prompt.inputMarker = this.term.registerMarker(0);
                this.prompt.inputX = buffer.cursorX;
                break;
            case "C": {
                // After a reload of the interface the prompt on screen was not seen
                if (!this.prompt && this.pendingCommand) this.prompt = { marker: this.term.registerMarker(-1), inputMarker: null, inputX: 0 };
                if (!this.prompt || !this.prompt.marker) return;
                // fish sends the command line with this mark
                const param = args.find(a => a.startsWith("cmdline_url="));
                if (param) { try { this.pendingCommand = printable(decodeURIComponent(param.slice(12))); } catch (e) { /* not valid */ } }
                const block = {
                    marker: this.prompt.marker,
                    output: this.term.registerMarker(0),
                    end: null, endX: 0,
                    command: this.pendingCommand || this._screenCommand(),
                    exit: null, started: Date.now(), startedAt: performance.now(), duration: null,
                    decorations: []
                };
                if (this.prompt.inputMarker) this.prompt.inputMarker.dispose();
                this.prompt = null;
                this.pendingCommand = null;
                if (!block.command || !block.output) { block.marker.dispose(); return; }
                block.marker.onDispose(() => this._forget(block));
                this.blocks.push(block);
                while (this.blocks.length > MAX_BLOCKS) this._drop(this.blocks[0]);
                this.onChange();
                break;
            }
            case "D": {
                const block = this.blocks[this.blocks.length - 1];
                if (!block || block.duration !== null) return;
                const code = parseInt(args[0], 10);
                block.exit = Number.isInteger(code) ? code : null;
                // The shell's own measure, when it gives one
                const ms = /^ms=(\d{1,12})$/.exec(args[1] || "");
                block.duration = ms ? Number(ms[1]) : performance.now() - block.startedAt;
                block.end = this.term.registerMarker(0);
                block.endX = buffer.cursorX;
                this._decorate(block);
                if (block.exit && window.settings.screenReaderMode === true) window.announce(_t("blocks.exit", { code: block.exit }));
                this.onChange();
                break;
            }
        }
    }

    // The command line as it stands on the screen between the marks B and C
    _screenCommand() {
        const p = this.prompt;
        if (!p || !p.inputMarker || p.inputMarker.line < 0) return "";
        const buffer = this.term.buffer.active;
        const to = buffer.baseY + buffer.cursorY;
        let text = "";
        for (let y = p.inputMarker.line; y < to || y === p.inputMarker.line; y++) {
            const line = buffer.getLine(y);
            if (!line) break;
            text += (y > p.inputMarker.line && !line.isWrapped ? "\n" : "") + line.translateToString(true, y === p.inputMarker.line ? p.inputX : 0);
        }
        return printable(text);
    }

    _dropPrompt() {
        this.prompt.marker.dispose();
        if (this.prompt.inputMarker) this.prompt.inputMarker.dispose();
        this.prompt = null;
    }

    _forget(block) {
        const i = this.blocks.indexOf(block);
        if (i < 0) return;
        this.blocks.splice(i, 1);
        block.decorations.forEach(d => d.dispose());
        if (block.output) block.output.dispose();
        if (block.end) block.end.dispose();
        this.onChange();
    }

    _drop(block) {
        this._forget(block);
        block.marker.dispose();
    }

    // A bar at the start of the prompt line, and the exit code of a failed command at its end
    _decorate(block) {
        const failed = block.exit !== null && block.exit !== 0;
        const bar = this.term.registerDecoration({ marker: block.marker, x: 0, width: 1, layer: "top" });
        if (bar) {
            bar.onRender(el => {
                if (el.dataset.ready) return;
                el.dataset.ready = "1";
                el.classList.add("command_bar");
                el.classList.toggle("failed", failed);
                el.title = [block.command, failed ? _t("blocks.exit", { code: block.exit }) : "", formatDuration(block.duration)].filter(Boolean).join("\n");
                el.addEventListener("mousedown", e => { e.stopPropagation(); e.preventDefault(); this.onMenu(block, e); });
            });
            block.decorations.push(bar);
        }
        if (failed) {
            const text = `✗ ${block.exit}`;
            const label = this.term.registerDecoration({ marker: block.marker, anchor: "right", x: 1, width: text.length + 1, layer: "top" });
            if (label) {
                label.onRender(el => {
                    el.classList.add("command_exit");
                    el.textContent = text;
                });
                block.decorations.push(label);
            }
        }
    }

    // Output of a finished command as text
    outputOf(block) {
        if (!block.output || block.output.line < 0) return "";
        const buffer = this.term.buffer.normal;
        const end = block.end && block.end.line >= 0 ? block.end.line + (block.endX > 0 ? 1 : 0) : buffer.length;
        let text = "";
        for (let y = block.output.line; y < end; y++) {
            const line = buffer.getLine(y);
            if (!line) break;
            const next = buffer.getLine(y + 1);
            const wraps = Boolean(next && next.isWrapped);
            // The next prompt follows output without a line break on the same line
            const cut = block.end && y === block.end.line ? block.endX : undefined;
            text += line.translateToString(!wraps, 0, cut) + (wraps ? "" : "\n");
        }
        return text.replace(/\n+$/, "\n");
    }

    scrollTo(block) {
        if (block.marker.line < 0) return;
        this.position = block;
        this.term.scrollToLine(block.marker.line);
        const flash = this.term.registerDecoration({ marker: block.marker, x: 0, width: this.term.cols, layer: "top" });
        if (!flash) return;
        flash.onRender(el => el.classList.add("command_flash"));
        setTimeout(() => flash.dispose(), 900);
    }

    // step -1: the command before, +1: the one after; from the newest when not navigating
    move(step) {
        if (!this.blocks.length) return false;
        const i = this.position ? this.blocks.indexOf(this.position) : this.blocks.length;
        const next = (i < 0 ? this.blocks.length : i) + step;
        if (next >= this.blocks.length) {
            this.position = null;
            this.term.scrollToBottom();
            return true;
        }
        this.scrollTo(this.blocks[Math.max(0, next)]);
        return true;
    }

    // The newest failed command before the one the navigation is at
    moveToFailed() {
        const end = this.position ? this.blocks.indexOf(this.position) : this.blocks.length;
        const failed = this.blocks.slice(0, end < 0 ? undefined : end).filter(b => b.exit);
        if (!failed.length) return false;
        this.scrollTo(failed[failed.length - 1]);
        return true;
    }

    // Plain data about the commands, newest last
    list() {
        return this.blocks.map(b => ({ command: b.command, exit: b.exit, started: b.started, duration: b.duration }));
    }
}

module.exports = { CommandBlocks, unescapeCommand, formatDuration };
