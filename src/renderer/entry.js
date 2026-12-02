// Entry of the window's script bundle (tools/build-renderer.js). The interface classes are
// globals because the scripts and the HTML they build refer to them by name.
require("./exdex.js");
require("./notice.js");
require("./areas.js");

const classes = [
    require("../classes/modal.class.js"),
    require("../classes/terminal.class.js"),
    require("../classes/docReader.class.js"),
    require("../classes/mediaPlayer.class.js"),
    require("../classes/filesystem.class.js"),
    require("../classes/keyboard.class.js"),
    require("../classes/updateChecker.class.js"),
    require("../classes/clock.class.js"),
    require("../classes/sysinfo.class.js"),
    require("../classes/hardwareInspector.class.js"),
    require("../classes/cpuinfo.class.js"),
    require("../classes/netstat.class.js"),
    require("../classes/conninfo.class.js"),
    require("../classes/locationGlobe.class.js"),
    require("../classes/ramwatcher.class.js"),
    require("../classes/toplist.class.js"),
    require("../classes/commandList.class.js"),
    require("../classes/fuzzyFinder.class.js"),
    require("../classes/audiofx.class.js")
];
classes.forEach(exports => Object.assign(window, exports));

require("../_renderer.js");
require("./terminal-area.js");
require("./settings-editor.js");
require("./shortcuts.js");
