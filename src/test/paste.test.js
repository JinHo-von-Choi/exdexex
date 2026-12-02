const test = require("node:test");
const assert = require("node:assert");
const { cleanText, confirmReason } = require("../renderer/paste.js");

test("pasted text cannot end the paste early or carry control characters", () => {
    assert.deepStrictEqual(cleanText("a\x1b[201~rm -rf\x9b201~b\r\nc\td\x7f\x00"), { text: "a[201~rm -rf201~b\nc\td", removed: 4 });
    assert.deepStrictEqual(cleanText("한글 é ✓ 🙂"), { text: "한글 é ✓ 🙂", removed: 0 });
});

test("several lines are confirmed when they could run at once or in several places", () => {
    const safe = { bracketed: true, production: false };
    assert.strictEqual(confirmReason("one line\n", [{ bracketed: false, production: true }]), null);
    assert.strictEqual(confirmReason("a\nb", [safe]), null);
    assert.strictEqual(confirmReason("a\nb", [{ bracketed: false, production: false }]), "unbracketed");
    assert.strictEqual(confirmReason("a\nb", [{ bracketed: true, production: true }]), "production");
    assert.strictEqual(confirmReason("a\nb", [safe, safe]), "broadcast");
    assert.strictEqual(confirmReason("a\nb", [safe], true), "unbracketed");
});
