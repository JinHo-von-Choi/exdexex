// Helpers for the process lists (top processes panel and the process list window).
// The rows come from the shared systeminformation cache, so they are never modified here.

// One row per process name, keeping the lowest PID and summing CPU and memory.
// Returns new row objects; the input list and its rows are left unchanged.
function mergeByName(list) {
    const byName = new Map();
    for (const proc of [...list].sort((a, b) => a.pid - b.pid)) {
        const kept = byName.get(proc.name);
        if (kept) {
            kept.cpu += proc.cpu;
            kept.mem += proc.mem;
        } else {
            byName.set(proc.name, Object.assign({}, proc));
        }
    }
    return [...byName.values()];
}

// Copies of the rows to show, merged by name when the setting asks for it
function displayRows(list, mergeSameName) {
    return mergeSameName ? mergeByName(list) : list.map(proc => Object.assign({}, proc));
}

// Highest CPU first, memory breaking ties (same order as before)
function byUsage(a, b) {
    return (b.cpu - a.cpu) * 100 + b.mem - a.mem;
}

module.exports = { mergeByName, displayRows, byUsage };
