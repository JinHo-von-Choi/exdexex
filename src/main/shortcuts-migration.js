// Adds the default app shortcuts that are missing from a user's shortcuts.json.
// A default is skipped when its action is already bound, or when the user already uses its
// key combination for something else; the user's own bindings always win.
function mergeShortcuts(current, defaults) {
    const list = Array.isArray(current) ? current.slice() : [];
    const norm = t => String(t).toLowerCase().split("+").sort().join("+");
    const usedKeys = new Set(list.filter(c => c && c.trigger).map(c => norm(c.trigger)));
    const boundActions = new Set(list.filter(c => c && c.type === "app").map(c => c.action));
    const added = [], skipped = [];
    for (const cut of defaults) {
        if (cut.type !== "app" || boundActions.has(cut.action)) continue;
        if (usedKeys.has(norm(cut.trigger))) {
            skipped.push(cut);
            continue;
        }
        list.push(Object.assign({}, cut));
        usedKeys.add(norm(cut.trigger));
        added.push(cut);
    }
    return { list, added, skipped };
}

module.exports = { mergeShortcuts };
