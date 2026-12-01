// Encryption of the secret store (vault.secrets.enc) and of vault exports (.exdexvault).
//
// File format (JSON):
//   { version: 1, keyWrap, kdf, wrappedKey, iv, tag, data }
//   keyWrap  "os": the data key is wrapped by the OS key store (Electron safeStorage)
//            "password": the data key is wrapped with a key derived from a master password
//            "export": a .exdexvault file; the data is encrypted directly with the key derived
//            from the export password, and the file also has format: "exdexvault"
//   kdf      scrypt parameters and salt (password mode only)
//   data     the secrets, AES-256-GCM with a fresh 96-bit IV on every save. version,
//            keyWrap and kdf are authenticated as additional data, so they cannot be
//            altered (e.g. to weaker KDF settings) without the file failing to open.
const crypto = require("crypto");

const VERSION = 1;
// scrypt (Node's crypto.scrypt). Electron's Node is built on BoringSSL, which has no
// Argon2, so crypto.argon2 is not available in the app. N = 2^17, r = 8 needs 128 MiB.
const KDF_DEFAULTS = { algorithm: "scrypt", N: 131072, r: 8, p: 1 };
// Limits for files to import: higher costs would let a crafted file stall the app.
// The memory scrypt needs (128 * N * r bytes) may not exceed 1 GiB either.
const KDF_LIMITS = { N: 1048576, r: 16, p: 4 };
const KDF_MAX_MEMORY = 1024 * 1024 * 1024;
const EXPORT_FORMAT = "exdexvault";
const MIN_EXPORT_PASSWORD = 8;

function aad(header) {
    return Buffer.from(JSON.stringify({ version: header.version, keyWrap: header.keyWrap, kdf: header.kdf || null }));
}

function seal(key, plaintext, header) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad(header));
    const data = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") };
}

function open(key, sealed, header) {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
    decipher.setAAD(aad(header));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]);
}

function checkKdf(kdf) {
    if (!kdf || kdf.algorithm !== "scrypt") throw new Error("Unsupported key derivation");
    for (const k of ["N", "r", "p"]) {
        const v = Number(kdf[k]);
        if (!Number.isInteger(v) || v < 1 || v > KDF_LIMITS[k]) throw new Error(`Key derivation setting ${k} is out of range`);
    }
    if ((kdf.N & (kdf.N - 1)) !== 0 || kdf.N < 2) throw new Error("Key derivation setting N is out of range");
    if (128 * kdf.N * kdf.r > KDF_MAX_MEMORY) throw new Error("Key derivation needs more memory than allowed");
    if (typeof kdf.salt !== "string" || Buffer.from(kdf.salt, "base64").length < 16) throw new Error("Key derivation salt is missing");
}

// 32-byte key from a password
function deriveKey(password, kdf) {
    checkKdf(kdf);
    return new Promise((resolve, reject) => {
        // scrypt needs about 128 * N * r bytes; Node's default limit is 32 MiB
        const maxmem = 128 * kdf.N * kdf.r + 64 * 1024 * 1024;
        crypto.scrypt(Buffer.from(String(password), "utf8"), Buffer.from(kdf.salt, "base64"), 32,
            { N: kdf.N, r: kdf.r, p: kdf.p, maxmem }, (err, key) => err ? reject(err) : resolve(key));
    });
}

function newKdf() {
    return Object.assign({}, KDF_DEFAULTS, { salt: crypto.randomBytes(16).toString("base64") });
}

// The data key wrapped (encrypted) with the password key, authenticated with the header
function wrapWithPassword(dataKey, passwordKey, header) {
    return seal(passwordKey, dataKey, header);
}

function unwrapWithPassword(wrapped, passwordKey, header) {
    try {
        return open(passwordKey, wrapped, header);
    } catch (e) {
        throw new Error("Wrong password");
    }
}

// Builds the file content for `secrets` (any JSON value)
function encryptFile(secrets, dataKey, header) {
    const full = Object.assign({ version: VERSION }, header);
    return Object.assign({}, full, seal(dataKey, Buffer.from(JSON.stringify(secrets), "utf8"), full));
}

function decryptFile(file, dataKey) {
    if (!file || file.version !== VERSION) throw new Error("Unsupported vault file version");
    const header = { version: file.version, keyWrap: file.keyWrap, kdf: file.kdf || null };
    let plain;
    try {
        plain = open(dataKey, file, header);
    } catch (e) {
        throw new Error("The vault file is damaged or was changed");
    }
    return JSON.parse(plain.toString("utf8"));
}

// Text of a .exdexvault file holding `payload`, encrypted with `password`
async function encryptExport(payload, password) {
    if (String(password).length < MIN_EXPORT_PASSWORD) throw new Error(`The password needs at least ${MIN_EXPORT_PASSWORD} characters`);
    const kdf = newKdf();
    const key = await deriveKey(password, kdf);
    try {
        return JSON.stringify(Object.assign({ format: EXPORT_FORMAT }, encryptFile(payload, key, { keyWrap: "export", kdf })));
    } finally {
        key.fill(0);
    }
}

// The payload of a .exdexvault file. A wrong password and a changed file give the same
// error: AES-GCM cannot tell them apart.
async function decryptExport(text, password) {
    let file;
    try {
        file = JSON.parse(text);
    } catch (e) {
        file = null;
    }
    if (!file || file.format !== EXPORT_FORMAT || file.keyWrap !== "export") throw new Error("This is not an exDEXex vault file");
    if (file.version !== VERSION) throw new Error("Unsupported vault file version");
    const key = await deriveKey(password, file.kdf);
    try {
        return decryptFile(file, key);
    } catch (e) {
        throw new Error("Wrong password, or the file was changed");
    } finally {
        key.fill(0);
    }
}

module.exports = { VERSION, KDF_LIMITS, KDF_MAX_MEMORY, newKdf, checkKdf, deriveKey, wrapWithPassword, unwrapWithPassword, encryptFile, decryptFile, encryptExport, decryptExport };
