import type { Worker } from "tesseract.js";

const TARGET_OCR_WIDTH = 1400;
const MAX_UPSCALE_FACTOR = 4;

let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import("tesseract.js");
      const worker = await createWorker("eng");
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: "1",
        user_defined_dpi: "150",
      });
      return worker;
    })().catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

/**
 * Upscales small cropped screenshots, automatically inverts dark-mode UIs to dark-on-light,
 * and stretches grayscale contrast while preserving anti-aliased strokes for accurate `0`/`9`/`5` OCR.
 */
async function prepareImageForOcr(image: Blob): Promise<Blob | HTMLCanvasElement> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return image;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(image);
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      return image;
    }

    const scale =
      bitmap.width < TARGET_OCR_WIDTH
        ? Math.min(MAX_UPSCALE_FACTOR, Math.max(2, Math.ceil(TARGET_OCR_WIDTH / bitmap.width)))
        : 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      return image;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    const pixelCount = data.length / 4;
    if (pixelCount === 0) {
      return canvas;
    }

    // Compute luminance statistics across all pixels.
    let sumLum = 0;
    let minLum = 255;
    let maxLum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sumLum += lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }

    const meanLum = sumLum / pixelCount;
    const isDarkTheme = meanLum < 128;
    const range = Math.max(32, maxLum - minLum);

    // Convert to clean dark-text-on-light-background grayscale with gentle contrast stretch.
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const stretched = Math.min(255, Math.max(0, ((lum - minLum) / range) * 255));
      const normalized = isDarkTheme ? 255 - stretched : stretched;
      // Gently push background noise toward pure white while keeping text edges smooth.
      const clean = normalized > 215 ? 255 : normalized;
      data[i] = clean;
      data[i + 1] = clean;
      data[i + 2] = clean;
      data[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    return canvas;
  } catch {
    return image;
  } finally {
    bitmap?.close();
  }
}

/**
 * Extracts raw text from a screenshot Blob locally in the browser using Tesseract.js.
 */
export async function recognizeTextFromImage(image: Blob): Promise<string> {
  if (typeof window === "undefined") {
    throw new Error("Screenshot OCR is only available in the browser.");
  }

  const prepared = await prepareImageForOcr(image);
  const worker = await getOcrWorker();
  const result = await worker.recognize(prepared);
  return result.data?.text ?? "";
}
