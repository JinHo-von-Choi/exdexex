// Reads and writes small zip files for extension packages. Reading refuses anything a package
// does not need: links, encryption, paths outside the package, names that differ only in
// case, and data that unpacks to more than the limits.
const zlib = require("zlib");

const MAX_FILES = 200;
const MAX_TOTAL = 20 * 1024 * 1024;
const S_IFMT = 0o170000, S_IFREG = 0o100000, S_IFDIR = 0o040000;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

// A path inside a package: parts of letters, digits, "_", "-", "." and spaces, joined by "/"
function isSafePath(name) {
    return name.length <= 200 && name.split("/").every(part => /^[\w.-][\w .-]*$/.test(part) && !part.startsWith("..") && !/[ .]$/.test(part)
        && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part));
}

// Map of path -> content of a zip file
function unzip(buf) {
    const fail = text => { throw new Error(`The package is not valid: ${text}`); };
    let end = -1;
    for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 65535; i--) {
        if (buf.readUInt32LE(i) === 0x06054B50) { end = i; break; }
    }
    if (end < 0) fail("no zip directory");
    const count = buf.readUInt16LE(end + 10);
    let pos = buf.readUInt32LE(end + 16);
    if (count === 0xFFFF || pos === 0xFFFFFFFF) fail("zip64 is not supported");
    if (count > MAX_FILES) fail("too many files");

    const files = new Map();
    const seen = new Set();
    let total = 0;
    for (let n = 0; n < count; n++) {
        if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014B50) fail("damaged directory");
        const flags = buf.readUInt16LE(pos + 8), method = buf.readUInt16LE(pos + 10);
        const crc = buf.readUInt32LE(pos + 16), packed = buf.readUInt32LE(pos + 20), size = buf.readUInt32LE(pos + 24);
        const nameLen = buf.readUInt16LE(pos + 28), extraLen = buf.readUInt16LE(pos + 30), commentLen = buf.readUInt16LE(pos + 32);
        const mode = buf.readUInt32LE(pos + 38) >>> 16, offset = buf.readUInt32LE(pos + 42);
        const name = buf.toString("utf8", pos + 46, pos + 46 + nameLen);
        pos += 46 + nameLen + extraLen + commentLen;

        if (flags & 1) fail("encrypted files");
        if ((mode & S_IFMT) !== 0 && (mode & S_IFMT) !== S_IFREG && (mode & S_IFMT) !== S_IFDIR) fail(`${name} is a link or special file`);
        const isDir = name.endsWith("/");
        if (!isSafePath(isDir ? name.slice(0, -1) : name)) fail(`the path "${name}" is not allowed`);
        if (isDir) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) fail(`${name} is there twice`);
        seen.add(key);
        total += size;
        if (total > MAX_TOTAL) fail("it unpacks to more than 20 MB");

        if (offset + 30 > buf.length || buf.readUInt32LE(offset) !== 0x04034B50) fail(`${name} is damaged`);
        const localNameLen = buf.readUInt16LE(offset + 26);
        if (buf.toString("utf8", offset + 30, offset + 30 + localNameLen) !== name) fail(`${name} has two names`);
        const start = offset + 30 + localNameLen + buf.readUInt16LE(offset + 28);
        const data = buf.subarray(start, start + packed);
        if (data.length !== packed) fail(`${name} is cut off`);
        let content;
        if (method === 0) {
            content = Buffer.from(data);
        } else if (method === 8) {
            // Never unpacks more than the size the directory announced
            try { content = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, size) }); } catch (e) { fail(`${name} cannot be unpacked`); }
        } else {
            fail(`${name} uses an unknown compression`);
        }
        if (content.length !== size || crc32(content) !== crc) fail(`${name} is damaged`);
        files.set(name, content);
    }
    for (const a of seen) for (const b of seen) if (b.startsWith(a + "/")) fail(`${a} is a file and a folder`);
    return files;
}

// Zip file with the given Map of path -> content
function zip(files) {
    const local = [], central = [];
    let offset = 0;
    for (const [name, data] of files) {
        const nameBuf = Buffer.from(name, "utf8");
        const content = Buffer.from(data);
        const packed = zlib.deflateRawSync(content, { level: 9 });
        const head = Buffer.alloc(30);
        head.writeUInt32LE(0x04034B50, 0);
        head.writeUInt16LE(20, 4);
        head.writeUInt16LE(0x0800, 6);      // names are UTF-8
        head.writeUInt16LE(8, 8);
        head.writeUInt16LE(0x21, 12);       // 1980-01-01
        head.writeUInt32LE(crc32(content), 14);
        head.writeUInt32LE(packed.length, 18);
        head.writeUInt32LE(content.length, 22);
        head.writeUInt16LE(nameBuf.length, 26);
        const dir = Buffer.alloc(46);
        dir.writeUInt32LE(0x02014B50, 0);
        dir.writeUInt16LE(0x0314, 4);
        head.copy(dir, 6, 4, 30);
        dir.writeUInt16LE(0, 30);
        dir.writeUInt32LE(((S_IFREG | 0o644) << 16) >>> 0, 38);
        dir.writeUInt32LE(offset, 42);
        local.push(head, nameBuf, packed);
        central.push(dir, nameBuf);
        offset += 30 + nameBuf.length + packed.length;
    }
    const centralBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054B50, 0);
    end.writeUInt16LE(files.size, 8);
    end.writeUInt16LE(files.size, 10);
    end.writeUInt32LE(centralBuf.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, centralBuf, end]);
}

module.exports = { zip, unzip, crc32, isSafePath, MAX_TOTAL };
