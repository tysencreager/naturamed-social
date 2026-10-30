// Square crop for headshots and similar: node scripts/crop.mjs <src> <dest> <left> <top> <size> [outSize]
// Crops a size × size square from the source (in source pixels), resizes it to outSize
// (default 400) and writes it. The format follows the dest extension (.webp, .jpg, .png).
import sharp from "sharp";

const [src, dest, left, top, size, outSize = "400"] = process.argv.slice(2);
if (!src || !dest || left === undefined || top === undefined || !size) {
  console.error("Usage: node scripts/crop.mjs <src> <dest> <left> <top> <size> [outSize]");
  process.exit(1);
}

const box = { left: +left, top: +top, width: +size, height: +size };
const out = +outSize;
if (box.width < out) {
  console.warn(`Warning: ${box.width}px source square is smaller than the ${out}px output, so it will be soft.`);
}

let image = sharp(src).extract(box).resize(out, out, { kernel: "lanczos3" });
if (dest.endsWith(".webp")) image = image.webp({ quality: 92 });
const info = await image.toFile(dest);

console.log(`${dest}: ${info.width} × ${info.height} (from ${box.width}px square at ${box.left}, ${box.top})`);
