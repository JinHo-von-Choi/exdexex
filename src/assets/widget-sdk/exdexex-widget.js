// Widget SDK of exDEXex. Load it first in the widget's page:
//   <script src="/exdexex-widget.js"></script>
//
//   exdexex.on("hud.cpu", cpu => ...)        data of a permission, whenever it changes
//   exdexex.on("theme", theme => ...)        colors of the interface (also as CSS variables)
//   exdexex.notify("text")                   short notice (permission "notify")
//   exdexex.permissions, exdexex.language    known after "ready"
//   exdexex.on("ready", () => ...)
//
// See docs/extensions.md for the data of each permission.
(() => {
    const listeners = new Map();
    const last = new Map();
    let port = null;

    const emit = (name, value) => {
        last.set(name, value);
        for (const fn of listeners.get(name) || []) {
            try { fn(value); } catch (e) { console.error(e); }
        }
    };

    window.exdexex = {
        permissions: [],
        language: "en",
        on(name, fn) {
            if (!listeners.has(name)) listeners.set(name, []);
            listeners.get(name).push(fn);
            if (last.has(name)) fn(last.get(name));
        },
        notify(text) {
            if (port) port.postMessage({ type: "notify", text: String(text) });
        }
    };

    const receive = msg => {
        switch (msg && msg.type) {
            case "ping":
                port.postMessage({ type: "pong", n: msg.n });
                break;
            case "init": {
                window.exdexex.permissions = msg.permissions;
                window.exdexex.language = msg.language;
                const root = document.documentElement.style;
                const { r, g, b, background } = msg.theme;
                root.setProperty("--color", `rgb(${r}, ${g}, ${b})`);
                root.setProperty("--color-faint", `rgba(${r}, ${g}, ${b}, 0.35)`);
                root.setProperty("--background", background);
                document.documentElement.lang = msg.language;
                emit("theme", msg.theme);
                emit("ready", true);
                break;
            }
            case "data":
                emit(msg.name, msg.value);
                break;
        }
    };
    window.addEventListener("message", e => {
        if (e.source !== window.parent || !e.data || e.data.type !== "exdexex-port" || !e.ports[0]) return;
        port = e.ports[0];
        port.onmessage = m => receive(m.data);
    });
    // F6 leaves the widget, as everywhere in the interface
    window.addEventListener("keydown", e => {
        if (e.key === "F6" && port) {
            e.preventDefault();
            port.postMessage({ type: "leave", back: e.shiftKey });
        }
    });
})();
