// Signed lists: the list of files of a release (release.json) and the catalog of shared
// packages (index.json). A list is accepted only with a valid Ed25519 signature by one of
// the keys built into the app.
const crypto = require("crypto");

// The key in use and a backup key. When the key in use leaks, a release signed with the
// backup key removes it from this list.
const PUBLIC_KEYS = [
    "MCowBQYDK2VwAyEAjImJvO+yKUHapSRmxy0TR3e7oB4/sIorB54J6ZvE/Lo=",
    "MCowBQYDK2VwAyEAbJUyIVI7+DVHPz57rYJn1HB6C1CwwIeW+FD01oL9CPM="
];

const publicKey = base64 => crypto.createPublicKey({ key: Buffer.from(base64, "base64"), format: "der", type: "spki" });

// The signed purpose keeps a signature of one kind of list from being used for another
const message = (purpose, bytes) => Buffer.concat([Buffer.from(`exdexex ${purpose}\n`), bytes]);

function sign(purpose, bytes, privateKeyPem) {
    return crypto.sign(null, message(purpose, bytes), crypto.createPrivateKey(privateKeyPem)).toString("base64") + "\n";
}

// The parsed list, or an Error when no key signed these exact bytes
function open(purpose, bytes, signature, keys = PUBLIC_KEYS) {
    const sig = Buffer.from(String(signature).trim(), "base64");
    if (sig.length !== 64 || !keys.some(k => crypto.verify(null, message(purpose, bytes), publicKey(k), sig))) {
        throw new Error("The signature is not valid");
    }
    return JSON.parse(bytes.toString("utf8"));
}

module.exports = { PUBLIC_KEYS, sign, open };
