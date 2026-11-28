const fs = require('fs');
const path = require('path');

/**
 * Generates a crisp 32x32 32-bit RGBA Windows .ico file in assets/tray.ico
 * depicting a broadcast "ON AIR" square badge (warm charcoal + vermilion dot).
 */
function ensureTrayIcon(icoPath) {
  if (fs.existsSync(icoPath)) return icoPath;

  const size = 32;
  const dir = path.dirname(icoPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  // Pixel data (BGRA bottom-up for ICO BMP)
  const pixels = Buffer.alloc(size * size * 4, 0);
  const cx = 15.5;
  const cy = 15.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Flip y for bottom-up DIB
      const row = size - 1 - y;
      const idx = (row * size + x) * 4;

      // Rounded square mask (radius 6)
      const dx = Math.max(0, Math.abs(x - cx) - 10.5);
      const dy = Math.max(0, Math.abs(y - cy) - 10.5);
      const distCorner = Math.hypot(dx, dy);

      if (distCorner > 5.0) {
        // Transparent outside
        pixels[idx + 3] = 0;
        continue;
      }

      // Outer border / paper frame
      const distCenter = Math.hypot(x - cx, y - cy);
      let r = 23, g = 25, b = 28, a = 255; // #17191C warm charcoal

      // Inner vermilion broadcast circle (#D94126 -> R:217, G:65, B:38)
      if (distCenter <= 6.2) {
        r = 217; g = 65; b = 38;
      } else if (distCenter <= 8.2) {
        // Warm cream ring (#F6F3EC -> R:246, G:243, B:236)
        r = 246; g = 243; b = 236;
      }

      // Anti-alias outer corner
      if (distCorner > 4.0) {
        a = Math.round(255 * Math.max(0, 1 - (distCorner - 4.0)));
      }

      pixels[idx + 0] = b;
      pixels[idx + 1] = g;
      pixels[idx + 2] = r;
      pixels[idx + 3] = a;
    }
  }

  // AND mask (1 bit per pixel, padded to 4-byte boundary per row)
  const andMaskSize = size * 4;
  const andMask = Buffer.alloc(andMaskSize, 0);

  // BITMAPINFOHEADER (40 bytes)
  const bih = Buffer.alloc(40);
  bih.writeUInt32LE(40, 0); // biSize
  bih.writeInt32LE(size, 4); // biWidth
  bih.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  bih.writeUInt16LE(1, 12); // biPlanes
  bih.writeUInt16LE(32, 14); // biBitCount
  bih.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  bih.writeUInt32LE(pixels.length + andMask.length, 20);

  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes)
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(1, 4); // count = 1

  const imageSize = bih.length + pixels.length + andMask.length;
  header.writeUInt8(size, 6); // width
  header.writeUInt8(size, 7); // height
  header.writeUInt8(0, 8); // colorCount
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // planes
  header.writeUInt16LE(32, 12); // bitCount
  header.writeUInt32LE(imageSize, 14); // bytesInRes
  header.writeUInt32LE(22, 18); // imageOffset

  const ico = Buffer.concat([header, bih, pixels, andMask]);
  fs.writeFileSync(icoPath, ico);
  return icoPath;
}

module.exports = { ensureTrayIcon };
