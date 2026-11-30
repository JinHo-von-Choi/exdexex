// Splits the client's input stream into events: key bytes, pastes, mouse reports and
// replies to our terminal queries. Escape sequences are kept intact so they can be
// forwarded to the shell unchanged.

const MENU_KEYS = { F9: "\x1b[20~", F10: "\x1b[21~", F11: "\x1b[23~", F12: "\x1b[24~" };
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

class InputParser {
    constructor({ menuKey = "F12", onEvent }) {
        this.menuSeq = MENU_KEYS[menuKey] || MENU_KEYS.F12;
        this.onEvent = onEvent;
        this.buf = "";
        this.paste = null;
        this.expectReplies = false;   // true while terminal query replies may arrive
        this.mouseX10 = false;        // the client reports mouse in X10 encoding
        this.timer = null;
    }

    feed(data) {
        this.buf += data;
        clearTimeout(this.timer);
        this.parse(false);
        // A lone or unfinished escape sequence is flushed as typed keys after 30ms
        if (this.buf) this.timer = setTimeout(() => this.parse(true), 30);
    }

    emit(type, data, extra) {
        this.onEvent(Object.assign({ type, data }, extra));
    }

    parse(flush) {
        while (this.buf.length) {
            if (this.paste !== null) {
                const end = this.buf.indexOf(PASTE_END);
                if (end === -1) {
                    // Keep a possible partial end marker for the next chunk
                    const keep = flush ? 0 : Math.min(this.buf.length, PASTE_END.length - 1);
                    this.paste += this.buf.slice(0, this.buf.length - keep);
                    this.buf = this.buf.slice(this.buf.length - keep);
                    if (flush) { this.emit("paste", this.paste); this.paste = null; }
                    return;
                }
                this.paste += this.buf.slice(0, end);
                this.buf = this.buf.slice(end + PASTE_END.length);
                this.emit("paste", this.paste);
                this.paste = null;
                continue;
            }

            const esc = this.buf.indexOf("\x1b");
            if (esc > 0) {
                this.emit("key", this.buf.slice(0, esc));
                this.buf = this.buf.slice(esc);
                continue;
            }
            if (esc === -1) {
                this.emit("key", this.buf);
                this.buf = "";
                return;
            }

            const len = sequenceLength(this.buf, this.mouseX10);
            if (len === 0) {
                if (!flush) return;
                // Unfinished sequence or a lone Escape key
                if (this.buf === "\x1b") { this.emit("escape", "\x1b"); this.buf = ""; return; }
                this.emit("key", this.buf);
                this.buf = "";
                return;
            }
            const seq = this.buf.slice(0, len);
            this.buf = this.buf.slice(len);
            this.dispatch(seq);
        }
    }

    dispatch(seq) {
        if (seq === PASTE_START) { this.paste = ""; return; }
        if (seq === this.menuSeq) { this.emit("menu", seq); return; }
        let m;
        if ((m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(seq))) {
            this.emit("mouse", seq, { button: +m[1], x: +m[2] - 1, y: +m[3] - 1, release: m[4] === "m" });
            return;
        }
        if (seq.startsWith("\x1b[M") && seq.length === 6) {
            const b = seq.charCodeAt(3) - 32;
            this.emit("mouse", seq, { button: b, x: seq.charCodeAt(4) - 33, y: seq.charCodeAt(5) - 33, release: (b & 3) === 3 });
            return;
        }
        if (isReply(seq)) {
            this.emit("reply", seq);
            if (this.expectReplies) return;
        }
        this.emit("key", seq);
    }
}

// Terminal replies we may get to our capability queries
function isReply(seq) {
    return /^\x1b\[\?[\d;]*c$/.test(seq) ||             // DA1
        /^\x1b\[\?\d+;\d+\$y$/.test(seq) ||             // DECRQM
        /^\x1b\[[46];\d+;\d+t$/.test(seq) ||            // window/cell size
        /^\x1bP[>!]\|/.test(seq) ||                     // XTVERSION
        /^\x1bP[01]\+r/.test(seq) ||                    // XTGETTCAP
        /^\x1b_G/.test(seq) ||                           // kitty graphics
        /^\x1b\]1337;ReportCellSize/.test(seq);         // iTerm2
}

// Length of the complete escape sequence at the start of s, or 0 if it is unfinished
function sequenceLength(s, mouseX10) {
    if (s.length < 2) return 0;
    const c = s[1];
    if (c === "[") {
        if (mouseX10 && s.startsWith("\x1b[M")) return s.length >= 6 ? 6 : 0;
        for (let i = 2; i < s.length; i++) {
            const code = s.charCodeAt(i);
            if (code >= 0x40 && code <= 0x7e) return i + 1;
            if (code < 0x20) return i;  // malformed, cut here
        }
        return 0;
    }
    if (c === "O") return s.length >= 3 ? 3 : 0;
    if (c === "]" || c === "P" || c === "_" || c === "^" || c === "X") {
        // String sequences end with BEL or ST (ESC \)
        for (let i = 2; i < s.length; i++) {
            if (s[i] === "\x07") return i + 1;
            if (s[i] === "\x1b" && s[i + 1] === "\\") return i + 2;
            if (s[i] === "\x1b" && i + 1 < s.length) return i;
        }
        return 0;
    }
    // Alt+key or a doubled escape
    return 2;
}

module.exports = { InputParser, MENU_KEYS };
