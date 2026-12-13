// Tạo ảnh giống chụp tờ giấy bằng điện thoại: nền bàn, phối cảnh nghiêng, giấy hơi cong,
// bóng đổ, ánh sáng không đều, hạt nhiễu. Chỉ dùng Canvas 2D (chạy được trên iPhone/Android).

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ánh xạ hình vuông đơn vị -> tứ giác (homography, Heckbert). Thứ tự góc: TL, TR, BR, BL
function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let a, b, c, d, e, f, g, h;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
    a = x1 - x0; b = x2 - x1; c = x0; d = y1 - y0; e = y2 - y1; f = y0; g = 0; h = 0;
  } else {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
    d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
  }
  return (u, v) => {
    const w = g * u + h * v + 1;
    return [(a * u + b * v + c) / w, (d * u + e * v + f) / w];
  };
}

function drawTriangle(ctx, img, s0, s1, s2, d0, d1, d2) {
  // nới tam giác đích 0.7px để không lộ đường nối
  const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3;
  const grow = (p) => {
    const dx = p[0] - cx, dy = p[1] - cy, L = Math.hypot(dx, dy) || 1;
    return [p[0] + (dx / L) * 0.7, p[1] + (dy / L) * 0.7];
  };
  const [e0, e1, e2] = [grow(d0), grow(d1), grow(d2)];
  const [sx0, sy0] = s0, [sx1, sy1] = s1, [sx2, sy2] = s2;
  const den = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
  if (!den) return;
  const solve = (q0, q1, q2) => [
    (q0 * (sy1 - sy2) + q1 * (sy2 - sy0) + q2 * (sy0 - sy1)) / den,
    (q0 * (sx2 - sx1) + q1 * (sx0 - sx2) + q2 * (sx1 - sx0)) / den,
    (q0 * (sx1 * sy2 - sx2 * sy1) + q1 * (sx2 * sy0 - sx0 * sy2) + q2 * (sx0 * sy1 - sx1 * sy0)) / den,
  ];
  const [a, c, e] = solve(d0[0], d1[0], d2[0]);
  const [b, d, f] = solve(d0[1], d1[1], d2[1]);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.lineTo(e2[0], e2[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  // chỉ vẽ phần ảnh nguồn quanh tam giác cho nhanh
  const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)) - 2);
  const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)) - 2);
  const maxX = Math.min(img.width, Math.ceil(Math.max(sx0, sx1, sx2)) + 2);
  const maxY = Math.min(img.height, Math.ceil(Math.max(sy0, sy1, sy2)) + 2);
  ctx.drawImage(img, minX, minY, maxX - minX, maxY - minY, minX, minY, maxX - minX, maxY - minY);
  ctx.restore();
}

// nhiễu mượt 1 chiều (value noise) cho vân gỗ
function noise1(R, n = 512) {
  const t = Float32Array.from({ length: n }, () => R());
  return (x) => {
    const i = Math.floor(x), f = x - i, a = t[((i % n) + n) % n], b = t[(((i + 1) % n) + n) % n];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}

function background(kind, W, H, R) {
  const w = Math.round(W / 4), h = Math.round(H / 4);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const id = ctx.createImageData(w, h);
  const d = id.data;
  const nA = noise1(R), nB = noise1(R), nC = noise1(R), nD = noise1(R);
  const plank = Math.round(h / (2.2 + R() * 1.6));
  const tone = 0.85 + R() * 0.3;
  for (let y = 0; y < h; y++) {
    const p = Math.floor(y / plank);
    const pShade = (nD(p * 3.7) - 0.5) * 0.18;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = R() - 0.5;
      let r, g, b;
      if (kind === "wood") {
        // vân chạy dọc theo tấm gỗ, uốn lượn chậm, dày mỏng không đều
        const warp = (nA(x * 0.004 + p * 11) - 0.5) * 18 + (nB(x * 0.02 + p * 5) - 0.5) * 3;
        const yy = y + warp;
        const fine = nC(yy * 0.9 + p * 40);
        const broad = nB(yy * 0.12 + p * 17);
        const k = tone * (0.74 + broad * 0.16 + fine * 0.1 + pShade + n * 0.035) - (y % plank < 1 ? 0.3 : 0);
        r = 158 * k + 22; g = 104 * k + 10; b = 62 * k + 4;
      } else if (kind === "dark") {
        const k = 0.9 + n * 0.18 + (nA(x * 0.05) - 0.5) * 0.04 + (nB(y * 0.05) - 0.5) * 0.04;
        r = 52 * k; g = 52 * k; b = 56 * k;
      } else { // bàn sáng
        const k = 0.97 + n * 0.05 + (nA(x * 0.01) - 0.5) * 0.02;
        r = 214 * k; g = 210 * k; b = 202 * k;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

function noiseTile(R, amount) {
  const c = document.createElement("canvas");
  c.width = c.height = 192;
  const ctx = c.getContext("2d");
  const id = ctx.createImageData(192, 192);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = R() < 0.5 ? 0 : 255;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
    id.data[i + 3] = R() * amount;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

/**
 * page: canvas trang đã điền. opt: { seed, intensity (0..1.5), bg: wood|desk|dark|none, size: [W,H] }
 */
export function makePhoto(page, opt = {}) {
  if (opt.bg === "none") return page;
  const R = rng(opt.seed ?? (Math.random() * 1e9) | 0);
  const I = opt.intensity ?? 1;
  const [W, H] = opt.size || [2268, 3024];
  const out = document.createElement("canvas");
  out.width = W; out.height = H;
  const ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. nền
  ctx.drawImage(background(opt.bg || "wood", W, H, R), 0, 0, W, H);

  // 2. vị trí tờ giấy (tứ giác)
  const aspect = page.width / page.height;
  const ph = H * (0.84 + R() * 0.05);
  const pw = ph * aspect;
  const cx = W / 2 + (R() - 0.5) * W * 0.03 * I;
  const cy = H / 2 + (R() - 0.5) * H * 0.02 * I;
  const ang = ((R() - 0.5) * 3.2 * I * Math.PI) / 180;
  const tilt = (0.015 + R() * 0.035) * I * (R() < 0.8 ? 1 : -1); // mép trên hẹp hơn
  const side = (R() - 0.5) * 0.03 * I;
  const base = [
    [-pw / 2 * (1 - tilt) , -ph / 2],
    [pw / 2 * (1 - tilt), -ph / 2 * (1 + side)],
    [pw / 2 * (1 + tilt * 0.3), ph / 2 * (1 + side)],
    [-pw / 2 * (1 + tilt * 0.3), ph / 2],
  ];
  const quad = base.map(([x, y]) => {
    const jx = (R() - 0.5) * W * 0.008 * I, jy = (R() - 0.5) * H * 0.006 * I;
    return [cx + x * Math.cos(ang) - y * Math.sin(ang) + jx, cy + x * Math.sin(ang) + y * Math.cos(ang) + jy];
  });
  const map = squareToQuad(quad);
  const bulge = (R() * 0.006 + 0.002) * I * W;
  const curl = (R() - 0.5) * 0.004 * I * H;
  const P = (u, v) => {
    const [x, y] = map(u, v);
    // giấy hơi phồng ở giữa, cong nhẹ theo chiều dọc
    return [x + Math.sin(Math.PI * v) * bulge * (u - 0.5) * 0.6, y + Math.sin(Math.PI * u) * curl];
  };

  // 3. bóng đổ của tờ giấy
  const edge = [];
  const N = 24;
  for (let k = 0; k <= N; k++) edge.push(P(k / N, 0));
  for (let k = 0; k <= N; k++) edge.push(P(1, k / N));
  for (let k = N; k >= 0; k--) edge.push(P(k / N, 1));
  for (let k = N; k >= 0; k--) edge.push(P(0, k / N));
  const path = () => {
    ctx.beginPath();
    edge.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${0.35 + 0.2 * I})`;
  ctx.shadowBlur = W * 0.018;
  ctx.shadowOffsetX = W * 0.006 * (R() - 0.3);
  ctx.shadowOffsetY = H * 0.006;
  ctx.fillStyle = "#f4f2ec";
  path(); ctx.fill();
  ctx.restore();

  // 4. dán trang lên tứ giác bằng lưới tam giác
  const scale = Math.min(1, (ph * 1.05) / page.height);
  let tex = page;
  if (scale < 0.98) {
    tex = document.createElement("canvas");
    tex.width = Math.round(page.width * scale);
    tex.height = Math.round(page.height * scale);
    const t = tex.getContext("2d");
    t.imageSmoothingQuality = "high";
    t.drawImage(page, 0, 0, tex.width, tex.height);
  }
  const GX = 10, GY = 14;
  for (let j = 0; j < GY; j++) {
    for (let i = 0; i < GX; i++) {
      const u0 = i / GX, u1 = (i + 1) / GX, v0 = j / GY, v1 = (j + 1) / GY;
      const s = (u, v) => [u * tex.width, v * tex.height];
      const a = P(u0, v0), b = P(u1, v0), c = P(u1, v1), d = P(u0, v1);
      drawTriangle(ctx, tex, s(u0, v0), s(u1, v0), s(u1, v1), a, b, c);
      drawTriangle(ctx, tex, s(u0, v0), s(u1, v1), s(u0, v1), a, c, d);
    }
  }

  // 5. màu giấy + ánh sáng trên giấy
  ctx.save();
  path(); ctx.clip();
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = `rgb(${250 - 6 * I},${246 - 9 * I},${236 - 16 * I})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // 6. ánh sáng không đều + vignette
  const la = R() * Math.PI * 2;
  const lx = W / 2 + Math.cos(la) * W * 0.6, ly = H / 2 + Math.sin(la) * H * 0.6;
  const g1 = ctx.createLinearGradient(lx, ly, W - lx, H - ly);
  g1.addColorStop(0, `rgba(255,252,240,${0.10 * I})`);
  g1.addColorStop(0.5, "rgba(0,0,0,0)");
  g1.addColorStop(1, `rgba(20,15,10,${0.22 * I})`);
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g2.addColorStop(0, "rgba(0,0,0,0)");
  g2.addColorStop(1, `rgba(0,0,0,${0.32 * I})`);
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // bóng mờ (tay/điện thoại) ở một góc
  if (R() < 0.75) {
    const sx = R() < 0.5 ? W * (0.05 + R() * 0.2) : W * (0.75 + R() * 0.2);
    const sy = H * (0.75 + R() * 0.3);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(1, 1.6);
    const g3 = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.38);
    g3.addColorStop(0, `rgba(0,0,0,${0.16 * I})`);
    g3.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g3;
    ctx.fillRect(-W, -H, W * 2, H * 2);
    ctx.restore();
  }

  // 7. hạt nhiễu cảm biến
  ctx.save();
  ctx.fillStyle = ctx.createPattern(noiseTile(R, 10 + 14 * I), "repeat");
  ctx.translate((R() * 192) | 0, (R() * 192) | 0);
  ctx.fillRect(-192, -192, W + 384, H + 384);
  ctx.restore();

  return out;
}

export function toJpeg(canvas, q = 0.86) {
  return new Promise((ok) => canvas.toBlob(ok, "image/jpeg", q));
}
