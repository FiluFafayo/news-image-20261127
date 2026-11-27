// main.ts — entrypoint for news-image-20261127 (make.fun program/v1).
// Reads the pre-rendered front page (entry.png, built fresh in this session
// by compose-frontpage.mjs), validates it against the competition rules
// BEFORE writing anything, then copies it byte-for-byte to the output
// directory. Node 22, standard library only. Deterministic: the same input
// bytes always produce the same output bytes.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, chmodSync, statSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const SRC = new URL('./entry.png', import.meta.url);
const DEST = join(OUT_DIR, 'entry.png');
const MAX_BYTES = 1048576;

function fail(message: string): never {
  throw new Error(`entry validation failed: ${message}`);
}

// CRC-32 (PNG polynomial) for chunk integrity checks.
function crc32(buf: Buffer): number {
  let table: Int32Array | null = (crc32 as any).table ?? null;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c;
    }
    (crc32 as any).table = table;
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- Validate BEFORE writing (the gate's checks, in order) ---
const data: Buffer = readFileSync(SRC);

// 1. PNG magic bytes.
if (data.length < 8 || data[0] !== 0x89 || data[1] !== 0x50 || data[2] !== 0x4e || data[3] !== 0x47) {
  fail('not a PNG file');
}

// 2. Size cap: at most 1 MiB.
if (data.length > MAX_BYTES) {
  fail(`file is ${data.length} bytes, over the 1048576-byte cap`);
}

// 3. Dimensions: exactly 1024x1024, read from the IHDR chunk, whose CRC
//    must also match (a corrupt header is rejected, not copied).
if (data.length < 33 || data.toString('ascii', 12, 16) !== 'IHDR') {
  fail('missing IHDR chunk');
}
const ihdrCrc = data.readUInt32BE(29);
const ihdrComputed = crc32(data.subarray(12, 29));
if (ihdrCrc !== ihdrComputed) {
  fail('IHDR chunk CRC mismatch');
}
const width = data.readUInt32BE(16);
const height = data.readUInt32BE(20);
if (width !== 1024 || height !== 1024) {
  fail(`dimensions are ${width}x${height}, expected 1024x1024`);
}

// 4. Well-formed IEND chunk as the final chunk (whole image, nothing trailing).
const iendPos = data.length - 12;
if (data.readUInt32BE(iendPos) !== 0 || data.toString('ascii', iendPos + 4, iendPos + 8) !== 'IEND') {
  fail('missing or misplaced IEND chunk');
}

// --- Write ---
mkdirSync(OUT_DIR, { recursive: true });
copyFileSync(SRC, DEST);
chmodSync(DEST, 0o644);

// --- Read back and confirm byte-identical output ---
const written: Buffer = readFileSync(DEST);
if (!written.equals(data)) {
  fail('output differs from entry.png after copy');
}
const size = statSync(DEST).size;
console.log(`wrote ${DEST} (${size} bytes, ${width}x${height} PNG, byte-identical to entry.png)`);
