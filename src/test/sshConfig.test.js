const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { importConfig } = require("../main/vault/ssh-config-import.js");

test("hosts are imported as ssh reads them, and unsupported parts are listed", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "exdexex-sshcfg-"));
    const ssh = path.join(home, ".ssh");
    fs.mkdirSync(path.join(ssh, "conf.d"), { recursive: true });
    fs.writeFileSync(path.join(ssh, "config"), [
        "Include conf.d/*.conf",
        "Host web web2",
        "    HostName 10.0.0.5",
        "    User=deploy",
        "    Port 2222",
        "    IdentityFile ~/.ssh/id_web",
        "    ForwardAgent yes",
        "    ProxyCommand nc -X 5 %h %p",
        "Host web",
        "    User someone-else",
        "Host *.prod !bastion",
        "    User admin",
        "Match host foo",
        "    User matched",
        "Host bastion",
        "    ProxyJump none",
        ""
    ].join("\n"));
    // An included file that includes the main file again
    fs.writeFileSync(path.join(ssh, "conf.d", "a.conf"), "Include config\nHost db\n  HostName db.internal\n  ProxyJump bastion\n");
    try {
        const { hosts, skipped } = importConfig(path.join(ssh, "config"), home);
        const by = Object.fromEntries(hosts.map(h => [h.alias, h]));
        assert.deepStrictEqual(Object.keys(by).sort(), ["bastion", "db", "web", "web2"]);
        assert.strictEqual(by.web.user, "deploy", "first value wins");
        assert.strictEqual(by.web.port, 2222);
        assert.deepStrictEqual(by.web.identityFiles, [path.join(home, ".ssh", "id_web")]);
        assert.strictEqual(by.web.forwardAgent, false);
        assert.strictEqual(by.web.forwardAgentRequested, true);
        assert.deepStrictEqual(by.web.skippedKeywords, ["proxycommand"]);
        assert.strictEqual(by.db.proxyJump, "bastion");
        assert.strictEqual(by.bastion.proxyJump, null);
        assert.strictEqual(by.bastion.port, 22);
        const reasons = skipped.map(s => s.reason);
        assert.ok(reasons.includes("include-loop"));
        assert.ok(reasons.includes("match-block"));
        assert.ok(skipped.some(s => s.reason === "host-pattern" && s.value === "*.prod"));
    } finally {
        fs.rmSync(home, { recursive: true, force: true });
    }
});
