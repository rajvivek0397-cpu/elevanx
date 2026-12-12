// Makes the Steelnest (Sample) test images for the Creative Intelligence
// agent in tests/fixtures/creative/. They are simple drawings, not photos,
// each made to trip (or pass) particular image rules:
//   SAMPLE-ST-001-1.jpg  main image done right: pure white, product fills ~90%
//   SAMPLE-ST-001-2.jpg  side view on white, but only 800 px (no zoom on Amazon)
//   SAMPLE-ST-001-3.jpg  infographic with text (fine on Amazon, not on Flipkart)
//   SAMPLE-ST-002-1.jpg  main image on a beige background, product small, "50% OFF" sticker
//   SAMPLE-ST-002-2.png  bottle on a see-through (transparent) background
// Run: node scripts/make-creative-samples.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = join(import.meta.dirname, "..", "tests", "fixtures", "creative");
mkdirSync(out, { recursive: true });

const lunchBox = (x, y, w, h) => `
  <g>
    <rect x="${x}" y="${y + h * 0.18}" width="${w}" height="${h * 0.82}" rx="${w * 0.06}" fill="#b9c0c7" stroke="#7d868f" stroke-width="${w * 0.01}"/>
    <rect x="${x + w * 0.04}" y="${y + h * 0.3}" width="${w * 0.92}" height="${h * 0.12}" fill="#d9dee3"/>
    <rect x="${x + w * 0.04}" y="${y + h * 0.55}" width="${w * 0.92}" height="${h * 0.12}" fill="#d9dee3"/>
    <rect x="${x - w * 0.02}" y="${y + h * 0.1}" width="${w * 1.04}" height="${h * 0.12}" rx="${w * 0.03}" fill="#8e979f"/>
    <rect x="${x + w * 0.35}" y="${y}" width="${w * 0.3}" height="${h * 0.1}" rx="${w * 0.03}" fill="#6c757d"/>
  </g>`;

const bottle = (x, y, w, h) => `
  <g>
    <rect x="${x + w * 0.3}" y="${y}" width="${w * 0.4}" height="${h * 0.12}" rx="${w * 0.05}" fill="#1f3b73"/>
    <rect x="${x}" y="${y + h * 0.1}" width="${w}" height="${h * 0.9}" rx="${w * 0.3}" fill="#2f5fb3"/>
    <rect x="${x + w * 0.12}" y="${y + h * 0.3}" width="${w * 0.15}" height="${h * 0.5}" rx="${w * 0.07}" fill="#6f95d8"/>
  </g>`;

const svg = (w, h, bg, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ""}${body}</svg>`);

const jobs = [
  ["SAMPLE-ST-001-1.jpg", svg(2000, 2000, "#ffffff", lunchBox(100, 140, 1800, 1720)), "jpeg"],
  ["SAMPLE-ST-001-2.jpg", svg(800, 800, "#ffffff", lunchBox(250, 60, 300, 680)), "jpeg"],
  [
    "SAMPLE-ST-001-3.jpg",
    svg(
      2000,
      2000,
      "#ffffff",
      lunchBox(120, 500, 900, 900) +
        `<g font-family="Arial, sans-serif" font-size="78" fill="#1b2a41" font-weight="700">
          <text x="1100" y="620">Leak-proof lids</text>
          <text x="1100" y="900">304 stainless steel</text>
          <text x="1100" y="1180">3 containers</text>
          <text x="1100" y="1460">Dishwasher safe</text>
        </g>`,
    ),
    "jpeg",
  ],
  [
    "SAMPLE-ST-002-1.jpg",
    svg(
      2000,
      2000,
      "#e9dcc3",
      bottle(800, 600, 400, 900) +
        `<circle cx="1550" cy="450" r="220" fill="#e63946"/><text x="1550" y="480" text-anchor="middle" font-family="Arial, sans-serif" font-size="110" font-weight="700" fill="#ffffff">50% OFF</text>`,
    ),
    "jpeg",
  ],
  ["SAMPLE-ST-002-2.png", svg(1600, 1600, null, bottle(560, 80, 480, 1440)), "png"],
];

for (const [name, image, format] of jobs) {
  const img = sharp(image);
  await (format === "png" ? img.png() : img.jpeg({ quality: 88 })).toFile(join(out, name));
  console.log("made", name);
}
