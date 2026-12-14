// Mô phỏng chữ viết tay bằng bút bi: mỗi ký tự lệch cỡ, nghiêng, chân chữ lên xuống,
// khoảng cách không đều, dòng chữ hơi dốc, mực đậm nhạt và lấm tấm như bút bi thật.

export const HAND_STYLES = {
  cursive: { family: "Dancing Script", weight: "500", scale: 1.42, slant: 0, track: -0.01, digit: 0.84 },
  print:   { family: "Pangolin",       weight: "400", scale: 1.18, slant: -0.12, track: 0.01, digit: 1 },
};
export const INKS = {
  blue:  [28, 48, 138],
  black: [28, 28, 34],
};

const graphemes = (s) => {
  s = s.normalize("NFC");
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    return [...new Intl.Segmenter("vi", { granularity: "grapheme" }).segment(s)].map((g) => g.segment);
  }
  return Array.from(s);
};
const rnd = (a, b) => a + Math.random() * (b - a);

let speckle;
function speckleTile() {
  if (speckle) return speckle;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  const id = x.createImageData(128, 128);
  for (let i = 0; i < id.data.length; i += 4) {
    const r = Math.random();
    id.data[i + 3] = r < 0.08 ? 200 : r < 0.25 ? 70 : 0; // chỗ bút bi ra mực không đều
  }
  x.putImageData(id, 0, 0);
  return (speckle = c);
}

/** Bố cục các ký tự với độ lệch ngẫu nhiên; trả về danh sách + tổng chiều rộng (px) */
function layoutGlyphs(ctx, text, px, st) {
  const font = (k) => `${st.weight} ${px * k}px "${st.family}"`;
  const items = [];
  let x = 0;
  const phase = rnd(0, 6.28), freq = rnd(0.25, 0.5);
  for (const [i, ch] of graphemes(text).entries()) {
    // số trong font viết liền cao hơn chữ thường, thu nhỏ cho cân
    const k = rnd(0.95, 1.06) * (/[0-9]/.test(ch) ? st.digit || 1 : 1);
    ctx.font = font(k);
    const w = ctx.measureText(ch).width;
    const space = ch === " ";
    items.push({
      ch, k, x,
      dy: Math.sin(phase + i * freq) * px * 0.03 + rnd(-1, 1) * px * 0.025,
      rot: rnd(-2.2, 2.2) * (Math.PI / 180),
      alpha: rnd(0.8, 0.98),
    });
    x += w * (space ? rnd(0.85, 1.25) : 1) + px * (st.track + rnd(-0.025, 0.03));
  }
  return { items, width: x, font };
}

/** Đo chiều rộng gần đúng (px) để co chữ cho vừa ô */
export function measureHand(ctx, text, px, styleKey) {
  const st = HAND_STYLES[styleKey] || HAND_STYLES.cursive;
  ctx.font = `${st.weight} ${px}px "${st.family}"`;
  const digits = (text.match(/[0-9]/g) || []).length;
  const shrink = digits ? 1 - (1 - (st.digit || 1)) * (digits / text.length) : 1;
  return ctx.measureText(text).width * shrink * (1 + st.track) * 1.02;
}

/**
 * Viết `text` lên ctx. x, baseline tính bằng px; align: left | center.
 * opt: { style: cursive|print, ink: blue|black, maxWidth (px, tuỳ chọn) }
 */
export function drawHand(ctx, text, x, baseline, px, align = "left", opt = {}) {
  text = String(text).trim();
  if (!text) return;
  const st = HAND_STYLES[opt.style] || HAND_STYLES.cursive;
  const [r, g, b] = INKS[opt.ink] || INKS.blue;
  const L = document.createElement("canvas").getContext("2d");
  const { items, width, font } = layoutGlyphs(L, text, px, st);

  // vẽ ra lớp riêng rồi mới dán (để làm hiệu ứng mực)
  const pad = Math.ceil(px * 0.8);
  const layer = document.createElement("canvas");
  layer.width = Math.ceil(width + pad * 2);
  layer.height = Math.ceil(px * 2.4);
  const c = layer.getContext("2d");
  const base = Math.round(px * 1.55);
  for (const it of items) {
    if (it.ch === " ") continue;
    c.save();
    c.translate(pad + it.x, base + it.dy);
    c.rotate(it.rot);
    if (st.slant) c.transform(1, 0, st.slant, 1, 0, 0);
    c.font = font(it.k);
    c.fillStyle = `rgba(${r},${g},${b},${it.alpha})`;
    c.fillText(it.ch, 0, 0);
    // viền mảnh làm nét dày mỏng như ấn bút
    c.strokeStyle = `rgba(${r},${g},${b},${it.alpha * 0.35})`;
    c.lineWidth = px * rnd(0.008, 0.03);
    c.strokeText(it.ch, 0, 0);
    c.restore();
  }
  // mực bút bi không đều
  c.globalCompositeOperation = "destination-out";
  c.fillStyle = c.createPattern(speckleTile(), "repeat");
  c.save();
  c.translate(rnd(0, 128), rnd(0, 128));
  c.fillRect(-128, -128, layer.width + 256, layer.height + 256);
  c.restore();

  // không bao giờ vượt quá bề rộng ô: nếu nét tay ngẫu nhiên làm chữ dài ra thì thu nhỏ cả cụm
  const k = opt.maxWidth ? Math.min(1, opt.maxWidth / width) : 1;
  const left = align === "center" ? x - (width * k) / 2 : x;
  ctx.save();
  // cả dòng hơi dốc lên/xuống (dòng dài dốc ít hơn để không chạm dòng khác)
  const slope = rnd(-1.4, 0.8) * Math.min(1, 300 / Math.max(width * k, 1)) * (Math.PI / 180);
  ctx.translate(left, baseline);
  ctx.rotate(slope);
  ctx.scale(k, k);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(layer, -pad, -base);
  ctx.restore();
  return width * k;
}
