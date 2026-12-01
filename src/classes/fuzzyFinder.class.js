class FuzzyFinder {
    constructor() {
        if (document.getElementById("fuzzyFinder") || document.getElementById("settingsEditor")) {
            return false;
        }
        
        window.keyboard.detach();
        
        this.disp = new Modal({
            type: "custom",
            title: _t("fuzzy.title"),
            html: `<input type="search" id="fuzzyFinder" placeholder="${_t("fuzzy.placeholder")}" />
                <ul id="fuzzyFinder-results">
                    <li class="fuzzyFinderMatchSelected"></li>
                    <li></li>
                    <li></li>
                    <li></li>
                    <li></li>
                </ul>`,
            buttons: [
                {label: _t("fuzzy.select"), action: () => window.activeFuzzyFinder.submit()}
            ]
        }, () => {
            delete window.activeFuzzyFinder;
            window.keyboard.attach();
            window.term[window.currentTerm].term.focus();
        });
        
        this.input = document.getElementById("fuzzyFinder");
        this.results = document.getElementById("fuzzyFinder-results");
        
        this.input.addEventListener('input', e => {
            if ((e.inputType && e.inputType.startsWith("delete")) || (e.detail && e.detail.startsWith("delete"))) {
                this.input.value = "";
                this.search("");
            } else {
                this.search(this.input.value);
            }
        });
        this.input.addEventListener('change', e => {
                if (e.detail === "enter") {
                    this.submit();
                }
        });
        this.input.addEventListener('keydown', e => {
            let selectedEl,selected,next,nextEl;
            switch(e.key) {
                case 'Enter':
                    this.submit();
                    e.preventDefault();
                    break;
                case 'ArrowDown':
                    selectedEl = document.querySelector('li.fuzzyFinderMatchSelected');
                    selected = Number(selectedEl.id.substr(17));
                    next = (document.getElementById(`fuzzyFinderMatch-${selected+1}`)) ? selected+1 : 0;
                    nextEl = document.getElementById(`fuzzyFinderMatch-${next}`);
                    selectedEl.removeAttribute("class");
                    nextEl.setAttribute("class", "fuzzyFinderMatchSelected");
                    e.preventDefault();
                    break;
                case 'ArrowUp':
                    selectedEl = document.querySelector('li.fuzzyFinderMatchSelected');
                    selected = Number(selectedEl.id.substr(17));
                    next = (document.getElementById(`fuzzyFinderMatch-${selected-1}`)) ? selected-1: 0;
                    nextEl = document.getElementById(`fuzzyFinderMatch-${next}`);
                    selectedEl.removeAttribute("class");
                    nextEl.setAttribute("class", "fuzzyFinderMatchSelected");
                    e.preventDefault();
                    break;
                default:
                    // Do nothing, input event will be triggered
            }
        });
        
        this.search("");
        this.input.focus();
    }

    search(text) {
           let files = window.fsDisp.cwd;
           let i = 0;
           let results = files.filter(file => {
               if (i >= 5 || file.type === "showDisks" || file.type === "up") {
                    return false;
                } else if (file.name.toLowerCase().includes(text.toLowerCase())) {
                    i++
                    return true;
                }
           });
           
           results.sort((a, b) => {
               if (a.name.toLowerCase().startsWith(text.toLowerCase()) && !b.name.toLowerCase().startsWith(text.toLowerCase())) {
                   return -1;
            } else if (!a.name.toLowerCase().startsWith(text.toLowerCase()) && b.name.toLowerCase().startsWith(text.toLowerCase())) {
                return 1;
            } else {
                return 0;
            }
           });
              
        this._results = results;
        this.results.innerHTML = "";
        if (results.length === 0) {
            let li = document.createElement("li");
            li.className = "fuzzyFinderMatchSelected";
            li.textContent = _t("fuzzy.noResults");
            this.results.appendChild(li);
        }
        results.forEach((file, i) => {
            let li = document.createElement("li");
            li.id = `fuzzyFinderMatch-${i}`;
            if (i === 0) li.className = "fuzzyFinderMatchSelected";
            li.textContent = file.name;
            li.addEventListener("click", () => {
                let selected = document.querySelector("li.fuzzyFinderMatchSelected");
                if (selected) selected.removeAttribute("class");
                li.setAttribute("class", "fuzzyFinderMatchSelected");
            });
            this.results.appendChild(li);
        });
        for (let i = Math.max(results.length, 1); i < 5; i++) {
            this.results.appendChild(document.createElement("li"));
        }
    }
    submit() {
        let selected = document.querySelector("li.fuzzyFinderMatchSelected");
        let index = (selected && selected.id) ? Number(selected.id.substr(17)) : NaN;
        let file = this._results ? this._results[index] : undefined;
        if (!file) {
            this.disp.close();
            return;
        }

        let quoted = window._shellQuote(file.path || path.resolve(window.fsDisp.dirpath, file.name));
        if (quoted !== null) {
            window.term[window.currentTerm].write(quoted);
        }
        this.disp.close();
    }
}

module.exports = {
    FuzzyFinder
};
