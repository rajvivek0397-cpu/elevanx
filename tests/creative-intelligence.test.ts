import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  angleReport,
  checkImage,
  duplicatePositions,
  guessSkuFromFileName,
  productProfile,
  summariseSku,
  verdictOf,
  type ImageFacts,
  type ImageVision,
} from "@/lib/domain/creative-intelligence";
import { inspectImage, ImageReadError } from "@/lib/images/inspect";
import { imageVisionSchema } from "@/lib/ai/creative-intelligence";

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, "fixtures", "creative", name)));

const cleanVision: ImageVision = {
  shot_type: "front",
  description: "A steel lunch box on white.",
  product_visible: true,
  background: "pure_white",
  text_overlay: false,
  text_seen: "",
  logo_or_watermark: false,
  badges_or_stickers: false,
  border_or_frame: false,
  inset_or_collage: false,
  illustration_or_mockup: false,
  props: false,
  product_cut_off: false,
  quality_issues: [],
  notes: "",
};

async function factsOf(name: string, position: number, vision: ImageVision | null = null): Promise<ImageFacts> {
  const i = await inspectImage(fixture(name));
  return { position, format: i.format, width: i.width, height: i.height, file_bytes: i.fileBytes, measured: i.measured, vision };
}

const codes = (img: ImageFacts, m: "amazon" | "flipkart") => checkImage(img, m).map((i) => `${i.severity}:${i.code}`);

describe("inspectImage (Steelnest sample images)", () => {
  it("measures a good main image: pure white edge and a high fill", async () => {
    const i = await inspectImage(fixture("SAMPLE-ST-001-1.jpg"));
    expect(i.format).toBe("jpeg");
    expect([i.width, i.height]).toEqual([2000, 2000]);
    expect(i.measured.edgePureWhite).toBeGreaterThan(0.95);
    expect(i.measured.fill).toBeGreaterThan(0.85);
    expect(i.sha256).toHaveLength(64);
    expect(i.thumbnail.startsWith("data:image/webp;base64,")).toBe(true);
    expect(i.reviewCopy.length).toBeGreaterThan(1000);
  });

  it("sees a coloured background and leaves fill unknown", async () => {
    const i = await inspectImage(fixture("SAMPLE-ST-002-1.jpg"));
    expect(i.measured.edgeNearWhite).toBeLessThan(0.1);
    expect(i.measured.fill).toBeNull();
  });

  it("sees a transparent background", async () => {
    const i = await inspectImage(fixture("SAMPLE-ST-002-2.png"));
    expect(i.measured.hasAlpha).toBe(true);
    expect(i.measured.transparentEdge).toBeGreaterThan(0.9);
  });

  it("rejects files that aren't images", async () => {
    await expect(inspectImage(new TextEncoder().encode("sku,name\nA,B"))).rejects.toBeInstanceOf(ImageReadError);
  });
});

describe("checkImage", () => {
  it("passes a good main image on both marketplaces", async () => {
    const img = await factsOf("SAMPLE-ST-001-1.jpg", 1, cleanVision);
    expect(codes(img, "amazon")).toEqual([]);
    expect(codes(img, "flipkart")).toEqual([]);
  });

  it("fails a main image with a coloured background, small product and an offer sticker", async () => {
    const img = await factsOf("SAMPLE-ST-002-1.jpg", 1, { ...cleanVision, background: "coloured", text_overlay: true, text_seen: "50% OFF", badges_or_stickers: true });
    const amazon = codes(img, "amazon");
    expect(amazon).toContain("fail:background");
    expect(amazon).toContain("fail:text");
    expect(amazon).toContain("fail:badges");
    expect(amazon).not.toContain("fail:background_ai");
    expect(codes(img, "flipkart")).toContain("fail:background");
  });

  it("fails a transparent main image on Amazon and warns on Flipkart (PNG too)", async () => {
    const img = await factsOf("SAMPLE-ST-002-2.png", 1);
    expect(codes(img, "amazon")).toContain("fail:transparent");
    expect(codes(img, "flipkart")).toEqual(expect.arrayContaining(["warn:transparent", "warn:format"]));
  });

  it("warns about zoom on Amazon and size on Flipkart for an 800 px image", async () => {
    const img = await factsOf("SAMPLE-ST-001-2.jpg", 2, { ...cleanVision, shot_type: "side" });
    expect(codes(img, "amazon")).toEqual(["warn:no_zoom"]);
    expect(codes(img, "flipkart")).toEqual(["warn:too_small"]);
  });

  it("allows an infographic on Amazon but not on Flipkart", async () => {
    const img = await factsOf("SAMPLE-ST-001-3.jpg", 3, { ...cleanVision, shot_type: "infographic", text_overlay: true, text_seen: "Leak-proof lids" });
    expect(verdictOf(checkImage(img, "amazon"))).toBe("pass");
    expect(codes(img, "flipkart")).toContain("fail:text");
  });

  it("checks file rules without opening a file", () => {
    const base: ImageFacts = {
      position: 2,
      format: "webp",
      width: 12000,
      height: 400,
      file_bytes: 11 * 1024 * 1024,
      measured: { frames: 3, hasAlpha: false, transparentEdge: 0, colourSpace: "srgb", edgePureWhite: 1, edgeNearWhite: 1, edgeLightGrey: 0, edgeColour: "255,255,255", fill: 0.9, brightness: 240 },
      vision: null,
    };
    expect(codes(base, "amazon")).toEqual(["fail:format", "fail:animated", "fail:too_large", "fail:file_size", "warn:aspect"]);
  });

  it("flags a main image that is nearly white, and a low fill", () => {
    const img: ImageFacts = {
      position: 1,
      format: "jpeg",
      width: 2000,
      height: 2000,
      file_bytes: 400_000,
      measured: { frames: 1, hasAlpha: false, transparentEdge: 0, colourSpace: "srgb", edgePureWhite: 0.4, edgeNearWhite: 0.97, edgeLightGrey: 0, edgeColour: "248,248,248", fill: 0.7, brightness: 230 },
      vision: null,
    };
    expect(codes(img, "amazon")).toEqual(["warn:not_pure_white", "warn:fill"]);
    expect(codes(img, "flipkart")).toEqual([]);
  });
});

describe("angles and summaries", () => {
  it("picks the product type", () => {
    expect(productProfile("Kitchen Storage", "Steel lunch box")).toBe("general");
    expect(productProfile("Men's Running Shoes")).toBe("footwear");
    expect(productProfile(null, "Cotton Kurta for Women")).toBe("apparel");
    expect(productProfile("Face Serum")).toBe("beauty");
    expect(productProfile(undefined, "Lunch box", "Home & Kitchen")).toBe("general");
  });

  it("lists the missing angles", () => {
    const r = angleReport("general", [
      { position: 1, shot_type: "front" },
      { position: 2, shot_type: "side" },
      { position: 3, shot_type: "infographic" },
      { position: 4, shot_type: null },
    ]);
    expect(r.classified).toBe(3);
    expect(r.unclassified).toBe(1);
    expect(r.missing.filter((n) => n.importance === "required").map((n) => n.key)).toEqual(["detail", "in_use", "size"]);
    expect(r.count).toEqual({ amazon: "low", flipkart: "low" });
    expect(angleReport("general", []).count).toEqual({ amazon: "too_few", flipkart: "too_few" });
  });

  it("summarises a SKU and finds duplicates", async () => {
    const main = await factsOf("SAMPLE-ST-001-1.jpg", 1, cleanVision);
    const small = await factsOf("SAMPLE-ST-001-2.jpg", 2);
    const s = summariseSku([main, small]);
    expect(s.images).toBe(2);
    expect(s.reviewed).toBe(1);
    expect(s.verdict.amazon).toEqual({ pass: 1, warn: 1, fail: 0, main: "pass" });
    expect(duplicatePositions([{ position: 1, sha256: "a" }, { position: 3, sha256: "a" }, { position: 2, sha256: "b" }])).toEqual([3]);
  });

  it("guesses the SKU from a file name, preferring the longest match", () => {
    const skus = ["SAMPLE-ST-001", "SAMPLE-ST-0011", "SAMPLE-ST-002"];
    expect(guessSkuFromFileName("sample-st-002-1.jpg", skus)).toBe("SAMPLE-ST-002");
    expect(guessSkuFromFileName("SAMPLE-ST-0011_main.png", skus)).toBe("SAMPLE-ST-0011");
    expect(guessSkuFromFileName("IMG_2034.jpg", skus)).toBeNull();
  });

  it("accepts a stored vision review", () => {
    expect(imageVisionSchema.safeParse(cleanVision).success).toBe(true);
    expect(imageVisionSchema.safeParse({ ...cleanVision, shot_type: "selfie" }).success).toBe(false);
  });
});
