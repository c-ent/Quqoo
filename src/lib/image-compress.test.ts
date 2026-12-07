import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_IMAGE_DIMENSION,
  ImageCompressionError,
  MAX_COMPRESSED_IMAGE_BYTES,
  canPassThroughImage,
  compressImageForParse,
  computeResizedDimensions,
  formatByteSize,
  normalizeUploadImageMimeType,
  type ImageCompressionAdapter,
} from "./image-compress";

function makeFakeBlob(byteLength: number, type: string): Blob {
  return new Blob([new Uint8Array(byteLength)], { type });
}

describe("image-compress helpers", () => {
  it("normalizes supported image MIME types and rejects unsupported ones", () => {
    expect(normalizeUploadImageMimeType("image/png")).toBe("image/png");
    expect(normalizeUploadImageMimeType("IMAGE/JPG; charset=utf-8")).toBe("image/jpeg");
    expect(normalizeUploadImageMimeType("image/webp")).toBe("image/webp");
    expect(normalizeUploadImageMimeType("image/gif")).toBe("image/gif");
    expect(normalizeUploadImageMimeType("image/bmp")).toBeNull();
    expect(normalizeUploadImageMimeType("text/plain")).toBeNull();
  });

  it("computes proportional resize dimensions only when exceeding maxDimension", () => {
    expect(computeResizedDimensions(1280, 720, 1920)).toEqual({
      width: 1280,
      height: 720,
      resized: false,
    });

    expect(computeResizedDimensions(3840, 2160, 1920)).toEqual({
      width: 1920,
      height: 1080,
      resized: true,
    });

    expect(computeResizedDimensions(1800, 3600, 1920)).toEqual({
      width: 960,
      height: 1920,
      resized: true,
    });

    expect(() => computeResizedDimensions(0, 100, 1920)).toThrow(ImageCompressionError);
  });

  it("evaluates pass-through eligibility against mime, size, and maxDimension", () => {
    expect(
      canPassThroughImage({
        mimeType: "image/png",
        byteLength: 450_000,
        width: 1440,
        height: 900,
        maxBytes: MAX_COMPRESSED_IMAGE_BYTES,
        maxDimension: DEFAULT_MAX_IMAGE_DIMENSION,
      }),
    ).toBe(true);

    expect(
      canPassThroughImage({
        mimeType: "image/png",
        byteLength: 2_500_000,
        width: 1440,
        height: 900,
        maxBytes: MAX_COMPRESSED_IMAGE_BYTES,
        maxDimension: DEFAULT_MAX_IMAGE_DIMENSION,
      }),
    ).toBe(false);

    expect(
      canPassThroughImage({
        mimeType: "image/png",
        byteLength: 450_000,
        width: 2560,
        height: 1440,
        maxBytes: MAX_COMPRESSED_IMAGE_BYTES,
        maxDimension: DEFAULT_MAX_IMAGE_DIMENSION,
      }),
    ).toBe(false);

    expect(
      canPassThroughImage({
        mimeType: "image/bmp",
        byteLength: 100_000,
        width: 800,
        height: 600,
        maxBytes: MAX_COMPRESSED_IMAGE_BYTES,
        maxDimension: DEFAULT_MAX_IMAGE_DIMENSION,
      }),
    ).toBe(false);
  });

  it("formats byte sizes readably", () => {
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(245_760)).toBe("240 KB");
    expect(formatByteSize(1_400_000)).toBe("1.34 MB");
  });
});

describe("compressImageForParse", () => {
  it("passes through small supported images without lossy re-encoding", async () => {
    const release = vi.fn();
    const encode = vi.fn();
    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 1200,
        height: 800,
        source: {} as CanvasImageSource,
        release,
      })),
      encode,
    };

    const original = makeFakeBlob(320_000, "image/png");
    const result = await compressImageForParse(original, { adapter });

    expect(result.wasCompressed).toBe(false);
    expect(result.blob).toBe(original);
    expect(result.mimeType).toBe("image/png");
    expect(result.compressedBytes).toBe(320_000);
    expect(result.width).toBe(1200);
    expect(result.height).toBe(800);
    expect(encode).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("resizes and compresses oversized 4K screenshots below 1.4 MB", async () => {
    const release = vi.fn();
    const encode = vi.fn(
      async (
        _frame,
        width: number,
        height: number,
        mimeType: "image/webp" | "image/jpeg" | "image/png",
      ) => {
        expect(width).toBe(1920);
        expect(height).toBe(1080);
        expect(mimeType).toBe("image/webp");
        return makeFakeBlob(340_000, "image/webp");
      },
    );

    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 3840,
        height: 2160,
        source: {} as CanvasImageSource,
        release,
      })),
      encode,
    };

    const largeScreenshot = makeFakeBlob(3_200_000, "image/png");
    const result = await compressImageForParse(largeScreenshot, { adapter });

    expect(result.wasCompressed).toBe(true);
    expect(result.mimeType).toBe("image/webp");
    expect(result.originalBytes).toBe(3_200_000);
    expect(result.compressedBytes).toBe(340_000);
    expect(result.compressedBytes).toBeLessThan(1_500_000);
    expect(result.width).toBe(1920);
    expect(result.height).toBe(1080);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("steps down quality and dimensions until payload fits under maxBytes", async () => {
    const attempts: Array<{ width: number; height: number; mimeType: string; quality?: number }> = [];
    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 2400,
        height: 1600,
        source: {} as CanvasImageSource,
      })),
      encode: vi.fn(async (_frame, width, height, mimeType, quality) => {
        attempts.push({ width, height, mimeType, quality });
        if (width <= 1536 && mimeType === "image/webp" && (quality ?? 1) <= 0.68) {
          return makeFakeBlob(890_000, "image/webp");
        }
        return makeFakeBlob(1_750_000, mimeType);
      }),
    };

    const result = await compressImageForParse(makeFakeBlob(4_800_000, "image/png"), {
      maxBytes: 1_000_000,
      maxDimension: 1920,
      adapter,
    });

    expect(result.wasCompressed).toBe(true);
    expect(result.compressedBytes).toBe(890_000);
    expect(result.width).toBe(1536);
    expect(result.height).toBe(1024);
    expect(attempts.length).toBeGreaterThan(5);
  });

  it("falls back to JPEG when canvas WebP encoding returns PNG", async () => {
    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 2560,
        height: 1440,
        source: {} as CanvasImageSource,
      })),
      encode: vi.fn(async (_frame, _width, _height, mimeType) => {
        if (mimeType === "image/webp") {
          return makeFakeBlob(2_200_000, "image/png");
        }
        return makeFakeBlob(410_000, "image/jpeg");
      }),
    };

    const result = await compressImageForParse(makeFakeBlob(2_900_000, "image/png"), {
      adapter,
    });

    expect(result.wasCompressed).toBe(true);
    expect(result.mimeType).toBe("image/jpeg");
    expect(result.compressedBytes).toBe(410_000);
  });

  it("converts unsupported clipboard image MIME types like BMP to WebP", async () => {
    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 800,
        height: 600,
        source: {} as CanvasImageSource,
      })),
      encode: vi.fn(async (_frame, _width, _height, mimeType) => {
        return makeFakeBlob(95_000, mimeType);
      }),
    };

    const result = await compressImageForParse(makeFakeBlob(1_440_000, "image/bmp"), {
      adapter,
    });

    expect(result.wasCompressed).toBe(true);
    expect(result.mimeType).toBe("image/webp");
    expect(result.compressedBytes).toBe(95_000);
  });

  it("throws ImageCompressionError for empty images and uncompressible oversized images", async () => {
    await expect(compressImageForParse(makeFakeBlob(0, "image/png"))).rejects.toMatchObject({
      name: "ImageCompressionError",
      code: "EMPTY_IMAGE",
    });

    const release = vi.fn();
    const adapter: ImageCompressionAdapter = {
      decode: vi.fn(async () => ({
        width: 4000,
        height: 3000,
        source: {} as CanvasImageSource,
        release,
      })),
      encode: vi.fn(async () => makeFakeBlob(2_000_000, "image/jpeg")),
    };

    await expect(
      compressImageForParse(makeFakeBlob(5_000_000, "image/png"), {
        maxBytes: 500_000,
        adapter,
      }),
    ).rejects.toMatchObject({
      name: "ImageCompressionError",
      code: "TOO_LARGE",
    });
    expect(release).toHaveBeenCalledTimes(1);
  });
});
