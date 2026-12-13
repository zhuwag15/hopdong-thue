// Quét QR (CCCD) và OCR dòng MRZ (hộ chiếu / mặt sau CCCD). Mọi xử lý chạy trên máy.
import { parseCCCD } from "./cccd.js";
import { parseMRZ } from "./mrz.js";

const base = new URL("../", import.meta.url).href;
let zxPrepared = false;

function zxing() {
  if (!zxPrepared) {
    ZXingWASM.prepareZXingModule({
      overrides: {
        locateFile: (path, prefix) =>
          path.endsWith(".wasm") ? base + "vendor/zxing/zxing_reader.wasm" : prefix + path,
      },
    });
    zxPrepared = true;
  }
  return ZXingWASM;
}

let nativeDetector;
async function detectNative(src) {
  if (!("BarcodeDetector" in window)) return null;
  try {
    if (nativeDetector === undefined) {
      const f = await BarcodeDetector.getSupportedFormats();
      nativeDetector = f.includes("qr_code") ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
    }
    if (!nativeDetector) return null;
    const r = await nativeDetector.detect(src);
    return r.length ? r[0].rawValue : null;
  } catch {
    return null;
  }
}

async function detectZX(src) {
  const res = await zxing().readBarcodes(src, {
    formats: ["QRCode"],
    tryHarder: true,
    maxNumberOfSymbols: 1,
  });
  const ok = res.find((r) => r.isValid && r.text);
  return ok ? ok.text : null;
}

export function toCanvas(source, maxSide = Infinity, crop = null) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  const [cx, cy, cw, ch] = crop ? [crop.x * sw, crop.y * sh, crop.w * sw, crop.h * sh] : [0, 0, sw, sh];
  const k = Math.min(1, maxSide / Math.max(cw, ch));
  const c = document.createElement("canvas");
  c.width = Math.round(cw * k);
  c.height = Math.round(ch * k);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, cx, cy, cw, ch, 0, 0, c.width, c.height);
  return c;
}
const imageData = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height);

/** Giải mã QR từ ảnh/khung hình, thử nhiều kích thước. Trả về chuỗi hoặc null. */
export async function decodeQR(source, sizes = [1600, 2400, 1000]) {
  for (const s of sizes) {
    const c = toCanvas(source, s);
    const t = (await detectNative(c)) || (await detectZX(imageData(c)));
    if (t) return t;
  }
  return null;
}

export async function scanCCCDImage(img) {
  const raw = await decodeQR(img);
  if (!raw) return { error: "Không đọc được mã QR. Chụp gần hơn, đủ sáng, không loá." };
  const data = parseCCCD(raw);
  if (!data) return { error: "Đã đọc QR nhưng không phải định dạng CCCD.", raw };
  return { data };
}

// ---------- OCR MRZ ----------
let workerP;
function getWorker() {
  if (!workerP) {
    workerP = (async () => {
      const w = await Tesseract.createWorker("eng", 1, {
        workerPath: base + "vendor/tesseract/worker.min.js",
        corePath: base + "vendor/tesseract/core",
        langPath: base + "vendor/tesseract/lang",
        workerBlobURL: false,
        gzip: true,
      });
      await w.setParameters({
        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
        tessedit_pageseg_mode: "6",
      });
      return w;
    })();
  }
  return workerP;
}
export function warmupOCR() {
  getWorker().catch(() => (workerP = null));
}

// Tăng tương phản + nhị phân hoá (Otsu) để OCR dễ đọc hơn
function binarize(src, targetW = 1800) {
  const k = targetW / src.width;
  const c = document.createElement("canvas");
  c.width = targetW;
  c.height = Math.round(src.height * k);
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data, hist = new Uint32Array(256), n = c.width * c.height;
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) | 0;
    g[i] = v; hist[v]++;
  }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, max = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > max) { max = between; thr = t; }
  }
  for (let i = 0; i < n; i++) {
    const v = g[i] > thr ? 255 : 0;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

/**
 * OCR MRZ. `regions` là danh sách vùng cắt (tỉ lệ 0..1) để thử lần lượt.
 * Trả về { data } hoặc { error }.
 */
export async function scanMRZImage(img, regions, onStatus = () => {}) {
  const w = await getWorker();
  const tries = regions || [
    { x: 0, y: 0.62, w: 1, h: 0.38 },
    { x: 0, y: 0.5, w: 1, h: 0.5 },
    { x: 0, y: 0.72, w: 1, h: 0.28 },
    { x: 0, y: 0, w: 1, h: 1 },
  ];
  let best = null;
  for (let i = 0; i < tries.length; i++) {
    onStatus(`Đang đọc MRZ (${i + 1}/${tries.length})…`);
    const crop = toCanvas(img, 2400, tries[i]);
    for (const variant of [binarize(crop), crop]) {
      const { data } = await w.recognize(variant);
      const r = parseMRZ(data.text);
      if (r && (!best || r._score > best._score)) best = r;
      if (best && best.valid) return { data: best };
    }
  }
  if (best && best.tenant_name) return { data: best, partial: true };
  return { error: "Không đọc được dòng MRZ. Chụp thẳng, rõ 2 dòng chữ <<< ở cuối trang." };
}

// ---------- Camera ----------
export async function openCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.srcObject = stream;
  video.setAttribute("playsinline", "");
  await video.play();
  const track = stream.getVideoTracks()[0];
  try {
    const caps = track.getCapabilities?.() || {};
    if (caps.focusMode?.includes("continuous"))
      await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
  } catch {}
  return () => stream.getTracks().forEach((t) => t.stop());
}

/** Quét QR liên tục từ video. Gọi onFound(chuỗi) khi đọc được. Trả về hàm dừng. */
export function liveQR(video, onFound) {
  let stop = false, busy = false;
  const tick = async () => {
    if (stop) return;
    if (!busy && video.videoWidth) {
      busy = true;
      try {
        // vùng giữa khung hình (nơi đặt thẻ)
        const c = toCanvas(video, 1280, { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
        const t = (await detectNative(c)) || (await detectZX(imageData(c)));
        if (t && !stop) { stop = true; onFound(t); return; }
      } catch {}
      busy = false;
    }
    setTimeout(tick, 200);
  };
  tick();
  return () => (stop = true);
}

export { parseCCCD, parseMRZ };
