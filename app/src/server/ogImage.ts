import { deflateSync } from "node:zlib";
import {
  type OgRgbImage,
  renderHomeOgRgb,
  renderMatchOgRgb,
  renderRikishiOgRgb,
} from "@/lib/ogRaster";
import type { MatchDetailDto, RikishiPublicDto } from "@/lib/types";

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint32Be(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  if (type.length !== 4) {
    throw new Error(`Invalid PNG chunk type: "${type}"`);
  }
  const chunk = new Uint8Array(12 + data.length);
  writeUint32Be(chunk, 0, data.length);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const checksum = crc32(chunk.subarray(4, 8 + data.length));
  writeUint32Be(chunk, 8 + data.length, checksum);
  return chunk;
}

/**
 * Encodes an 8-bit Truecolor RGB image into a spec-compliant RFC 2083 PNG byte buffer
 * using Node/Workers `node:zlib` deflate compression (zero third-party dependencies).
 */
export function encodeRgbToPng(image: OgRgbImage): Uint8Array {
  const { width, height, rgb } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const expectedLength = width * height * 3;
  if (rgb.length !== expectedLength) {
    throw new Error(`RGB buffer size mismatch: got ${rgb.length}, expected ${expectedLength}`);
  }

  const ihdr = new Uint8Array(13);
  writeUint32Be(ihdr, 0, width);
  writeUint32Be(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB
  ihdr[10] = 0; // compression method: deflate
  ihdr[11] = 0; // filter method: adaptive
  ihdr[12] = 0; // interlace: none

  const rowStride = width * 3;
  const rawScanlines = new Uint8Array((rowStride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const dstOffset = y * (rowStride + 1);
    rawScanlines[dstOffset] = 0; // Filter type 0 (None)
    const srcOffset = y * rowStride;
    rawScanlines.set(rgb.subarray(srcOffset, srcOffset + rowStride), dstOffset + 1);
  }

  const compressed = deflateSync(rawScanlines, { level: 3 });
  const ihdrChunk = makeChunk("IHDR", ihdr);
  const idatChunk = makeChunk(
    "IDAT",
    new Uint8Array(compressed.buffer, compressed.byteOffset, compressed.byteLength),
  );
  const iendChunk = makeChunk("IEND", new Uint8Array(0));

  const output = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let cursor = 0;
  output.set(PNG_SIGNATURE, cursor);
  cursor += PNG_SIGNATURE.length;
  output.set(ihdrChunk, cursor);
  cursor += ihdrChunk.length;
  output.set(idatChunk, cursor);
  cursor += idatChunk.length;
  output.set(iendChunk, cursor);
  return output;
}

export function renderHomeOgPng(): Uint8Array {
  return encodeRgbToPng(renderHomeOgRgb());
}

export function renderRikishiOgPng(rikishi: RikishiPublicDto): Uint8Array {
  return encodeRgbToPng(renderRikishiOgRgb(rikishi));
}

export function renderMatchOgPng(match: MatchDetailDto): Uint8Array {
  return encodeRgbToPng(renderMatchOgRgb(match));
}
