// SGNS: a simple app for looking up someone's sun and moon signs.
// Copyright (C) 2025-2026 Jeremy Kanter
// SPDX-License-Identifier: AGPL-3.0-or-later

// Minimal .ico and .zip writers. Both just wrap files that are already
// compressed (PNGs), so neither needs to compress anything itself.

// `images` is [{ size, data }], where data is a PNG as a Uint8Array.
export function createIco(images) {
    const header = new DataView(new ArrayBuffer(6 + 16 * images.length));
    header.setUint16(2, 1, true); // Type: icon
    header.setUint16(4, images.length, true);
    let offset = header.byteLength;
    images.forEach(({ size, data }, i) => {
        const at = 6 + 16 * i;
        header.setUint8(at, size % 256); // 0 means 256
        header.setUint8(at + 1, size % 256);
        header.setUint16(at + 4, 1, true); // Colour planes
        header.setUint16(at + 6, 32, true); // Bits per pixel
        header.setUint32(at + 8, data.length, true);
        header.setUint32(at + 12, offset, true);
        offset += data.length;
    });
    return new Blob([header, ...images.map(({ data }) => data)], { type: "image/x-icon" });
}

function crc32(data) {
    let crc = -1;
    for (const byte of data) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ~crc >>> 0;
}

// `files` is [{ name, data }]. Names can include folders.
export function createZip(files) {
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    const body = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const { name, data } of files) {
        const encoded = new TextEncoder().encode(name);
        // These fields are the same in the local and the directory header.
        const shared = new DataView(new ArrayBuffer(26));
        shared.setUint16(0, 20, true); // Version needed
        shared.setUint16(2, 0x0800, true); // Names are UTF-8
        shared.setUint16(6, time, true);
        shared.setUint16(8, date, true);
        shared.setUint32(10, crc32(data), true);
        shared.setUint32(14, data.length, true); // Compressed (it isn't)
        shared.setUint32(18, data.length, true);
        shared.setUint16(22, encoded.length, true);

        const local = new Uint8Array([0x50, 0x4b, 3, 4]);
        body.push(local, shared, encoded, data);

        const start = new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]); // Signature, version made by
        const end = new DataView(new ArrayBuffer(14));
        end.setUint32(10, offset, true);
        directory.push(start, shared, end, encoded);

        offset += 30 + encoded.length + data.length;
        directorySize += 46 + encoded.length;
    }

    const trailer = new DataView(new ArrayBuffer(22));
    trailer.setUint32(0, 0x06054b50, true);
    trailer.setUint16(8, files.length, true);
    trailer.setUint16(10, files.length, true);
    trailer.setUint32(12, directorySize, true);
    trailer.setUint32(16, offset, true);
    return new Blob([...body, ...directory, trailer], { type: "application/zip" });
}
