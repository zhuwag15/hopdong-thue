// Tạo ảnh giống chụp tờ giấy bằng điện thoại. Chỉ dùng Canvas 2D (chạy trên iPhone/Android).
//
// Mỗi lần xuất = một "buổi chụp" (newSession): mặt bàn, màu ánh sáng, độ sáng, độ nhiễu được bốc
// ngẫu nhiên. Mỗi trang trong buổi đó lại có góc chụp, độ nghiêng, khoảng cách, bóng tay, độ cong
// giấy, vùng mờ… riêng. Nên không có 2 ảnh nào giống nhau, kể cả xuất lại cùng một khách.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randomSeed = () => {
  try { return crypto.getRandomValues(new Uint32Array(1))[0]; } catch { return (Math.random() * 4294967296) >>> 0; }
};
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (R, arr) => arr[Math.floor(R() * arr.length)];
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

// ---------------------------------------------------------------- buổi chụp
const SURFACES = ["wood", "wood", "wood", "desk", "stone", "dark", "fabric"];

/** Bốc ngẫu nhiên điều kiện chung cho một lần xuất. bg: random|wood|desk|stone|dark|fabric|none */
export function newSession(bg = "random") {
  const seed = randomSeed();
  const R = rng(seed);
  const surface = bg === "random" || !bg ? pick(R, SURFACES) : bg;
  // nhiệt độ màu: đèn vàng trong nhà … ánh sáng ban ngày hơi xanh
  const warmth = R() < 0.65 ? lerp(0.15, 1, R()) : -lerp(0.1, 0.7, R());
  return {
    seed, surface,
    woodTone: R(),                    // gỗ sáng … gỗ óc chó
    woodVertical: R() < 0.35,
    warmth,
    exposure: lerp(-0.07, 0.1, R()),  // hơi tối … hơi sáng
    iso: lerp(0.5, 1.4, R()),         // độ nhiễu
    softness: R(),                    // độ nét chung của máy
    jpegQ: lerp(0.8, 0.92, R()),
    lightAngle: R() * Math.PI * 2,    // hướng đèn chung của phòng
  };
}

// ---------------------------------------------------------------- hình học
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
  const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)) - 2);
  const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)) - 2);
  const maxX = Math.min(img.width, Math.ceil(Math.max(sx0, sx1, sx2)) + 2);
  const maxY = Math.min(img.height, Math.ceil(Math.max(sy0, sy1, sy2)) + 2);
  ctx.drawImage(img, minX, minY, maxX - minX, maxY - minY, minX, minY, maxX - minX, maxY - minY);
  ctx.restore();
}

// ---------------------------------------------------------------- mặt bàn
function noise1(R, n = 512) {
  const t = Float32Array.from({ length: n }, () => R());
  return (x) => {
    const i = Math.floor(x), f = x - i, a = t[((i % n) + n) % n], b = t[(((i + 1) % n) + n) % n];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}

function background(S, W, H, R) {
  const vert = S.surface === "wood" && S.woodVertical;
  const w = Math.round((vert ? H : W) / 4), h = Math.round((vert ? W : H) / 4);
  const c = mk(w, h);
  const ctx = c.getContext("2d");
  const id = ctx.createImageData(w, h);
  const d = id.data;
  const nA = noise1(R), nB = noise1(R), nC = noise1(R), nD = noise1(R);
  // màu gỗ: sồi sáng -> gỗ nâu -> óc chó
  const woods = [[196, 150, 104], [160, 108, 66], [104, 66, 40]];
  const t = S.woodTone * 2, i0 = Math.min(1, Math.floor(t)), tt = t - i0;
  const wc = woods[i0].map((v, k) => lerp(v, woods[i0 + 1][k], tt));
  const plank = Math.round(h / lerp(2, 4.5, R()));
  const stoneBase = lerp(150, 205, R());
  const fabric = [[60, 64, 72], [48, 58, 78], [88, 70, 62], [70, 74, 66]][Math.floor(R() * 4)];
  const desk = lerp(200, 232, R());
  for (let y = 0; y < h; y++) {
    const p = Math.floor(y / plank);
    const pShade = (nD(p * 3.7) - 0.5) * 0.2;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = R() - 0.5;
      let r, g, b;
      if (S.surface === "wood") {
        const warp = (nA(x * 0.004 + p * 11) - 0.5) * 18 + (nB(x * 0.02 + p * 5) - 0.5) * 3;
        const yy = y + warp;
        const k = 0.78 + nB(yy * 0.12 + p * 17) * 0.16 + nC(yy * 0.9 + p * 40) * 0.1 + pShade + n * 0.035 - (y % plank < 1 ? 0.3 : 0);
        r = wc[0] * k; g = wc[1] * k; b = wc[2] * k;
      } else if (S.surface === "stone") {
        const sp = R();
        const k = 1 + n * 0.12 + (nA(x * 0.03 + y * 0.01) - 0.5) * 0.12;
        r = g = b = stoneBase * k;
        if (sp < 0.025) { r *= 0.45; g *= 0.45; b *= 0.48; }
        else if (sp < 0.04) { r *= 1.15; g *= 1.1; b *= 1.05; }
        else if (sp < 0.05) { r *= 0.8; g *= 0.68; b *= 0.6; }
      } else if (S.surface === "dark") {
        const k = 0.9 + n * 0.16 + (nA(x * 0.05) - 0.5) * 0.04 + (nB(y * 0.05) - 0.5) * 0.04;
        r = 46 * k; g = 46 * k; b = 50 * k;
      } else if (S.surface === "fabric") {
        const weave = Math.sin(x * 2.2) * Math.sin(y * 2.2) * 0.06;
        const k = 0.92 + weave + n * 0.1 + (nA(x * 0.01 + y * 0.004) - 0.5) * 0.14;
        r = fabric[0] * k; g = fabric[1] * k; b = fabric[2] * k;
      } else { // bàn trắng / sáng
        const k = 0.98 + n * 0.04 + (nA(x * 0.01) - 0.5) * 0.02;
        r = desk * k; g = desk * 0.985 * k; b = desk * 0.955 * k;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(id, 0, 0);
  if (!vert) return c;
  const r = mk(h, w);
  const rc = r.getContext("2d");
  rc.translate(h, 0); rc.rotate(Math.PI / 2); rc.drawImage(c, 0, 0);
  return r;
}

// ---------------------------------------------------------------- hiệu ứng ảnh
function noiseTile(R, amount, chroma) {
  const c = mk(256, 256);
  const ctx = c.getContext("2d");
  const id = ctx.createImageData(256, 256);
  for (let i = 0; i < id.data.length; i += 4) {
    if (chroma) { id.data[i] = R() * 255; id.data[i + 1] = R() * 255; id.data[i + 2] = R() * 255; }
    else id.data[i] = id.data[i + 1] = id.data[i + 2] = R() < 0.5 ? 0 : 255;
    id.data[i + 3] = R() * amount;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

// làm mờ bằng thu nhỏ rồi phóng to (chạy được cả trên Safari cũ)
function blurred(src, k) {
  const s = mk(src.width * k, src.height * k);
  const sc = s.getContext("2d");
  sc.imageSmoothingQuality = "high";
  sc.drawImage(src, 0, 0, s.width, s.height);
  const out = mk(src.width, src.height);
  const oc = out.getContext("2d");
  oc.imageSmoothingQuality = "high";
  oc.drawImage(s, 0, 0, out.width, out.height);
  return out;
}

/**
 * page: canvas trang đã điền.
 * opt: { session (newSession), index (số trang), intensity 0..1.5, size [W,H], bg }
 */
export function makePhoto(page, opt = {}) {
  if (opt.bg === "none") return page;
  const S = opt.session || newSession(opt.bg);
  const R = rng((S.seed ^ Math.imul((opt.index ?? 0) + 1, 0x9e3779b1)) >>> 0);
  const I = opt.intensity ?? 1;
  const [W, H] = opt.size || [2268, 3024];
  const out = mk(W, H);
  const ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. mặt bàn (mỗi trang xê dịch một chút như đặt lại giấy, chụp lại)
  const bgC = background(S, W * 1.15, H * 1.15, rng(S.seed));
  ctx.drawImage(bgC, -R() * W * 0.15, -R() * H * 0.15, W * 1.15, H * 1.15);

  // 2. vị trí, khoảng cách, góc chụp của trang này
  const aspect = page.width / page.height;
  const fill = lerp(0.76, 0.93, R());                 // đứng gần / xa
  const ph = H * fill, pw = ph * aspect;
  const room = (1 - fill) / 2;
  const cx = W / 2 + (R() - 0.5) * W * Math.min(0.06, room * 0.9) * 2 * I;
  const cy = H / 2 + (R() - 0.5) * H * room * 1.2 * I;
  const ang = ((R() - 0.5) * 2 * lerp(0.6, 4.2, R()) * I * Math.PI) / 180;
  // nghiêng máy theo chiều dọc (mép trên xa hơn) và chiều ngang
  const tiltV = lerp(0.005, 0.07, R()) * I * (R() < 0.78 ? 1 : -1);
  const tiltH = (R() - 0.5) * 0.06 * I;
  const base = [
    [-pw / 2 * (1 - tiltV), -ph / 2 * (1 - tiltH)],
    [pw / 2 * (1 - tiltV), -ph / 2 * (1 + tiltH)],
    [pw / 2 * (1 + tiltV * 0.35), ph / 2 * (1 + tiltH)],
    [-pw / 2 * (1 + tiltV * 0.35), ph / 2 * (1 - tiltH)],
  ];
  const quad = base.map(([x, y]) => {
    const jx = (R() - 0.5) * W * 0.012 * I, jy = (R() - 0.5) * H * 0.008 * I;
    return [cx + x * Math.cos(ang) - y * Math.sin(ang) + jx, cy + x * Math.sin(ang) + y * Math.cos(ang) + jy];
  });
  const map = squareToQuad(quad);

  // giấy cong: phồng giữa, uốn dọc, đôi khi vênh một góc
  const bulge = lerp(0.001, 0.009, R()) * I * W;
  const curl = (R() - 0.5) * 0.008 * I * H;
  const wave = R() < 0.4 ? lerp(0.001, 0.004, R()) * I * H : 0;
  const lift = R() < 0.55 ? { u: R() < 0.5 ? 0 : 1, v: R() < 0.5 ? 0 : 1, amt: lerp(0.008, 0.025, R()) * I * W } : null;
  // méo ống kính nhẹ (thùng)
  const barrel = lerp(0.005, 0.02, R()) * I;
  const lens = ([x, y]) => {
    const nx = (x - W / 2) / (W / 2), ny = (y - H / 2) / (W / 2), r2 = nx * nx + ny * ny;
    const k = 1 - barrel * r2;
    return [W / 2 + nx * k * (W / 2), H / 2 + ny * k * (W / 2)];
  };
  const P0 = (u, v) => {
    const [x, y] = map(u, v);
    return lens([x + Math.sin(Math.PI * v) * bulge * (u - 0.5) * 0.6, y + Math.sin(Math.PI * u) * curl + Math.sin(Math.PI * 2 * u) * wave * Math.sin(Math.PI * v)]);
  };
  const P = (u, v) => {
    const p = P0(u, v);
    if (!lift) return p;
    const dist = Math.hypot(u - lift.u, (v - lift.v) * 1.3);
    const k = Math.max(0, 1 - dist / 0.3) ** 2;
    if (!k) return p;
    // góc vênh nhô lên về phía máy: lệch ra ngoài + lên trên
    return [p[0] + (lift.u ? 1 : -1) * lift.amt * 0.5 * k, p[1] - lift.amt * k];
  };

  const edgeOf = (F) => {
    const e = [], N = 28;
    for (let k = 0; k <= N; k++) e.push(F(k / N, 0));
    for (let k = 0; k <= N; k++) e.push(F(1, k / N));
    for (let k = N; k >= 0; k--) e.push(F(k / N, 1));
    for (let k = N; k >= 0; k--) e.push(F(0, k / N));
    return e;
  };
  const path = (e) => {
    ctx.beginPath();
    e.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const edge = edgeOf(P), edge0 = edgeOf(P0);

  // 3. bóng đổ của tờ giấy (ngược hướng đèn); góc vênh có bóng rộng hơn
  const la = S.lightAngle + (R() - 0.5) * 0.6;
  const sdx = -Math.cos(la), sdy = -Math.sin(la);
  ctx.save();
  ctx.shadowColor = `rgba(0,0,0,${lerp(0.25, 0.55, R()) * Math.min(1, 0.5 + I * 0.5)})`;
  ctx.shadowBlur = W * lerp(0.008, 0.03, R());
  ctx.shadowOffsetX = sdx * W * lerp(0.002, 0.009, R());
  ctx.shadowOffsetY = sdy * W * lerp(0.002, 0.009, R()) + H * 0.002;
  ctx.fillStyle = "#eeece6";
  path(edge0); ctx.fill();
  if (lift) { path(edge); ctx.fill(); }
  ctx.restore();

  // 4. dán trang lên lưới tam giác
  const scale = Math.min(1, (ph * 1.05) / page.height);
  let tex = page;
  if (scale < 0.98) {
    tex = mk(page.width * scale, page.height * scale);
    const t = tex.getContext("2d");
    t.imageSmoothingQuality = "high";
    t.drawImage(page, 0, 0, tex.width, tex.height);
  }
  const GX = 12, GY = 16;
  const grid = [];
  for (let j = 0; j <= GY; j++) { grid.push([]); for (let i = 0; i <= GX; i++) grid[j].push(P(i / GX, j / GY)); }
  for (let j = 0; j < GY; j++) {
    for (let i = 0; i < GX; i++) {
      const s = (a, b) => [(a / GX) * tex.width, (b / GY) * tex.height];
      const a = grid[j][i], b = grid[j][i + 1], c = grid[j + 1][i + 1], d = grid[j + 1][i];
      drawTriangle(ctx, tex, s(i, j), s(i + 1, j), s(i + 1, j + 1), a, b, c);
      drawTriangle(ctx, tex, s(i, j), s(i + 1, j + 1), s(i, j + 1), a, c, d);
    }
  }

  // 5. trên mặt giấy: màu giấy, nếp gấp, góc vênh tối hơn, loá đèn
  ctx.save();
  path(edge); ctx.clip();
  ctx.globalCompositeOperation = "multiply";
  const paperWarm = R();
  ctx.fillStyle = `rgb(${252 - 4 * paperWarm},${249 - 8 * paperWarm},${242 - 18 * paperWarm})`;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  // nếp gấp (giấy từng gập đôi / gập ba)
  if (R() < 0.4 * Math.min(1, I)) {
    const folds = R() < 0.5 ? [0.5] : [1 / 3, 2 / 3];
    const topL = P(0, 0), topR = P(1, 0);
    for (const fv of folds) {
      const v = fv + (R() - 0.5) * 0.02;
      const a = P(0, v), b = P(1, v), a2 = P(0, v + 0.004), b2 = P(1, v + 0.004);
      ctx.lineWidth = W * 0.0012;
      ctx.strokeStyle = `rgba(0,0,0,${lerp(0.05, 0.12, R())})`;
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${lerp(0.1, 0.25, R())})`;
      ctx.beginPath(); ctx.moveTo(...a2); ctx.lineTo(...b2); ctx.stroke();
      // hai nửa giấy nhận sáng khác nhau
      ctx.fillStyle = `rgba(0,0,0,${lerp(0.01, 0.05, R())})`;
      ctx.beginPath(); ctx.moveTo(...topL); ctx.lineTo(...topR); ctx.lineTo(...b); ctx.lineTo(...a); ctx.closePath(); ctx.fill();
    }
  }
  if (lift) {
    const [lx, ly] = P(lift.u, lift.v);
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, W * 0.22);
    g.addColorStop(0, `rgba(0,0,0,${0.08 * I})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (R() < 0.35) {
    const gx = lerp(0.2, 0.8, R()) * W, gy = lerp(0.15, 0.7, R()) * H;
    ctx.save();
    ctx.translate(gx, gy); ctx.rotate(R() * Math.PI); ctx.scale(1, lerp(0.4, 0.9, R()));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, W * lerp(0.15, 0.35, R()));
    g.addColorStop(0, `rgba(255,255,250,${lerp(0.08, 0.22, R()) * I})`);
    g.addColorStop(1, "rgba(255,255,250,0)");
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = g; ctx.fillRect(-W, -H, W * 2, H * 2);
    ctx.restore();
  }
  ctx.restore();

  // 6. ánh sáng phòng: một phía sáng, một phía tối + tối 4 góc của ống kính
  const lx = W / 2 + Math.cos(la) * W * 0.7, ly = H / 2 + Math.sin(la) * H * 0.7;
  const g1 = ctx.createLinearGradient(lx, ly, W - lx, H - ly);
  g1.addColorStop(0, `rgba(255,250,235,${lerp(0.02, 0.14, R()) * I})`);
  g1.addColorStop(0.55, "rgba(0,0,0,0)");
  g1.addColorStop(1, `rgba(15,10,5,${lerp(0.06, 0.25, R()) * I})`);
  ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * lerp(0.3, 0.45, R()), W / 2, H / 2, Math.hypot(W, H) * 0.6);
  g2.addColorStop(0, "rgba(0,0,0,0)");
  g2.addColorStop(1, `rgba(0,0,0,${lerp(0.08, 0.32, R()) * I})`);
  ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);

  // bóng tay / điện thoại che đèn: hình dạng, vị trí, độ mờ thay đổi
  if (R() < 0.7) {
    const side = Math.floor(R() * 4);
    const sx = side === 1 ? W * lerp(0.85, 1.1, R()) : side === 3 ? -W * lerp(0, 0.1, R()) : W * lerp(0.1, 0.9, R());
    const sy = side === 0 ? -H * lerp(0, 0.08, R()) : side === 2 ? H * lerp(0.9, 1.1, R()) : H * lerp(0.4, 1, R());
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(R() * Math.PI);
    ctx.scale(lerp(0.6, 1.2, R()), lerp(1.2, 2.2, R()));
    const g3 = ctx.createRadialGradient(0, 0, 0, 0, 0, W * lerp(0.25, 0.45, R()));
    const a = lerp(0.08, 0.24, R()) * I;
    g3.addColorStop(0, `rgba(0,0,0,${a})`);
    g3.addColorStop(lerp(0.3, 0.6, R()), `rgba(0,0,0,${a * 0.6})`);
    g3.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g3; ctx.fillRect(-W * 2, -H * 2, W * 4, H * 4);
    ctx.restore();
  }

  // 7. độ sâu trường ảnh: phía xa máy hơi mờ (theo hướng nghiêng)
  const dof = Math.min(1, Math.abs(tiltV) * 14) * lerp(0.4, 1, R()) * I;
  if (dof > 0.08) {
    const blur = blurred(out, lerp(0.35, 0.22, Math.min(1, dof)));
    const bc = blur.getContext("2d");
    bc.globalCompositeOperation = "destination-in";
    const far = tiltV > 0 ? 0 : H;
    const gm = bc.createLinearGradient(0, far, 0, H / 2);
    gm.addColorStop(0, `rgba(0,0,0,${Math.min(1, dof)})`);
    gm.addColorStop(lerp(0.5, 0.9, R()), "rgba(0,0,0,0)");
    bc.fillStyle = gm; bc.fillRect(0, 0, W, H);
    ctx.drawImage(blur, 0, 0);
  }

  // 8. độ nét chung (máy rung nhẹ / lấy nét chưa chuẩn)
  const soft = S.softness * lerp(0.6, 1.2, R()) * I;
  if (soft > 0.25) {
    ctx.save();
    ctx.globalAlpha = Math.min(0.8, soft * 0.6);
    ctx.drawImage(blurred(out, lerp(0.75, 0.55, Math.min(1, soft))), 0, 0);
    ctx.restore();
  }

  // 9. cân bằng trắng + độ sáng của buổi chụp
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  const wv = S.warmth * I;
  ctx.fillStyle = wv >= 0
    ? `rgb(255,${Math.round(255 - 16 * wv)},${Math.round(255 - 42 * wv)})`
    : `rgb(${Math.round(255 + 30 * wv)},${Math.round(255 + 10 * wv)},255)`;
  ctx.fillRect(0, 0, W, H);
  const ex = S.exposure * I + (R() - 0.5) * 0.04;
  if (ex < 0) {
    const v = Math.round(255 * (1 + ex));
    ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(0, 0, W, H);
  } else if (ex > 0) {
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = `rgba(255,255,255,${ex})`; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();

  // 10. nhiễu cảm biến (sáng + màu)
  const iso = S.iso * lerp(0.85, 1.15, R());
  for (const [amt, chroma] of [[(8 + 14 * I) * iso, false], [(4 + 8 * I) * iso, true]]) {
    ctx.save();
    ctx.fillStyle = ctx.createPattern(noiseTile(R, amt, chroma), "repeat");
    ctx.translate((R() * 256) | 0, (R() * 256) | 0);
    ctx.fillRect(-256, -256, W + 512, H + 512);
    ctx.restore();
  }

  out.jpegQuality = S.jpegQ;
  return out;
}

export function toJpeg(canvas, q) {
  return new Promise((ok) => canvas.toBlob(ok, "image/jpeg", q ?? canvas.jpegQuality ?? 0.87));
}
