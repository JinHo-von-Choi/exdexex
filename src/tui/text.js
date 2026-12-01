// Interface text of the terminal interface, in the language picked by setup()
const i18n = require("../i18n");
const { localeIsUtf8, CONSOLE_TERMS } = require("./caps.js");

let current = i18n.translator("en");

// The configured language, or the one of the locale. Languages other than English need a
// UTF-8 locale and a terminal whose font is not limited to Latin characters.
function setup(env, config = {}) {
    let language = i18n.pickLanguage(config.language, i18n.envLocale(env));
    if (language !== "en" && (!localeIsUtf8(env) || CONSOLE_TERMS.test(env.TERM || ""))) language = "en";
    current = i18n.translator(language);
    return current;
}

function tr(key, vars) {
    return current(key, vars);
}

module.exports = { setup, tr, current: () => current };
