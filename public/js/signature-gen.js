// Sinh chữ ký bất kỳ từ tên (tên lót + tên), mô phỏng nét ký bút bi trên giấy.
// Mỗi lần gọi với seed khác nhau sẽ ra một chữ ký khác; cùng seed + cùng tên thì giống nhau.
import { trimCanvas } from "./signature.js";

const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  vietnamese: "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
};

// Các font ký có hỗ trợ đầy đủ dấu tiếng Việt (đã tải sẵn trong vendor/fonts)
export const SIGN_FONTS = [
  { family: "Great Vibes", weight: 400, slug: "great-vibes", label: "Nét bay" },
  { family: "Allura", weight: 400, slug: "allura", label: "Mềm liền nét" },
  { family: "Alex Brush", weight: 400, slug: "alex-brush", label: "Bút nét thanh" },
  { family: "Dancing Script", weight: 500, slug: "dancing-script", label: "Nghiêng đậm" },
];

const SUBS = ["latin", "latin-ext", "vietnamese"];

const INK = {
  blue: [24, 46, 132],
  black: [28, 28, 34],
};

let fontsP = null;

/** Đăng ký + nạp các font ký (gọi trước khi vẽ chữ ký) */
export function ensureSignatureFonts() {
  if (fontsP) return fontsP;
  fontsP = (async () => {
    const base = new URL("../vendor/fonts/", import.meta.url).href;
    const jobs = [];
    for (const f of SIGN_FONTS) {
      for (const sub of SUBS) {
        const url = `${base}${f.slug}-${sub}-${f.weight}-normal.woff2`;
        try {
          const face = new FontFace(f.family, `url(${url})`, { weight: String(f.weight), unicodeRange: RANGES[sub] });
          document.fonts.add(face);
          jobs.push(face.load());
        } catch {}
      }
    }
    await Promise.allSettled(jobs);
  })();
  return fontsP;
}

/** Lấy phần tên dùng để ký: bỏ họ, giữ tên lót + tên. "Nguyễn Văn Hùng" → "Văn Hùng" */
export function signatureName(fullName) {
  const w = String(fullName || "").normalize("NFC").trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (!w.length) return "";
  if (w.length === 1) return w[0];
  if (w.length === 2) return w[1];
  return w.slice(1).join(" ");
}

// ---------- tiện ích ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cubic(p0, p1, p2, p3, n = 48) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

/** Vẽ 1 nét với độ dày/đậm thay đổi như bút bi đi trên giấy */
function strokePoly(ctx, pts, ink, rng, baseW) {
  if (!pts || pts.length < 2) return;
  const a0 = 0.8 + rng() * 0.12;
  for (let i = 1; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    const taper = Math.pow(Math.sin(Math.PI * clamp(t, 0.015, 0.985)), 0.45);
    const w = baseW * (0.32 + 0.8 * taper) * (0.88 + rng() * 0.24);
    ctx.strokeStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${(a0 + rng() * 0.12).toFixed(3)})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
    ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }
}

let speckleTile = null;
function specklePattern(ctx) {
  if (!speckleTile) {
    speckleTile = document.createElement("canvas");
    speckleTile.width = speckleTile.height = 128;
    const x = speckleTile.getContext("2d");
    const id = x.createImageData(128, 128);
    for (let i = 0; i < id.data.length; i += 4) {
      const r = Math.random();
      id.data[i + 3] = r < 0.05 ? 190 : r < 0.18 ? 60 : 0; // chỗ bút bi ra mực không đều
    }
    x.putImageData(id, 0, 0);
  }
  return ctx.createPattern(speckleTile, "repeat");
}

// ---------- các nét vuốt (flourish) ----------
function drawFlourishes(ctx, box, ink, rng, rnd, pick) {
  const { xL, xR, baseY, cap, desc } = box;
  const wT = Math.max(1, xR - xL);
  const bw = cap * 0.042;

  const variant = pick(["sweep", "sweep", "tail", "both", "sweep"]);

  // Nét vuốt mở đầu (vòng nhỏ bên trái chữ)
  if (rng() < 0.45) {
    const cx = xL - cap * 0.12;
    const cy = baseY - cap * 0.42;
    const r = cap * rnd(0.13, 0.2);
    const loop = cubic(
      { x: cx - r * 1.9, y: cy + r * 0.8 },
      { x: cx - r * 2.4, y: cy - r * 0.5 },
      { x: cx - r * 0.4, y: cy - r * 1.5 },
      { x: cx + r * 0.25, y: cy - r * 0.35 },
      26
    ).concat(
      cubic(
        { x: cx + r * 0.25, y: cy - r * 0.35 },
        { x: cx + r * 0.5, y: cy + r * 0.5 },
        { x: cx - r * 0.8, y: cy + r * 0.6 },
        { x: xL + cap * 0.06, y: baseY - cap * 0.1 },
        22
      )
    );
    strokePoly(ctx, loop, ink, rng, bw * 0.95);
  }

  if (variant === "sweep" || variant === "both") {
    // gạch chân dài, vòng nhẹ, có móc nhỏ ở cuối
    const y0 = baseY + desc * 0.4 + cap * rnd(0.06, 0.15);
    const start = { x: xL - cap * rnd(0.05, 0.14), y: y0 - cap * rnd(0, 0.04) };
    const end = { x: xR + cap * rnd(0.1, 0.24), y: y0 - cap * rnd(0.02, 0.1) };
    const line = cubic(
      start,
      { x: xL + wT * 0.3, y: y0 + cap * rnd(0.05, 0.12) },
      { x: xL + wT * 0.68, y: y0 + cap * rnd(0.05, 0.12) },
      end,
      68
    );
    const hook = cubic(
      end,
      { x: end.x + cap * 0.1, y: end.y - cap * 0.02 },
      { x: end.x + cap * 0.17, y: end.y - cap * 0.12 },
      { x: end.x + cap * 0.09, y: end.y - cap * rnd(0.2, 0.32) },
      18
    );
    strokePoly(ctx, line.concat(hook), ink, rng, bw);

    if (rng() < 0.3) {
      // nét gạch chân thứ hai ngắn, lệch nhẹ
      const y1 = y0 + cap * rnd(0.1, 0.14);
      const l2 = cubic(
        { x: xL + wT * 0.08, y: y1 },
        { x: xL + wT * 0.34, y: y1 + cap * 0.05 },
        { x: xL + wT * 0.62, y: y1 + cap * 0.02 },
        { x: xL + wT * rnd(0.72, 0.86), y: y1 - cap * 0.05 },
        40
      );
      strokePoly(ctx, l2, ink, rng, bw * 0.85);
    }
  }

  if (variant === "tail" || variant === "both") {
    // đuôi nét từ cuối chữ: vuốt sang phải, vòng xuống dưới rồi quét ngược về bên trái
    const start = { x: xR - cap * rnd(0.02, 0.1), y: baseY - cap * rnd(0.05, 0.14) };
    const p1 = cubic(
      start,
      { x: xR + cap * 0.35, y: baseY - cap * 0.2 },
      { x: xR + cap * 0.52, y: baseY + cap * 0.36 },
      { x: xR - cap * 0.06, y: baseY + cap * 0.55 },
      34
    );
    const p2 = cubic(
      { x: xR - cap * 0.06, y: baseY + cap * 0.55 },
      { x: xL + wT * rnd(0.55, 0.75), y: baseY + cap * rnd(0.72, 0.9) },
      { x: xL + wT * rnd(0.12, 0.28), y: baseY + cap * rnd(0.62, 0.78) },
      { x: xL - cap * rnd(0.08, 0.2), y: baseY + cap * rnd(0.3, 0.45) },
      58
    );
    strokePoly(ctx, p1.concat(p2), ink, rng, bw);

    if (rng() < 0.4) {
      // vòng xoắn nhỏ ở đuôi
      const e = p2[p2.length - 1];
      const curl = cubic(
        e,
        { x: e.x - cap * 0.16, y: e.y + cap * 0.18 },
        { x: e.x + cap * 0.22, y: e.y + cap * 0.26 },
        { x: e.x + cap * 0.1, y: e.y + cap * 0.05 },
        22
      );
      strokePoly(ctx, curl, ink, rng, bw * 0.9);
    }
  }
}

/**
 * Vẽ chữ ký từ `name` (thường là tên lót + tên).
 * opts: { style: "random" | 0..3, inkColor: "blue"|"black", seed: number }
 * Trả về canvas nền trong suốt đã cắt sát nét ký, hoặc null nếu tên rỗng.
 */
export function generateSignature(name, opts = {}) {
  const text = String(name || "").normalize("NFC").trim();
  if (!text) return null;

  const seed = (opts.seed ?? Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  const rng = mulberry32(seed);
  const rnd = (a, b) => a + rng() * (b - a);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  let fi = opts.style && opts.style !== "random" ? parseInt(opts.style, 10) : Math.floor(rng() * SIGN_FONTS.length);
  if (!Number.isFinite(fi) || fi < 0 || fi >= SIGN_FONTS.length) fi = Math.floor(rng() * SIGN_FONTS.length);
  const font = SIGN_FONTS[fi];
  const ink = INK[opts.inkColor] || INK.blue;

  // 1) Vẽ chữ thành lớp riêng (giữ nối nét của font script)
  const basePx = 150;
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = `${font.weight} ${basePx}px "${font.family}", "Dancing Script", cursive`;
  const m = probe.measureText(text);
  const asc = Math.ceil(m.actualBoundingBoxAscent || basePx * 0.78);
  const desc = Math.ceil(m.actualBoundingBoxDescent || basePx * 0.32);
  const tw = Math.ceil(m.width);

  const layer = document.createElement("canvas");
  layer.width = tw + 40;
  layer.height = asc + desc + 40;
  const L = layer.getContext("2d");
  L.font = `${font.weight} ${basePx}px "${font.family}", "Dancing Script", cursive`;
  L.textBaseline = "alphabetic";
  L.fillStyle = `rgb(${ink[0]},${ink[1]},${ink[2]})`;
  L.fillText(text, 20, 20 + asc);

  // 2) Khung vẽ đủ rộng cho cả nét vuốt hai bên + gạch chân
  const cap = asc * 0.86;
  const marginL = cap * 0.9 + 30;
  const marginR = cap * 1.1 + 40;
  const marginT = cap * 0.5 + 20;
  const marginB = desc + cap * 0.9 + 30;
  const W = Math.ceil(tw + marginL + marginR);
  const H = Math.ceil(asc + desc + marginT + marginB);

  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const baseX = marginL;
  const baseY = marginT + asc;

  // 3) Dán chữ theo từng dải dọc, mỗi dải lệch lên/xuống một chút → nét run tay tự nhiên
  const slope = rnd(-0.035, 0.02);
  const shear = rnd(-0.3, -0.07); // nghiêng phải như chữ ký
  const xscale = rnd(0.94, 1.06);
  const waveAmp = rnd(2.5, 9);
  const waveFreq = rnd(0.004, 0.012);
  const wavePhase = rnd(0, 6.28);
  const step = 3;

  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.rotate(slope);
  ctx.transform(xscale, 0, shear, 1, 0, 0);
  for (let sx = 0; sx < layer.width; sx += step) {
    const w = Math.min(step, layer.width - sx);
    const xrel = sx - 20;
    const dy = Math.sin(xrel * waveFreq + wavePhase) * waveAmp + (rng() - 0.5) * 1.3;
    ctx.globalAlpha = 0.86 + rng() * 0.12;
    ctx.drawImage(layer, sx, 0, w, layer.height, xrel, dy - (20 + asc), w, layer.height);
  }
  ctx.restore();

  // 4) Nét vuốt + gạch chân
  const xL = baseX - Math.abs(shear) * desc - cap * 0.05;
  const xR = baseX + tw * xscale + Math.abs(shear) * asc * 0.85;
  drawFlourishes(ctx, { xL, xR, baseY, cap, desc }, ink, rng, rnd, pick);

  // 5) Mực bút bi không đều
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = specklePattern(ctx);
  ctx.translate(rnd(0, 128), rnd(0, 128));
  ctx.fillRect(-128, -128, W + 256, H + 256);
  ctx.restore();

  return trimCanvas(out);
}
