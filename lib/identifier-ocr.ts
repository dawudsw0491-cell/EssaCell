"use client";

type OcrWorker = {
  recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<void>;
  terminate: () => Promise<void>;
};
type TesseractApi = {
  createWorker: (
    language: string,
    oem: number,
    options: { workerPath: string; corePath: string; langPath: string }
  ) => Promise<OcrWorker>;
};
declare global {
  interface Window {
    Tesseract?: TesseractApi;
  }
}

let workerPromise: Promise<OcrWorker> | null = null;
const version = "5.1.1";
const cdn = "https://cdn.jsdelivr.net/npm/tesseract.js@" + version;

async function loadTesseract(): Promise<TesseractApi> {
  if (window.Tesseract) return window.Tesseract;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-esa-ocr="tesseract"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Pustaka OCR gagal dimuat.")), { once: true });
      if (window.Tesseract) resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = cdn + "/dist/tesseract.min.js";
    script.async = true;
    script.dataset.esaOcr = "tesseract";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Pustaka OCR gagal dimuat. Periksa koneksi internet."));
    document.head.appendChild(script);
  });
  if (!window.Tesseract) throw new Error("Pustaka OCR tidak tersedia pada browser.");
  return window.Tesseract;
}

async function getWorker(): Promise<OcrWorker> {
  if (!workerPromise) {
    workerPromise = loadTesseract().then(async api => {
      const worker = await api.createWorker("eng", 1, {
        workerPath: cdn + "/dist/worker.min.js",
        corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@" + version + "/tesseract-core-simd.wasm.js",
        langPath: "https://tessdata.projectnaptha.com/4.0.0"
      });
      await worker.setParameters({
        tessedit_pageseg_mode: "6",
        preserve_interword_spaces: "1"
      });
      return worker;
    }).catch(error => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

export async function readIdentifierFromImage(
  canvas: HTMLCanvasElement,
  type: "IMEI" | "SN"
): Promise<string | null> {
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas);
  const text = data.text.toUpperCase().replace(/[|]/g, "I");
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

  if (type === "IMEI") {
    const labeled = text.match(/IMEI\s*1\s*[:：#-]?\s*([0-9][0-9\s-]{3,24})/i);
    const labeledDigits = labeled?.[1]?.replace(/\D/g, "").slice(0, 15);
    if (labeledDigits && /^\d{5,15}$/.test(labeledDigits)) return labeledDigits;

    const candidates = lines.flatMap(line => {
      const cleanLine = line.replace(/IMEI\s*2/gi, " ");
      const values = cleanLine.match(/\d[\d\s-]{3,24}/g) ?? [];
      return values.map(value => value.replace(/\D/g, "").slice(0, 15)).filter(value => /^\d{5,15}$/.test(value));
    });
    return candidates[0] ?? null;
  }

  const labeled = text.match(/(?:SERIAL\s*(?:NO|NUMBER)?|S\s*N)\s*[:：#-]?\s*([A-Z0-9][A-Z0-9-]{4,99})/i);
  if (labeled?.[1]) return labeled[1].replace(/[^A-Z0-9-]/g, "").slice(0, 100);
  return null;
}
