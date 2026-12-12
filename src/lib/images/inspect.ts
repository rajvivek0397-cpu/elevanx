import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { ImageMeasurements } from "@/lib/domain/creative-intelligence";

// Reads a product image and measures what the marketplace rules care about,
// in plain code: format, pixel size, transparency, how white the background
// is (from the pixels along the edge) and how much of the frame the product
// fills. Also makes a small preview for the page and a reduced JPEG copy for
// Claude to look at. The original file is not kept.

export class ImageReadError extends Error {}

/** Longest side of the copy Claude reviews. Claude scales larger images down anyway. */
const REVIEW_SIDE = 1280;
const THUMB_SIDE = 320;
/** Size of the grid the pixels are measured on. */
const MEASURE_SIDE = 400;

export type InspectedImage = {
  format: string;
  width: number;
  height: number;
  fileBytes: number;
  sha256: string;
  measured: ImageMeasurements;
  /** data: URL, a few KB. */
  thumbnail: string;
  /** base64 JPEG for Claude. */
  reviewCopy: string;
};

const FORMAT_NAMES: Record<string, string> = { jpeg: "jpeg", png: "png", webp: "webp", tiff: "tiff", gif: "gif", heif: "heif", avif: "avif", svg: "svg" };

export async function inspectImage(bytes: Uint8Array): Promise<InspectedImage> {
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(input, { limitInputPixels: 300_000_000 }).metadata();
  } catch {
    throw new ImageReadError("This file isn't an image ElevanX can read. Use JPEG or PNG.");
  }
  const format = FORMAT_NAMES[meta.format ?? ""] ?? meta.format ?? "unknown";
  if (format === "svg") throw new ImageReadError("SVG drawings can't be used as product images. Use a JPEG or PNG photo.");
  const width = meta.autoOrient?.width ?? meta.width;
  const height = meta.autoOrient?.height ?? meta.height;
  if (!width || !height) throw new ImageReadError("Couldn't read the image size.");

  const base = () => sharp(input, { limitInputPixels: 300_000_000 }).autoOrient();

  // Pixels with their alpha channel, on a small grid.
  const { data: rgba, info } = await base()
    .resize(MEASURE_SIDE, MEASURE_SIDE, { fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const measured = measurePixels(rgba, info.width, info.height, {
    frames: meta.pages ?? 1,
    hasAlpha: Boolean(meta.hasAlpha),
    colourSpace: meta.space ?? "unknown",
  });

  const thumb = await base().resize(THUMB_SIDE, THUMB_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).webp({ quality: 72 }).toBuffer();
  const review = await base().resize(REVIEW_SIDE, REVIEW_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();

  return {
    format,
    width,
    height,
    fileBytes: bytes.byteLength,
    sha256: createHash("sha256").update(input).digest("hex"),
    measured,
    thumbnail: `data:image/webp;base64,${thumb.toString("base64")}`,
    reviewCopy: review.toString("base64"),
  };
}

const isNeutral = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 12;

/** The measuring itself, on raw RGBA pixels. Exported for tests. */
export function measurePixels(rgba: Uint8Array, w: number, h: number, file: { frames: number; hasAlpha: boolean; colourSpace: string }): ImageMeasurements {
  const px = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const a = rgba[i + 3] / 255;
    // Composite on white, as a marketplace would show a see-through pixel.
    return { r: Math.round(rgba[i] * a + 255 * (1 - a)), g: Math.round(rgba[i + 1] * a + 255 * (1 - a)), b: Math.round(rgba[i + 2] * a + 255 * (1 - a)), a: rgba[i + 3] };
  };

  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  let edge = 0;
  let pure = 0;
  let near = 0;
  let grey = 0;
  let clear = 0;
  const colours = new Map<string, number>();
  let brightness = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = px(x, y);
      brightness += (p.r * 299 + p.g * 587 + p.b * 114) / 1000;
      if (x >= ring && x < w - ring && y >= ring && y < h - ring) continue;
      edge += 1;
      if (p.a < 250) clear += 1;
      const lo = Math.min(p.r, p.g, p.b);
      if (lo >= 252) pure += 1;
      if (lo >= 235 && isNeutral(p.r, p.g, p.b)) near += 1;
      else if (lo >= 190 && isNeutral(p.r, p.g, p.b)) grey += 1;
      const key = `${p.r & 0xf0},${p.g & 0xf0},${p.b & 0xf0}`;
      colours.set(key, (colours.get(key) ?? 0) + 1);
    }
  }
  const share = (n: number) => (edge ? n / edge : 0);
  const topColour = [...colours.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "0,0,0";
  const edgeColour = topColour
    .split(",")
    .map((c) => Math.min(255, Number(c) + 8))
    .join(",");

  // Fill: where the product is, when the background is plain white or light grey.
  let fill: number | null = null;
  const plain = share(near) + share(grey);
  if (plain >= 0.8) {
    const greyBackground = share(grey) > share(near);
    const isBackground = (r: number, g: number, b: number) => isNeutral(r, g, b) && Math.min(r, g, b) >= (greyBackground ? 185 : 235);
    const rows = new Array<number>(h).fill(0);
    const cols = new Array<number>(w).fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = px(x, y);
        if (!isBackground(p.r, p.g, p.b)) {
          rows[y] += 1;
          cols[x] += 1;
        }
      }
    }
    // Ignore specks: a row or column counts when a few pixels in it are product.
    const rowMin = Math.max(2, Math.round(w * 0.005));
    const colMin = Math.max(2, Math.round(h * 0.005));
    const top = rows.findIndex((n) => n >= rowMin);
    const left = cols.findIndex((n) => n >= colMin);
    if (top >= 0 && left >= 0) {
      const bottom = h - 1 - [...rows].reverse().findIndex((n) => n >= rowMin);
      const right = w - 1 - [...cols].reverse().findIndex((n) => n >= colMin);
      fill = Math.max((right - left + 1) / w, (bottom - top + 1) / h);
    } else {
      fill = 0;
    }
  }

  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    frames: file.frames,
    hasAlpha: file.hasAlpha,
    transparentEdge: round(share(clear)),
    colourSpace: file.colourSpace,
    edgePureWhite: round(share(pure)),
    edgeNearWhite: round(share(near)),
    edgeLightGrey: round(share(grey)),
    edgeColour,
    fill: fill === null ? null : round(fill),
    brightness: Math.round(brightness / (w * h)),
  };
}
