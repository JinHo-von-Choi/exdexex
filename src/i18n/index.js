// Interface languages. Each language is one flat JSON file of "key": "text" pairs;
// texts may contain {name} placeholders. Keys missing from a language fall back to English.
const CATALOGS = {
    en: require("./en.json"),
    ko: require("./ko.json")
};
const LANGUAGES = Object.keys(CATALOGS);

// Language code ("ko") from a locale such as "ko_KR.UTF-8", "ko-KR" or "C"
function fromLocale(locale) {
    const code = String(locale || "").toLowerCase().split(/[_.@-]/)[0];
    return LANGUAGES.includes(code) ? code : null;
}

// `setting` is the configured language ("auto", "en", "ko", ...); the locales are tried in
// order when it is "auto" or unknown. English when nothing matches.
function pickLanguage(setting, ...locales) {
    if (setting && setting !== "auto" && LANGUAGES.includes(setting)) return setting;
    for (const locale of locales) {
        if (!locale) continue;
        return fromLocale(locale) || "en";
    }
    return "en";
}

// Locale of a POSIX environment, in the order the C library uses for messages
function envLocale(env) {
    return env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
}

function translator(language) {
    const catalog = CATALOGS[language] || CATALOGS.en;
    const t = (key, vars) => {
        let text = catalog[key];
        if (text === undefined) text = CATALOGS.en[key];
        if (text === undefined) return key;
        if (vars) text = text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
        return text;
    };
    t.has = key => key in catalog || key in CATALOGS.en;
    t.language = CATALOGS[language] ? language : "en";
    // BCP 47 tag for Intl date and number formatting
    t.locale = t.language === "ko" ? "ko-KR" : "en-US";
    return t;
}

module.exports = { LANGUAGES, CATALOGS, fromLocale, pickLanguage, envLocale, translator };
