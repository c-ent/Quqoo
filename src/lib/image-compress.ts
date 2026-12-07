export const MAX_COMPRESSED_IMAGE_BYTES = 1_400_000;
export const DEFAULT_MAX_IMAGE_DIMENSION = 1920;

export const ALLOWED_UPLOAD_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type UploadImageMimeType = (typeof ALLOWED_UPLOAD_IMAGE_MIME_TYPES)[number];

const LOSSY_CANDIDATE_QUALITIES = [0.88, 0.78, 0.68, 0.56, 0.45] as const;
const DIMENSION_SCALE_STEPS = [1, 0.8, 0.65, 0.5, 0.35] as const;

export interface DecodedImageFrame {
  width: number;
  height: number;
  source: CanvasImageSource;
  release?: () => void;
}

export interface ImageCompressionAdapter {
  decode: (blob: Blob) => Promise<DecodedImageFrame>;
  encode: (
    frame: DecodedImageFrame,
    width: number,
    height: number,
    mimeType: "image/webp" | "image/jpeg" | "image/png",
    quality?: number,
  ) => Promise<Blob>;
}

export interface CompressImageOptions {
  maxBytes?: number;
  maxDimension?: number;
  adapter?: ImageCompressionAdapter;
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: UploadImageMimeType;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  wasCompressed: boolean;
}

export class ImageCompressionError extends Error {
  readonly code: "EMPTY_IMAGE" | "INVALID_OPTIONS" | "DECODE_FAILED" | "ENCODE_FAILED" | "TOO_LARGE";

  constructor(
    code: ImageCompressionError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ImageCompressionError";
    this.code = code;
  }
}

export function normalizeUploadImageMimeType(rawMimeType: string): UploadImageMimeType | null {
  const base = rawMimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const normalized = base === "image/jpg" ? "image/jpeg" : base;
  if ((ALLOWED_UPLOAD_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return normalized as UploadImageMimeType;
  }
  return null;
}

export function computeResizedDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number; resized: boolean } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new ImageCompressionError(
      "DECODE_FAILED",
      "Decoded image dimensions must be positive numbers.",
    );
  }
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    throw new ImageCompressionError(
      "INVALID_OPTIONS",
      "maxDimension must be a positive number.",
    );
  }

  const roundedWidth = Math.max(1, Math.round(width));
  const roundedHeight = Math.max(1, Math.round(height));

  if (roundedWidth <= maxDimension && roundedHeight <= maxDimension) {
    return {
      width: roundedWidth,
      height: roundedHeight,
      resized: false,
    };
  }

  const scale = maxDimension / Math.max(roundedWidth, roundedHeight);
  return {
    width: Math.max(1, Math.round(roundedWidth * scale)),
    height: Math.max(1, Math.round(roundedHeight * scale)),
    resized: true,
  };
}

export function canPassThroughImage(options: {
  mimeType: string;
  byteLength: number;
  width: number;
  height: number;
  maxBytes: number;
  maxDimension: number;
}): boolean {
  const normalizedMime = normalizeUploadImageMimeType(options.mimeType);
  if (!normalizedMime) {
    return false;
  }
  if (options.byteLength <= 0 || options.byteLength > options.maxBytes) {
    return false;
  }
  if (
    !Number.isFinite(options.width) ||
    !Number.isFinite(options.height) ||
    options.width <= 0 ||
    options.height <= 0
  ) {
    return false;
  }
  return options.width <= options.maxDimension && options.height <= options.maxDimension;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function filenameExtensionForMimeType(mimeType: UploadImageMimeType): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
  }
}

async function decodeWithBrowserDom(blob: Blob): Promise<DecodedImageFrame> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        release: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement decoding when createImageBitmap rejects exotic clipboard formats.
    }
  }

  if (typeof Image === "undefined" || typeof URL === "undefined") {
    throw new ImageCompressionError(
      "DECODE_FAILED",
      "Image decoding is unavailable in this environment.",
    );
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new ImageCompressionError("DECODE_FAILED", "Unable to decode pasted image."));
      element.src = objectUrl;
    });

    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      source: img,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    if (error instanceof ImageCompressionError) {
      throw error;
    }
    throw new ImageCompressionError("DECODE_FAILED", "Unable to decode pasted image.");
  }
}

async function encodeWithBrowserCanvas(
  frame: DecodedImageFrame,
  width: number,
  height: number,
  mimeType: "image/webp" | "image/jpeg" | "image/png",
  quality?: number,
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new ImageCompressionError(
      "ENCODE_FAILED",
      "Canvas encoding is unavailable outside the browser.",
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new ImageCompressionError("ENCODE_FAILED", "Unable to initialize 2D canvas context.");
  }

  if (mimeType === "image/jpeg") {
    // Paint an opaque light backing before drawing transparent PNG screenshots into JPEG.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(frame.source, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), mimeType, quality);
  });

  if (!blob || blob.size === 0) {
    throw new ImageCompressionError("ENCODE_FAILED", `Failed to encode image as ${mimeType}.`);
  }

  return blob;
}

const BROWSER_IMAGE_ADAPTER: ImageCompressionAdapter = {
  decode: decodeWithBrowserDom,
  encode: encodeWithBrowserCanvas,
};

/**
 * Resizes and compresses a clipboard image so the payload stays below `maxBytes`
 * (default 1.4 MB, well within Vercel's 4.5 MB serverless body cap) while keeping
 * text crisp for Gemini Vision extraction.
 */
export async function compressImageForParse(
  blob: Blob,
  options: CompressImageOptions = {},
): Promise<CompressedImageResult> {
  const maxBytes = options.maxBytes ?? MAX_COMPRESSED_IMAGE_BYTES;
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;
  const adapter = options.adapter ?? BROWSER_IMAGE_ADAPTER;

  if (!Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw new ImageCompressionError("INVALID_OPTIONS", "maxBytes must be a positive number.");
  }
  if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
    throw new ImageCompressionError("INVALID_OPTIONS", "maxDimension must be a positive number.");
  }
  if (!blob || blob.size === 0) {
    throw new ImageCompressionError("EMPTY_IMAGE", "Clipboard image is empty.");
  }

  const frame = await adapter.decode(blob);
  try {
    const originalWidth = Math.max(1, Math.round(frame.width));
    const originalHeight = Math.max(1, Math.round(frame.height));

    if (
      canPassThroughImage({
        mimeType: blob.type,
        byteLength: blob.size,
        width: originalWidth,
        height: originalHeight,
        maxBytes,
        maxDimension,
      })
    ) {
      const mimeType = normalizeUploadImageMimeType(blob.type)!;
      return {
        blob,
        mimeType,
        originalBytes: blob.size,
        compressedBytes: blob.size,
        width: originalWidth,
        height: originalHeight,
        originalWidth,
        originalHeight,
        wasCompressed: false,
      };
    }

    const baseTarget = computeResizedDimensions(originalWidth, originalHeight, maxDimension);
    const originalNormalizedMime = normalizeUploadImageMimeType(blob.type);

    let bestCandidate: {
      blob: Blob;
      mimeType: UploadImageMimeType;
      width: number;
      height: number;
    } | null = null;

    const recordCandidate = (
      encoded: Blob,
      requestedMime: UploadImageMimeType,
      width: number,
      height: number,
    ): UploadImageMimeType | null => {
      const actualMime = normalizeUploadImageMimeType(encoded.type) ?? requestedMime;
      if (encoded.size <= 0) {
        return null;
      }
      if (!bestCandidate || encoded.size < bestCandidate.blob.size) {
        bestCandidate = {
          blob: encoded,
          mimeType: actualMime,
          width,
          height,
        };
      }
      return actualMime;
    };

    if (originalNormalizedMime === "image/png" && blob.size <= maxBytes) {
      const resizedPng = await adapter.encode(
        frame,
        baseTarget.width,
        baseTarget.height,
        "image/png",
      );
      const actualMime = recordCandidate(
        resizedPng,
        "image/png",
        baseTarget.width,
        baseTarget.height,
      );
      if (actualMime && resizedPng.size <= maxBytes) {
        return {
          blob: resizedPng,
          mimeType: actualMime,
          originalBytes: blob.size,
          compressedBytes: resizedPng.size,
          width: baseTarget.width,
          height: baseTarget.height,
          originalWidth,
          originalHeight,
          wasCompressed: true,
        };
      }
    }

    let webpSupported = true;

    for (const scale of DIMENSION_SCALE_STEPS) {
      const stepMaxDim = Math.max(1, Math.round(maxDimension * scale));
      const target = computeResizedDimensions(originalWidth, originalHeight, stepMaxDim);
      const formats: Array<"image/webp" | "image/jpeg"> = webpSupported
        ? ["image/webp", "image/jpeg"]
        : ["image/jpeg"];

      for (const format of formats) {
        for (const quality of LOSSY_CANDIDATE_QUALITIES) {
          const encoded = await adapter.encode(
            frame,
            target.width,
            target.height,
            format,
            quality,
          );
          const actualMime = recordCandidate(encoded, format, target.width, target.height);

          if (format === "image/webp" && actualMime !== "image/webp") {
            // Browser fell back to PNG because WebP canvas encoding is unsupported.
            webpSupported = false;
            if (encoded.size <= maxBytes) {
              return {
                blob: encoded,
                mimeType: actualMime ?? "image/png",
                originalBytes: blob.size,
                compressedBytes: encoded.size,
                width: target.width,
                height: target.height,
                originalWidth,
                originalHeight,
                wasCompressed: true,
              };
            }
            break;
          }

          if (encoded.size <= maxBytes) {
            return {
              blob: encoded,
              mimeType: actualMime ?? format,
              originalBytes: blob.size,
              compressedBytes: encoded.size,
              width: target.width,
              height: target.height,
              originalWidth,
              originalHeight,
              wasCompressed: true,
            };
          }
        }
      }
    }

    if (
      originalNormalizedMime &&
      blob.size <= maxBytes &&
      (!bestCandidate || blob.size <= (bestCandidate as { blob: Blob }).blob.size)
    ) {
      return {
        blob,
        mimeType: originalNormalizedMime,
        originalBytes: blob.size,
        compressedBytes: blob.size,
        width: originalWidth,
        height: originalHeight,
        originalWidth,
        originalHeight,
        wasCompressed: false,
      };
    }

    throw new ImageCompressionError(
      "TOO_LARGE",
      `Unable to compress image below ${formatByteSize(maxBytes)}.`,
    );
  } finally {
    frame.release?.();
  }
}
