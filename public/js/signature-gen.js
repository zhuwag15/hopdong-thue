// Sinh chữ ký từ tên khách (tên lót + tên): bỏ dấu, chữ thường, viết liền, nét run như ký nhanh tay.
// Mỗi lần gọi với seed khác nhau sẽ ra một chữ ký khác; cùng seed + cùng tên thì giống nhau.
import { trimCanvas } from "./signature.js";

const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  vietnamese: "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
};

// Các font ký viết liền (đã tải sẵn trong vendor/fonts)
export const SIGN_FONTS = [
  { family: "Great Vibes", weight: 400, slug: "great-vibes", label: "Nét bay", slant: 0.14, comp: 0.13, wob: 1.0, flour: { loop: 0.45, under: 0.85, tail: 0.45 } },
  { family: "Allura", weight: 400, slug: "allura", label: "Mềm liền nét", slant: 0.2, comp: 0.17, wob: 0.9, flour: { loop: 0.3, under: 0.7, tail: 0.55 } },
  { family: "Alex Brush", weight: 400, slug: "alex-brush", label: "Bút nét thanh", slant: 0.12, comp: 0.21, wob: 1.15, flour: { loop: 0.25, under: 0.5, tail: 0.45 } },
  { family: "Dancing Script", weight: 500, slug: "dancing-script", label: "Nghiêng đậm", slant: 0.26, comp: 0.23, wob: 1.3, flour: { loop: 0.5, under: 0.55, tail: 0.8 } },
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

/** Bỏ dấu tiếng Việt: "Nguyễn Văn Hùng" → "Nguyen Van Hung" */
export function asciiName(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFC");
}

/** Lấy phần tên dùng để ký: bỏ họ, giữ tên lót + tên, bỏ dấu, chữ thường. "Nguyễn Văn Hùng" → "van hung" */
export function signatureName(fullName) {
  const w = asciiName(fullName).toLowerCase().trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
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

/** Nhiễu mịn (value noise) theo trục x — dùng cho độ run tay */
function makeNoise(rng, n = 64) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = rng();
  return (x) => {
    x = ((x % n) + n) % n;
    const i = Math.floor(x), f = x - i;
    const s = f * f * (3 - 2 * f);
    return a[i] + (a[(i + 1) % n] - a[i]) * s;
  };
}

// ---------- khung xương chữ (để vẽ lại bằng ngòi bút bi, không phải dán nguyên nét font) ----------

/** Zhang-Suen thinning: 1 → nét mảnh 1 pixel */
function thin(bin, w, h) {
  let changed = true, guard = 0;
  while (changed && guard++ < 90) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      const del = [];
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          if (!bin[i]) continue;
          const p2 = bin[i - w], p3 = bin[i - w + 1], p4 = bin[i + 1], p5 = bin[i + w + 1];
          const p6 = bin[i + w], p7 = bin[i + w - 1], p8 = bin[i - 1], p9 = bin[i - w - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          let a = 0;
          if (!p2 && p3) a++;
          if (!p3 && p4) a++;
          if (!p4 && p5) a++;
          if (!p5 && p6) a++;
          if (!p6 && p7) a++;
          if (!p7 && p8) a++;
          if (!p8 && p9) a++;
          if (!p9 && p2) a++;
          if (a !== 1) continue;
          if (pass === 0) {
            if (p2 && p4 && p6) continue;
            if (p4 && p6 && p8) continue;
          } else {
            if (p2 && p4 && p8) continue;
            if (p2 && p6 && p8) continue;
          }
          del.push(i);
        }
      }
      if (del.length) {
        changed = true;
        for (const i of del) bin[i] = 0;
      }
    }
  }
}

function dilate(bin, w, h) {
  const out = new Uint8Array(bin.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (
        bin[i] || bin[i - 1] || bin[i + 1] || bin[i - w] || bin[i + w] ||
        bin[i - w - 1] || bin[i - w + 1] || bin[i + w - 1] || bin[i + w + 1]
      ) out[i] = 1;
    }
  }
  return out;
}

function skeletonize(src) {
  const w = src.width, h = src.height;
  const d = src.getContext("2d").getImageData(0, 0, w, h).data;
  let bin = new Uint8Array(w * h);
  for (let i = 0, p = 3; i < bin.length; i++, p += 4) bin[i] = d[p] > 96 ? 1 : 0;
  bin = dilate(bin, w, h); // nối các nét mảnh bị đứt do khử răng cưa
  thin(bin, w, h);
  return { bin, w, h };
}

/** Đổi ảnh xương thành các chuỗi điểm liên tục */
function traceSkeleton(bin, w, h) {
  const N = w * h;
  const deg = new Uint8Array(N);
  const nodes = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!bin[i]) continue;
      let c = 0;
      if (bin[i - w - 1]) c++;
      if (bin[i - w]) c++;
      if (bin[i - w + 1]) c++;
      if (bin[i - 1]) c++;
      if (bin[i + 1]) c++;
      if (bin[i + w - 1]) c++;
      if (bin[i + w]) c++;
      if (bin[i + w + 1]) c++;
      deg[i] = c;
      nodes.push(i);
    }
  }
  const nbrs = (i) => {
    const out = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = i + dy * w + dx;
        if (bin[j]) out.push(j);
      }
    return out;
  };
  const used = new Uint8Array(N);
  const chains = [];
  const walk = (start, first) => {
    const chain = [start];
    used[start] = 1;
    let prev = start, cur = first;
    while (cur !== undefined && !used[cur]) {
      chain.push(cur);
      used[cur] = 1;
      if (deg[cur] !== 2) break; // đầu mút hoặc ngã rẽ
      const ns = nbrs(cur);
      let nxt;
      for (const j of ns) if (j !== prev) { nxt = j; break; }
      prev = cur;
      cur = nxt;
    }
    return chain;
  };
  for (const i of nodes) if (deg[i] === 1 && !used[i]) {
    const ns = nbrs(i);
    if (ns.length) chains.push(walk(i, ns[0]));
  }
  for (const i of nodes) if (deg[i] >= 3) {
    for (const j of nbrs(i)) if (!used[j]) chains.push(walk(i, j));
  }
  for (const i of nodes) if (!used[i]) {
    const ns = nbrs(i);
    if (ns.length) chains.push(walk(i, ns[0]));
  }

  const out = [];
  for (const ch of chains) {
    if (ch.length < 2) continue;
    const pts = [];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const i of ch) {
      const y = (i / w) | 0, x = i - y * w;
      pts.push({ x, y });
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    out.push({ pts, t0: deg[ch[0]] === 1, t1: deg[ch[ch.length - 1]] === 1 });
  }
  return out;
}

function chaikin(pts, iter = 2) {
  let p = pts;
  for (let k = 0; k < iter; k++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      q.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      q.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function resample(pts, step = 2.2) {
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  let last = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    let dx = p.x - last.x, dy = p.y - last.y;
    let d = Math.hypot(dx, dy);
    while (d >= step) {
      const t = step / d;
      last = { x: last.x + dx * t, y: last.y + dy * t };
      out.push(last);
      dx = p.x - last.x;
      dy = p.y - last.y;
      d = Math.hypot(dx, dy);
    }
  }
  const e = pts[pts.length - 1];
  if (out[out.length - 1].x !== e.x || out[out.length - 1].y !== e.y) out.push(e);
  return out;
}

/** Vẽ 1 nét bằng ngòi bút bi: đầu/cuối vuốt nhọn, thân đậm nhạt run tay */
function drawStroke(ctx, pts, ink, rng, baseW, taper0, taper1) {
  const n = pts.length;
  if (n < 2) return;
  const tp = 5;
  for (let i = 1; i < n; i++) {
    let w = baseW * (0.8 + 0.32 * rng());
    if (taper0) w *= 0.22 + 0.78 * Math.min(1, i / tp);
    if (taper1) w *= 0.22 + 0.78 * Math.min(1, (n - i) / tp);
    ctx.strokeStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${(0.76 + rng() * 0.18).toFixed(3)})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
    ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }
}

// ---------- nét vuốt ----------
function loopStart(box, rnd, cap) {
  const { x0, y1 } = box;
  const cx = x0 - cap * rnd(0.12, 0.3);
  const cy = y1 - cap * rnd(0.32, 0.52);
  const r = cap * rnd(0.16, 0.26);
  return cubic(
    { x: cx - r * 1.5, y: cy + r * 0.5 },
    { x: cx - r * 2.1, y: cy - r * 0.9 },
    { x: cx - r * 0.2, y: cy - r * 1.35 },
    { x: cx + r * 0.55, y: cy - r * 0.25 },
    24
  ).concat(
    cubic(
      { x: cx + r * 0.55, y: cy - r * 0.25 },
      { x: cx + r * 0.95, y: cy + r * 0.7 },
      { x: cx - r * 0.7, y: cy + r * 0.9 },
      { x: x0 + cap * 0.02, y: y1 - cap * 0.32 },
      20
    )
  );
}

function underline(box, rnd, cap) {
  const { x0, x1, y1 } = box;
  const y = y1 + cap * rnd(0.12, 0.3);
  const sx = x0 - cap * rnd(0.15, 0.5);
  const ex = x1 + cap * rnd(0.05, 0.35);
  const line = cubic(
    { x: sx, y: y - cap * rnd(0, 0.08) },
    { x: sx + (ex - sx) * 0.33, y: y + cap * rnd(0.05, 0.16) },
    { x: sx + (ex - sx) * 0.7, y: y - cap * rnd(0, 0.1) },
    { x: ex, y: y - cap * rnd(0.02, 0.14) },
    64
  );
  const hook = cubic(
    line[line.length - 1],
    { x: ex + cap * rnd(0.08, 0.2), y: y - cap * 0.02 },
    { x: ex + cap * rnd(0.12, 0.24), y: y - cap * rnd(0.1, 0.2) },
    { x: ex - cap * rnd(0.04, 0.16), y: y - cap * rnd(0.2, 0.38) },
    16
  );
  return line.concat(hook);
}

function tailSweep(box, rnd, cap) {
  const { x0, x1, y1 } = box;
  const sy = y1 - cap * rnd(0.15, 0.4);
  const sx = x1 - cap * rnd(0, 0.15);
  const a = cubic(
    { x: sx, y: sy },
    { x: x1 + cap * rnd(0.3, 0.6), y: sy - cap * 0.12 },
    { x: x1 + cap * rnd(0.45, 0.8), y: sy + cap * rnd(0.3, 0.55) },
    { x: x1 - cap * rnd(0, 0.2), y: y1 + cap * rnd(0.05, 0.25) },
    30
  );
  const b = cubic(
    a[a.length - 1],
    { x: x0 + (x1 - x0) * rnd(0.55, 0.75), y: y1 + cap * rnd(0.25, 0.42) },
    { x: x0 + (x1 - x0) * rnd(0.1, 0.3), y: y1 + cap * rnd(0.16, 0.3) },
    { x: x0 - cap * rnd(0.1, 0.3), y: y1 - cap * rnd(0.05, 0.25) },
    48
  );
  return a.concat(b);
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
      id.data[i + 3] = r < 0.035 ? 150 : r < 0.11 ? 42 : 0; // chỗ bút bi ra mực không đều
    }
    x.putImageData(id, 0, 0);
  }
  return ctx.createPattern(speckleTile, "repeat");
}

/**
 * Vẽ chữ ký từ `name` (thường là tên lót + tên; có dấu cũng được, tự bỏ dấu).
 * opts: { style: "random" | 0..3, inkColor: "blue"|"black", seed: number }
 * Trả về canvas nền trong suốt đã cắt sát nét ký, hoặc null nếu tên rỗng.
 */
export function generateSignature(name, opts = {}) {
  // chữ thường, viết liền: "Van Hung" -> "vanhung"
  const text = asciiName(String(name || "").trim()).replace(/[^A-Za-z]+/g, "").toLowerCase();
  if (!text) return null;

  const seed = (opts.seed ?? Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  const rng = mulberry32(seed);
  const rnd = (a, b) => a + rng() * (b - a);
  const chance = (p) => rng() < p;

  let fi = opts.style && opts.style !== "random" ? parseInt(opts.style, 10) : Math.floor(rng() * SIGN_FONTS.length);
  if (!Number.isFinite(fi) || fi < 0 || fi >= SIGN_FONTS.length) fi = Math.floor(rng() * SIGN_FONTS.length);
  const font = SIGN_FONTS[fi];
  const ink = INK[opts.inkColor] || INK.blue;

  // 1) Vẽ chữ (đã bỏ dấu, không có khoảng trắng → nối liền) bằng font script
  const basePx = 168;
  const probe = document.createElement("canvas").getContext("2d");
  const fontStr = (px) => `${font.weight} ${px}px "${font.family}", "Dancing Script", cursive`;
  probe.font = fontStr(basePx);
  const m = probe.measureText(text);
  const asc = Math.ceil(m.actualBoundingBoxAscent || basePx * 0.8);
  const desc = Math.ceil(m.actualBoundingBoxDescent || basePx * 0.3);
  const tw = Math.ceil(m.width);
  const pad = 18;

  const layer = document.createElement("canvas");
  layer.width = tw + pad * 2;
  layer.height = asc + desc + pad * 2;
  const L = layer.getContext("2d");
  L.font = fontStr(basePx);
  L.textBaseline = "alphabetic";
  L.fillStyle = "#000";
  L.strokeStyle = "#000";
  L.lineWidth = Math.max(3.8, basePx * 0.03);
  L.lineJoin = "round";
  L.fillText(text, pad, pad + asc);
  L.strokeText(text, pad, pad + asc);

  // 2) Bóc khung xương để vẽ lại bằng ngòi bút (không dán nguyên nét font)
  const { bin, w: bw, h: bh } = skeletonize(layer);
  const rawChains = traceSkeleton(bin, bw, bh);
  if (!rawChains.length) return null;
  // 3) Biến đổi nét: nghiêng, dốc, run tay, ép dần về cuối tên (càng về sau càng khó đọc)
  const cap = Math.max(24, asc * 0.86);
  const shear = font.slant + rnd(-0.05, 0.05);
  const comp = clamp(font.comp + rnd(-0.03, 0.05), 0.04, 0.36);
  const slope = rnd(-0.06, -0.01);
  const drift = rnd(-0.04, 0.04) * cap;
  const waveAmp = cap * rnd(0.026, 0.058) * font.wob;
  const waveFreq = rnd(3.0, 5.2); // số đợt run trên cả tên
  const wavePhase = rnd(0, 6.28);
  const noiseAmp = cap * rnd(0.014, 0.03) * font.wob;
  const gx = pad;
  const gw = Math.max(1, tw);
  const baseY = pad + asc;
  const noise = makeNoise(rng, 48);

  const warp = (p) => {
    const u = (p.x - gx) / gw;
    const uc = clamp(u, -0.1, 1.1);
    const ramp = 0.4 + 1.35 * Math.pow(clamp(uc, 0, 1.15), 1.25); // càng về cuối nét càng run
    let X = gx + gw * (u - comp * u * u);
    let Y = p.y;
    X += (baseY - Y) * shear;
    Y += drift + slope * gw * (u - 0.5) + waveAmp * ramp * Math.sin(uc * waveFreq * 6.283 + wavePhase);
    X += noiseAmp * ramp * (noise(uc * 9 + 0.5) - 0.5) * 2;
    Y += noiseAmp * ramp * (noise(uc * 14 + 3.7) - 0.5) * 2;
    return { x: X, y: Y };
  };

  const chains = [];
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (const ch of rawChains) {
    const pts = resample(chaikin(ch.pts, 2), 2.2).map(warp);
    if (pts.length < 2) continue;
    for (const p of pts) {
      if (p.x < bx0) bx0 = p.x;
      if (p.x > bx1) bx1 = p.x;
      if (p.y < by0) by0 = p.y;
      if (p.y > by1) by1 = p.y;
    }
    chains.push({ pts, t0: ch.t0, t1: ch.t1 });
  }
  if (!chains.length) return null;

  // 4) Khung vẽ đủ rộng cho nét vuốt hai bên + gạch chân
  const marginL = cap * 0.95;
  const marginR = cap * 1.15;
  const marginT = cap * 0.4;
  const marginB = cap * 0.85;
  const W = Math.ceil(bx1 - bx0 + marginL + marginR);
  const H = Math.ceil(by1 - by0 + marginT + marginB);
  const ox = marginL - bx0;
  const oy = marginT - by0;

  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 5) Nét chữ
  const baseW = Math.max(1.8, cap * rnd(0.026, 0.042));
  for (const ch of chains) {
    const pts = ch.pts.map((p) => ({ x: p.x + ox, y: p.y + oy }));
    drawStroke(ctx, pts, ink, rng, baseW, ch.t0, ch.t1);
  }

  // 6) Nét vuốt: vòng mở đầu, gạch chân, đuôi, gạch ngang
  const box = { x0: bx0 + ox, x1: bx1 + ox, y0: by0 + oy, y1: by1 + oy, cap };
  const fl = font.flour;
  const fw = baseW * rnd(0.82, 1.05);
  const put = (pts, taper0 = true, taper1 = true) => drawStroke(ctx, pts, ink, rng, fw, taper0, taper1);

  const useUnder = chance(fl.under);
  const useTail = chance(fl.tail) && (!useUnder || chance(0.22));
  if (chance(fl.loop)) put(loopStart(box, rnd, cap));
  if (useTail) put(tailSweep(box, rnd, cap));
  if (useUnder) {
    put(underline(box, rnd, cap));
    if (chance(0.12)) {
      // nét gạch chân thứ hai ngắn, lệch nhẹ
      const y = box.y1 + cap * rnd(0.36, 0.46);
      const a = box.x0 + (box.x1 - box.x0) * rnd(0.05, 0.15);
      const b = box.x0 + (box.x1 - box.x0) * rnd(0.7, 0.9);
      put(cubic({ x: a, y }, { x: a + (b - a) * 0.35, y: y + cap * 0.06 }, { x: a + (b - a) * 0.65, y: y - cap * 0.02 }, { x: b, y: y - cap * 0.07 }, 34));
    }
  }

  // 7) Mực bút bi không đều
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = specklePattern(ctx);
  ctx.translate(rnd(0, 128), rnd(0, 128));
  ctx.fillRect(-128, -128, W + 256, H + 256);
  ctx.restore();

  return trimCanvas(out);
}
