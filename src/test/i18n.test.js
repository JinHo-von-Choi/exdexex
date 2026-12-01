const test = require("node:test");
const assert = require("node:assert");
const { CATALOGS, pickLanguage, translator } = require("../i18n");

const placeholders = text => (text.match(/\{\w+\}/g) || []).sort();

test("every language has the English keys and the same placeholders", () => {
    for (const [language, catalog] of Object.entries(CATALOGS)) {
        for (const [key, text] of Object.entries(CATALOGS.en)) {
            assert.ok(key in catalog, `${language} lacks ${key}`);
            assert.deepStrictEqual(placeholders(catalog[key]), placeholders(text), `${language} ${key}`);
        }
        for (const key of Object.keys(catalog)) assert.ok(key in CATALOGS.en, `${language} has unknown key ${key}`);
    }
});

test("language comes from the setting, then the locale, then English", () => {
    assert.strictEqual(pickLanguage("ko", "en_US.UTF-8"), "ko");
    assert.strictEqual(pickLanguage("auto", "ko_KR.UTF-8"), "ko");
    assert.strictEqual(pickLanguage(undefined, "ko-KR"), "ko");
    assert.strictEqual(pickLanguage("auto", "C"), "en");
    assert.strictEqual(pickLanguage("xx", "fr_FR.UTF-8"), "en");
    assert.strictEqual(pickLanguage("auto", ""), "en");
});

test("placeholders are filled and unknown keys fall back", () => {
    const t = translator("ko");
    assert.strictEqual(t("tui.cores", { n: 8 }), "코어 8개");
    assert.strictEqual(t("no.such.key"), "no.such.key");
});
