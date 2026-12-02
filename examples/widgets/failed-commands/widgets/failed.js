exdexex.on("commands.recent", commands => {
    const rows = commands.filter(c => c.exit).slice(-20).reverse().map(c => {
        const tr = document.createElement("tr");
        for (const text of [c.command, String(c.exit)]) {
            const td = document.createElement("td");
            td.textContent = text;
            tr.append(td);
        }
        return tr;
    });
    document.getElementById("list").replaceChildren(...rows);
});
