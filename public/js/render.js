import { drawHand, measureHand, HAND_STYLES } from "./handwriting.js";

// Vẽ dữ liệu lên các trang hợp đồng (ảnh nền được tạo từ file Word bằng tools/build_pages.py)

let layout, pages;
const PT_MIN = 4;

const FONTS = [
  ["Tinos", "400", ["latin", "latin-ext", "vietnamese"]],
  ["Tinos", "700", ["latin", "latin-ext", "vietnamese"]],
  ["Dancing Script", "500", ["latin", "latin-ext", "vietnamese"]],
  ["Pangolin", "400", ["latin", "latin-ext", "vietnamese"]],
];
const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  vietnamese: "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
};

async function loadFonts() {
  const base = new URL("../vendor/fonts/", import.meta.url).href;
  const jobs = [];
  for (const [family, weight, subsets] of FONTS) {
    for (const sub of subsets) {
      const file = `${family.toLowerCase().replace(/ /g, "-")}-${sub}-${weight}-normal.woff2`;
      const face = new FontFace(family, `url(${base}${file})`, { weight, unicodeRange: RANGES[sub] });
      document.fonts.add(face);
      jobs.push(face.load());
    }
  }
  await Promise.all(jobs);
}

function loadImage(src) {
  return new Promise((ok, err) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = err;
    im.src = src;
  });
}

let fontsP;
const siteCache = new Map();

/** Danh sách cơ sở: [{ id, name, docs: { contract, ct01 }, ready }] */
export async function loadSites() {
  const root = new URL("../", import.meta.url).href;
  return fetch(root + "assets/sites.json", { cache: "no-cache" }).then((r) => r.json());
}

/** Nạp một loại giấy tờ (contract | ct01) của một cơ sở và đặt làm form hiện tại */
export async function loadAssets(siteId, doc = "contract") {
  const root = new URL("../", import.meta.url).href;
  const key = `${siteId}/${doc}`;
  fontsP ||= loadFonts();
  if (!siteCache.has(key)) {
    siteCache.set(key, (async () => {
      const lay = await fetch(root + `assets/sites/${key}/layout.json`, { cache: "no-cache" }).then((r) => {
        if (!r.ok) throw new Error("Chưa có form này cho cơ sở đã chọn");
        return r.json();
      });
      const imgs = await Promise.all(lay.pages.map((p) => loadImage(root + p)));
      return { lay, imgs };
    })().catch((e) => { siteCache.delete(key); throw e; }));
  }
  const [{ lay, imgs }] = await Promise.all([siteCache.get(key), fontsP]);
  layout = lay;
  pages = imgs;
  return { pageCount: pages.length, exportPages: lay.exportPages || pages.map((_, i) => i), layout };
}

function fitFont(ctx, text, family, sizePt, s, maxWidthPt, minPt = PT_MIN, weight = "400") {
  let pt = sizePt;
  for (; pt > minPt; pt -= 0.25) {
    ctx.font = `${weight} ${pt * s}px "${family}"`;
    if (ctx.measureText(text).width <= maxWidthPt * s) return pt;
  }
  ctx.font = `${weight} ${minPt * s}px "${family}"`;
  return minPt;
}

const TYPED = { family: "Tinos", color: "#141414" };


// chia câu thành 2 dòng gần bằng nhau (ngắt ở dấu phẩy hoặc khoảng trắng gần giữa nhất)
function splitBalanced(text) {
  const mid = text.length / 2;
  let best = -1, bestScore = Infinity;
  for (let i = 1; i < text.length - 1; i++) {
    if (text[i] !== " ") continue;
    const score = Math.abs(i - mid) - (text[i - 1] === "," ? 6 : 0);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best < 0 ? [text, ""] : [text.slice(0, best).trim(), text.slice(best + 1).trim()];
}
// toạ độ 2 dòng: dòng 1 nhích lên, dòng 2 nằm trong khoảng trống trước dòng kế tiếp
function wrapLines(f) {
  const gap = f.rowGap || 19;
  return [f.baseline - gap * 0.2, f.baseline + gap * 0.3];
}

// Quy tắc chung: không đổi lề, không đổi ô, không xuống dòng (trừ ô có wrap: địa chỉ trong hợp đồng). Chữ dài thì thu nhỏ cho vừa ô.
function drawTyped(ctx, s, f, value) {
  ctx.fillStyle = TYPED.color;
  ctx.textBaseline = "alphabetic";
  if (f.type === "dots") {
    const w = f.x1 - f.x0, cx = (f.x0 + f.x1) / 2;
    // xoá dãy chấm, gõ giá trị như văn bản in
    ctx.fillStyle = "#fff";
    ctx.fillRect((f.x0 - 0.5) * s, (f.top + 0.5) * s, (w + 1) * s, (f.bottom - f.top - 0.5) * s);
    ctx.fillStyle = TYPED.color;
    fitFont(ctx, value, TYPED.family, f.size, s, w, f.minK ? f.size * f.minK : undefined);
    ctx.textAlign = "center";
    ctx.fillText(value, cx * s, f.baseline * s);
  } else if (f.type === "line") {
    ctx.textAlign = "left";
    const pt = fitFont(ctx, value, TYPED.family, f.size, s, f.x1 - f.x0);
    if (f.wrap && pt < f.size * 0.85) {
      const lines = splitBalanced(value), ys = wrapLines(f);
      const size = Math.min(f.size * 0.85, (f.rowGap || 19) * 0.5);
      const p2 = Math.min(...lines.map((l) => fitFont(ctx, l, TYPED.family, size, s, f.x1 - f.x0)));
      ctx.font = `400 ${p2 * s}px "${TYPED.family}"`;
      lines.forEach((l, k) => ctx.fillText(l, f.x0 * s, ys[k] * s));
    } else ctx.fillText(value, f.x0 * s, f.baseline * s);
  } else if (f.type === "center") {
    ctx.textAlign = "center";
    fitFont(ctx, value, TYPED.family, f.size, s, f.maxWidth || 200);
    ctx.fillText(value, f.cx * s, f.baseline * s);
  } else if (f.type === "boxes") {
    ctx.textAlign = "center";
    boxChars(value, f).forEach((ch, k) => {
      fitFont(ctx, ch, TYPED.family, f.size, s, f.cellW * 0.8);
      ctx.fillText(ch, f.cells[k] * s, f.baseline * s);
    });
  }
}

// mỗi ô một ký tự (số định danh 12 số)
function boxChars(value, f) {
  return [...value.replace(/\s+/g, "")].slice(0, f.cells.length);
}

// cỡ chữ tay (px) lớn nhất mà vẫn vừa maxW (px), không nhỏ hơn minK lần cỡ gốc
function fitHand(ctx, text, px, maxW, style) {
  let p = px;
  while (p > px * 0.2 && measureHand(ctx, text, p, style) > maxW) p *= 0.96;
  return p;
}

function drawHandField(ctx, s, f, value, opt) {
  const st = HAND_STYLES[opt.style] || HAND_STYLES.cursive;
  const px = f.size * st.scale * s;
  const hopt = { style: opt.style, ink: opt.inkColor };
  if (f.type === "dots") {
    // viết trong đúng khoảng dãy chấm, chân chữ cao hơn chấm một chút
    const w = (f.x1 - f.x0) * s;
    // ô ngày/tháng/năm rất ngắn (minK): giữ chữ đủ to để đọc, cho tràn nhẹ ra ngoài dãy chấm
    const p = Math.max(fitHand(ctx, value, px, w * 0.94, opt.style), px * (f.minK || 0));
    drawHand(ctx, value, ((f.x0 + f.x1) / 2) * s, (f.baseline - 1.6) * s, p, "center", { ...hopt, maxWidth: f.minK ? undefined : w });
  } else if (f.type === "line") {
    const w = (f.x1 - f.x0 - 3) * s;
    const x = (f.x0 + 1 + Math.random() * 2) * s;
    const p = fitHand(ctx, value, px, w * 0.96, opt.style);
    if (f.wrap && p < px * 0.85) {
      const lines = splitBalanced(value), ys = wrapLines(f);
      const size = Math.min(px * 0.85, (f.rowGap || 19) * 0.62 * s);
      const p2 = Math.min(...lines.map((l) => fitHand(ctx, l, size, w * 0.96, opt.style)));
      lines.forEach((l, k) => drawHand(ctx, l, x + (k ? Math.random() * 2 * s : 0), (ys[k] - 0.5) * s, p2, "left", { ...hopt, maxWidth: w }));
    } else drawHand(ctx, value, x, (f.baseline - 0.5) * s, p, "left", { ...hopt, maxWidth: w });
  } else if (f.type === "center") {
    const w = (f.maxWidth || 190) * s;
    const p = fitHand(ctx, value, px, w * 0.96, opt.style);
    drawHand(ctx, value, f.cx * s, f.baseline * s, p, "center", { ...hopt, maxWidth: w });
  } else if (f.type === "boxes") {
    const w = f.cellW * 0.82 * s;
    boxChars(value, f).forEach((ch, k) => {
      const p = fitHand(ctx, ch, Math.min(px, f.cellW * 0.95 * s), w, opt.style) * (0.94 + Math.random() * 0.06);
      drawHand(ctx, ch, (f.cells[k] + (Math.random() - 0.5) * f.cellW * 0.08) * s, (f.baseline + (Math.random() - 0.5) * 1.2) * s, p, "center", { ...hopt, maxWidth: w });
    });
  }
}

function drawText(ctx, s, f, value, opt) {
  if (opt.mode === "hand") drawHandField(ctx, s, f, value, opt);
  else drawTyped(ctx, s, f, value);
}

function drawSign(ctx, s, f, img) {
  if (!img) return;
  const boxW = f.width * s, boxH = (f.bottom - f.top) * s;
  const k = Math.min(boxW / img.width, boxH / img.height);
  const w = img.width * k, h = img.height * k;
  const x = f.cx * s - w / 2;
  const y = f.top * s + (boxH - h) / 2;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(img, x, y, w, h);
  ctx.restore();
}

/** data: { key: string | canvas } — opt: { mode: typed|hand, style: cursive|print, inkColor: blue|black } */
export function renderPage(i, data, opt = {}) {
  const img = pages[i];
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  const s = c.width / layout.pageWidthPt;
  for (const [key, f] of Object.entries(layout.fields)) {
    if (f.page !== i) continue;
    const v = data[f.src || key];
    if (!v) continue;
    if (f.type === "sign") drawSign(ctx, s, f, v);
    else drawText(ctx, s, f, String(v).trim(), opt);
  }
  return c;
}

export const pageCount = () => pages.length;
