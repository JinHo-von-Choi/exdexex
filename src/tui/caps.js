// Detects what the client terminal can show: colors, glyphs, synchronized output and
// image protocols. Environment variables often do not survive SSH, so the answers to
// terminal queries win when they arrive within the time limit.

const QUERY_TIMEOUT_MS = 200;
const NO_QUERY_TERMS = /^(linux|vt\d+|cons25|dumb)$/;
// Text consoles whose fonts have only Latin characters
const CONSOLE_TERMS = /^(linux|vt\d+|cons25)$/;

function localeIsUtf8(env) {
    const loc = env.LC_ALL || env.LC_CTYPE || env.LANG || "";
    return /utf-?8/i.test(loc);
}

// Starting point from the environment only
function fromEnv(env, config) {
    const term = env.TERM || "";
    let colorTier = 1;
    if (/256|direct|truecolor/.test(term) || env.COLORTERM) colorTier = 2;
    if (/^(truecolor|24bit)$/i.test(env.COLORTERM || "") || /direct|truecolor/.test(term)) colorTier = 3;
    if (CONSOLE_TERMS.test(term)) colorTier = 1;

    let glyphs = config.glyphs;
    if (glyphs === "auto") glyphs = localeIsUtf8(env) && !CONSOLE_TERMS.test(term) ? "braille" : "ascii";

    return {
        colorTier,
        decorColor: !("NO_COLOR" in env) || env.NO_COLOR === "",
        glyphs,
        sync: false,
        kitty: false,
        sixel: false,
        iterm2: env.TERM_PROGRAM === "iTerm.app",
        inMultiplexer: Boolean(env.TMUX || env.STY || /^(screen|tmux)/.test(term)),
        version: "",
        rtt: null,
        answered: false,
        cellSize: null,
        querySkipped: NO_QUERY_TERMS.test(term)
    };
}

// Sends the queries; `replies` is fed the reply sequences from the input parser.
// Resolves with the capabilities after DA1 arrives or the time limit passes.
function detect({ env, config, write, onReply }) {
    const caps = fromEnv(env, config);
    if (caps.querySkipped) return Promise.resolve(caps);

    const started = Date.now();
    return new Promise(resolve => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            onReply(null);
            if (caps.inMultiplexer) { caps.kitty = false; caps.sixel = false; caps.iterm2 = false; }
            resolve(caps);
        };
        onReply(seq => {
            let m;
            if ((m = /^\x1b\[\?([\d;]*)c$/.exec(seq))) {
                caps.answered = true;
                caps.rtt = Date.now() - started;
                if (m[1].split(";").includes("4")) caps.sixel = true;
                finish();
            } else if ((m = /^\x1bP>\|(.*?)(\x1b\\|\x07)$/.exec(seq))) {
                caps.version = m[1];
                if (/kitty|wezterm|ghostty|foot|contour|iterm2|alacritty|konsole|xterm\(/i.test(m[1])) caps.colorTier = Math.max(caps.colorTier, 3);
                if (/iterm2/i.test(m[1])) caps.iterm2 = true;
            } else if (/^\x1bP1\+r/.test(seq)) {
                caps.colorTier = 3;                       // XTGETTCAP RGB answered
            } else if ((m = /^\x1b\[\?2026;(\d)\$y$/.exec(seq))) {
                caps.sync = m[1] === "1" || m[1] === "2";
            } else if (/^\x1b_Gi=31;OK/.test(seq)) {
                caps.kitty = true;
            } else if ((m = /^\x1b\[6;(\d+);(\d+)t$/.exec(seq))) {
                caps.cellSize = { height: Number(m[1]), width: Number(m[2]) };
            }
        });
        const timer = setTimeout(finish, QUERY_TIMEOUT_MS);
        write(
            "\x1b[>0q" +                       // XTVERSION
            "\x1bP+q524742\x1b\\" +            // XTGETTCAP "RGB"
            "\x1b[?2026$p" +                   // DECRQM synchronized output
            "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\" +  // kitty graphics query
            "\x1b[16t" +                       // cell size in pixels (for sixel)
            "\x1b[c"                           // DA1, answered last by every terminal
        );
    });
}

module.exports = { detect, fromEnv, localeIsUtf8, CONSOLE_TERMS, NO_QUERY_TERMS, QUERY_TIMEOUT_MS };
