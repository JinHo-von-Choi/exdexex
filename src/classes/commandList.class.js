// HUD panel with the latest commands of the focused pane (shell integration needed)
const { formatDuration } = require("../renderer/command-blocks.js");

const ROWS = 3;

class CommandList {
    constructor(parentId) {
        this._element = document.createElement("div");
        this._element.id = "mod_commandlist";
        this._element.classList.add("empty");
        const title = document.createElement("h1");
        title.textContent = _t("blocks.panelTitle");
        this.table = document.createElement("table");
        this._element.append(title, this.table);
        document.getElementById(parentId).append(this._element);
        this.update();
    }

    update() {
        const term = window.term && window.term[window.currentTerm];
        const blocks = term && term.blocks ? term.blocks.blocks.slice(-ROWS).reverse() : [];
        this._element.classList.toggle("empty", !blocks.length);
        // The column is full: the list takes the place of the hardware panel
        document.body.classList.toggle("has_commands", blocks.length > 0);
        this.table.replaceChildren(...blocks.map(block => {
            const tr = document.createElement("tr");
            const failed = Boolean(block.exit);
            tr.classList.toggle("failed", failed);
            const cells = [
                block.command.split("\n")[0],
                block.duration === null ? _t("blocks.running") : formatDuration(block.duration),
                block.duration === null || block.exit === null ? "" : String(block.exit)
            ].map(text => {
                const td = document.createElement("td");
                td.textContent = text;
                return td;
            });
            tr.append(...cells);
            tr.title = block.command;
            tr.setAttribute("role", "button");
            tr.setAttribute("aria-label", [block.command, failed ? _t("blocks.exit", { code: block.exit }) : ""].filter(Boolean).join(", "));
            tr.addEventListener("click", () => {
                term.blocks.scrollTo(block);
                term.term.focus();
            });
            return tr;
        }));
    }
}

module.exports = { CommandList };
