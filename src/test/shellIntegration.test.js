const test = require("node:test");
const assert = require("node:assert");
const { withBlock, withoutBlock } = require("../main/sessions/remote-integration.js");
const { unescapeCommand } = require("../renderer/command-blocks.js");

test("removing the block restores a startup file exactly, also after installing twice", () => {
    for (const original of ["", "\n", "alias a=b\n", "no newline at end", "two\n\n", "\xc3\x28 bytes\n"]) {
        const twice = withBlock(withBlock(original, "hooks.bash"), "hooks.bash");
        assert.strictEqual(twice, withBlock(original, "hooks.bash"));
        assert.strictEqual(withoutBlock(twice), original);
    }
    assert.strictEqual(withoutBlock(withBlock(null, "hooks.bash")), null, "a file that did not exist is removed again");
    const edited = withBlock("a\n", "hooks.bash") + "added later\n";
    assert.strictEqual(withoutBlock(edited), "a\nadded later\n");
});

test("command text of the shell is decoded", () => {
    assert.strictEqual(unescapeCommand("echo \"a\\x3bb\\\\\\\\c\""), "echo \"a;b\\\\c\"");
    assert.strictEqual(unescapeCommand("a\\x0ab \\\\x41"), "a\nb \\x41");
});
