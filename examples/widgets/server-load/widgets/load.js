const POINTS = 60;
const color = () => getComputedStyle(document.documentElement).getPropertyValue("--color");

function graph(id) {
    const canvas = document.getElementById(id);
    let values = [];
    return {
        add(percent) {
            values = [...values, percent].slice(-POINTS);
            const w = canvas.width = canvas.clientWidth, h = canvas.height = canvas.clientHeight;
            const c = canvas.getContext("2d");
            c.strokeStyle = color();
            c.beginPath();
            values.forEach((v, i) => c.lineTo(w * i / (POINTS - 1), h - h * v / 100));
            c.stroke();
        },
        clear() { values = []; }
    };
}

const cpuGraph = graph("cpu-graph"), memGraph = graph("mem-graph");
let host = null;

exdexex.on("session.info", info => {
    // Another computer: its graph starts empty
    const name = info.kind === "ssh" ? info.label || "SSH" : "";
    if (name !== host) { cpuGraph.clear(); memGraph.clear(); }
    host = name;
    document.getElementById("host").textContent = name;
});
exdexex.on("hud.cpu", cpu => {
    document.getElementById("cpu").textContent = `${cpu.load.toFixed(0)}%`;
    cpuGraph.add(cpu.load);
});
exdexex.on("hud.memory", mem => {
    const percent = 100 * mem.active / mem.total;
    document.getElementById("mem").textContent = `${percent.toFixed(0)}%`;
    memGraph.add(percent);
});
