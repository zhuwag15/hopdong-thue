// Bảng ký tên bằng ngón tay / bút cảm ứng
export class SignaturePad {
  constructor(canvas, { color = "#16307a", width = 3 } = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.color = color;
    this.width = width;
    this.empty = true;
    this.resize();
    let pts = [];
    const pos = (e) => {
      const r = this.c.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (this.c.width / r.width), y: (e.clientY - r.top) * (this.c.height / r.height), t: e.timeStamp, p: e.pressure || 0.5 };
    };
    canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      pts = [pos(e)];
      this.empty = false;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pts.length) return;
      e.preventDefault();
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of list) {
        pts.push(pos(ev));
        if (pts.length >= 3) this.#seg(pts.slice(-3));
      }
    });
    const end = () => { if (pts.length === 1) this.#dot(pts[0]); pts = []; };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const keep = !this.empty ? this.c.toDataURL() : null;
    this.c.width = Math.round(r.width * dpr);
    this.c.height = Math.round(r.height * dpr);
    this.ctx.lineCap = this.ctx.lineJoin = "round";
    if (keep) { const im = new Image(); im.onload = () => this.ctx.drawImage(im, 0, 0, this.c.width, this.c.height); im.src = keep; }
  }
  #dot(p) {
    const s = this.c.width / 600;
    this.ctx.fillStyle = this.color;
    this.ctx.beginPath(); this.ctx.arc(p.x, p.y, this.width * s * 0.6, 0, 7); this.ctx.fill();
  }
  #seg([a, b, c]) {
    const s = this.c.width / 600;
    const v = Math.hypot(c.x - b.x, c.y - b.y) / Math.max(1, c.t - b.t);
    const w = Math.max(1.2, this.width * s * (1.25 - Math.min(0.7, v * 0.35 / s)));
    const ctx = this.ctx;
    ctx.strokeStyle = this.color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
    ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
    ctx.stroke();
  }
  clear() { this.ctx.clearRect(0, 0, this.c.width, this.c.height); this.empty = true; }
  /** Đặt một hình vẽ sẵn (vd chữ ký sinh từ tên) vào giữa bảng ký */
  setCanvas(src) {
    this.clear();
    if (!src) return;
    const c = this.c, ctx = this.ctx;
    const k = Math.min((c.width * 0.93) / src.width, (c.height * 0.78) / src.height);
    const w = src.width * k, h = src.height * k;
    ctx.drawImage(src, (c.width - w) / 2, (c.height - h) / 2, w, h);
    this.empty = false;
  }
  /** Cắt sát nét ký, trả về canvas nền trong suốt (hoặc null nếu chưa ký) */
  trimmed() {
    if (this.empty) return null;
    return trimCanvas(this.c);
  }
}

export function trimCanvas(src) {
  const { width: w, height: h } = src;
  const d = src.getContext("2d").getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const c = document.createElement("canvas");
  c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
  c.getContext("2d").drawImage(src, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}
