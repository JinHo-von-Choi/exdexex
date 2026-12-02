// Short messages in a corner of the window that go away by themselves
window.notice = (text, title = "") => {
    let box = document.getElementById("notices");
    if (!box) {
        box = document.createElement("div");
        box.id = "notices";
        box.setAttribute("role", "status");
        document.body.append(box);
    }
    const el = document.createElement("div");
    if (title) {
        const b = document.createElement("b");
        b.textContent = title;
        el.append(b);
    }
    el.append(document.createTextNode(String(text)));
    el.addEventListener("click", () => el.remove());
    box.append(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.remove(), 8000);
};

// Opens a link of the terminal output. The text of an OSC 8 link can differ from its
// address, so the address is shown first.
window.confirmLink = uri => {
    let url;
    try { url = new URL(uri); } catch (e) { return; }
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    window.keyboard.detach();
    const modal = new Modal({
        type: "custom",
        title: _t("link.title"),
        html: `<h5>${_t("link.message")}</h5><p class="link_address">${window._escapeHtml(url.href)}</p>`,
        buttons: [{ label: _t("link.open"), action: () => { host.openExternal(url.href); modal.close(); } }]
    }, () => {
        window.keyboard.attach();
        if (window.term[window.currentTerm]) window.term[window.currentTerm].term.focus();
    });
};
