// Text that goes to a shell in one piece: pastes, and commands of snippets.
//
// Control characters are removed first. A pasted "end of paste" sequence (ESC [ 201 ~, or its
// one-byte form) could otherwise end the paste early, and the rest would run as typed
// commands. Text of several lines is shown before it is sent when the lines could run at
// once or in more than one place.
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

// { text, removed } - removed: how many control characters were taken out
function cleanText(input) {
    const text = String(input).replace(/\r\n?/g, "\n");
    const cleaned = text.replace(CONTROL, "");
    return { text: cleaned, removed: text.length - cleaned.length };
}

// Why several lines need a confirmation, or null.
// targets: [{ bracketed, production }] of the panes that get the text
function confirmReason(text, targets, typed = false) {
    if (!text.replace(/\n+$/, "").includes("\n")) return null;
    if (targets.length > 1) return "broadcast";
    if (targets.some(t => t.production)) return "production";
    if (typed || targets.some(t => !t.bracketed)) return "unbracketed";
    return null;
}

function ask(text, reason, count) {
    return new Promise(resolve => {
        let answered = false;
        const lines = text.replace(/\n+$/, "").split("\n").length;
        window.keyboard.detach();
        const send = () => { answered = true; modal.close(); };
        const modal = new Modal({
            type: "custom",
            title: _t("paste.title"),
            html: `<h5 class="${reason === "unbracketed" ? "" : "ssh_warning"}">${_t(`paste.reason.${reason}`, { lines, count })}</h5>
                <pre class="paste_preview"></pre>`,
            buttons: [{ label: _t("paste.send"), action: send }]
        }, () => {
            window.keyboard.attach();
            if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
            resolve(answered);
        });
        document.querySelector(`#modal_${modal.id} .paste_preview`).textContent = text;
    });
}

// Sends `input` to a pane and, with broadcast on, to the other panes of its tab.
// typed: as keystrokes (snippets) instead of as a paste; enter: press Enter afterwards
async function deliver(paneId, input, { typed = false, enter = false, broadcast = true } = {}) {
    const { text, removed } = cleanText(input);
    if (removed) window.notice(_t("paste.removed", { count: removed }));
    if (!text) return false;
    const before = window.workspace.inputTargets(paneId, broadcast);
    if (!before.panes.length) return false;
    const hosts = before.panes.some(n => n.kind === "ssh") ? await window.exdex.hosts.list() : [];
    const isProduction = n => n.kind === "ssh" && (hosts.find(h => h.id === n.hostId) || { tags: [] }).tags.some(t => t.toLowerCase() === "production");
    const reason = confirmReason(text, before.panes.map(n => ({ bracketed: window.term[n.pane].term.modes.bracketedPasteMode, production: isProduction(n) })), typed);
    if (reason && !await ask(text, reason, before.panes.length)) return false;
    // The panes may have changed while the question was open
    const now = window.workspace.inputTargets(paneId, broadcast);
    if (now.key !== before.key) {
        window.notice(_t("paste.changed"));
        return false;
    }
    for (const n of now.panes) {
        const term = window.term[n.pane];
        if (typed) term.sendInput(text.replace(/\n/g, "\r") + (enter ? "\r" : ""));
        else term.pasteText(text);
    }
    return true;
}

module.exports = { cleanText, confirmReason, deliver };
