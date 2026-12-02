// Which IPC messages the main process answers: only those of the app window's own page.
// Frames inside the page (HUD widgets, see main/extensions) are separate and are refused.
let getWindow = () => null;

function fromWindow(e) {
    const win = getWindow();
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
    return Boolean(e.senderFrame) && e.senderFrame.parent === null;
}

module.exports = {
    useWindow: fn => { getWindow = fn; },
    fromWindow
};
