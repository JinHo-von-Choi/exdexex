// Moving through the interface with the keyboard: Ctrl+F6 goes to the next area (terminal,
// tabs, recent commands, files, widgets), the arrow keys move inside one, Enter activates,
// Escape goes back to the terminal.
const visible = el => el.offsetParent !== null && el.getClientRects().length > 0;
const items = selector => [...document.querySelectorAll(selector)].filter(visible);

const AREAS = [
    { name: "tabs", items: () => items("#main_shell_tabs > li") },
    { name: "commands", items: () => items("#mod_commandlist tr") },
    { name: "files", items: () => items("#fs_disp_container > div") },
    { name: "widgets", items: () => items("div.widget_box iframe, div.widget_box button") }
];

const toTerminal = () => {
    const term = window.term[window.currentTerm];
    if (term) term.term.focus();
};
const currentArea = () => AREAS.findIndex(a => a.items().some(el => el === document.activeElement || el.contains(document.activeElement)));

function focusItem(el) {
    if (el.tabIndex < 0 || !el.hasAttribute("tabindex")) el.tabIndex = -1;
    el.focus();
    el.scrollIntoView({ block: "nearest" });
}

// step 1: next area, -1: the one before. The terminal is the first.
window.focusArea = step => {
    const count = AREAS.length + 1;
    let i = currentArea() + 1;           // 0 is the terminal
    for (let n = 0; n < count; n++) {
        i = (i + step + count) % count;
        if (i === 0) return toTerminal();
        const list = AREAS[i - 1].items();
        if (!list.length) continue;
        const active = list.find(el => el.classList.contains("active"));
        return focusItem(active || list[0]);
    }
};

window.addEventListener("keydown", e => {
    const index = currentArea();
    if (index < 0 || e.ctrlKey || e.altKey || e.metaKey) return;
    const list = AREAS[index].items();
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (move) {
        focusItem(list[(i + move + list.length) % list.length]);
    } else if (e.key === "Home" || e.key === "End") {
        focusItem(list[e.key === "Home" ? 0 : list.length - 1]);
    } else if (e.key === "Enter" || e.key === " ") {
        list[i].click();
        // Opening a folder draws the list again
        if (AREAS[index].name === "files") setTimeout(() => {
            const again = AREAS[index].items();
            if (again.length && (document.activeElement === document.body || !document.activeElement)) focusItem(again[0]);
        }, 700);
    } else if (e.key === "Delete" && AREAS[index].name === "tabs") {
        const close = list[i].querySelector(".tab_close");
        if (close) close.click();
    } else if (e.key === "Escape") {
        toTerminal();
    } else {
        return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
}, true);

// Text read out by screen readers
window.announce = text => {
    let region = document.getElementById("announcer");
    if (!region) {
        region = document.createElement("div");
        region.id = "announcer";
        region.setAttribute("role", "status");
        region.setAttribute("aria-live", "polite");
        document.body.append(region);
    }
    region.textContent = text;
};

// Fewer moving parts, when the system or the settings ask for it
window.reducedMotion = () => window.settings.reduceMotion === true || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
window.applyReducedMotion = () => document.documentElement.classList.toggle("reduce_motion", window.reducedMotion());
