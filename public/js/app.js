import { scanCCCDImage, scanMRZImage, openCamera, liveQR, parseCCCD, warmupOCR, toCanvas } from "./scanner.js";
import { loadAssets, loadSites, renderPage } from "./render.js";
import { makePhoto, newSession, toJpeg } from "./photo.js";
import { SignaturePad } from "./signature.js";
import { generateSignature, signatureName, ensureSignatureFonts } from "./signature-gen.js";

const $ = (id) => document.getElementById(id);
const STORE = "hdthue.settings.v1";
const SITE_STORE = "hdthue.site.v1.";        // + id cơ sở: tiền thuê, cọc, kỳ thanh toán…
const LANDLORD_SIG = "hdthue.landlordSig.v1."; // + id cơ sở
const LAST_SITE = "hdthue.lastSite";
const DEFAULT_MONTHS = 24;
let kind = "cccd";
let outputs = [];
let site = null;       // { id, name, ready }
let sites = [];
let assetsP = Promise.reject(new Error("Chưa chọn cơ sở"));
assetsP.catch(() => {});

// ---------- tiện ích ----------
const pad2 = (n) => String(n).padStart(2, "0");
const toISO = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const vnDate = (iso) => { if (!iso) return ""; const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
const money = (s) => { const d = String(s).replace(/\D/g, ""); return d ? Number(d).toLocaleString("vi-VN").replace(/,/g, ".") : ""; };
function status(msg, cls = "") { const el = $("scanStatus"); el.textContent = msg; el.className = "status " + cls; }
function slug(s) { return (s || "khach").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, ""); }

function addMonths(iso, n) {
  const d = fromISO(iso);
  const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}

// ---------- lưu cài đặt (chung + riêng từng cơ sở) ----------
function readFields(sel) {
  const s = {};
  document.querySelectorAll(sel).forEach((el) => (s[el.id] = el.type === "checkbox" ? el.checked : el.value));
  return s;
}
// keepDefault: ô chưa lưu thì giữ giá trị mặc định (cài đặt chung); false = xoá trống (đổi cơ sở)
function writeFields(sel, s, keepDefault = true) {
  document.querySelectorAll(sel).forEach((el) => {
    const v = s[el.id];
    if (v === undefined && keepDefault) return;
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = v ?? "";
    if (el.tagName === "SELECT" && el.selectedIndex < 0) el.selectedIndex = 0;
  });
}
function saveSettings() {
  try {
    localStorage.setItem(STORE, JSON.stringify(readFields("[data-keep]")));
    if (site) localStorage.setItem(SITE_STORE + site.id, JSON.stringify(readFields("[data-site]")));
  } catch {}
}
function loadSettings() {
  try { writeFields("[data-keep]", JSON.parse(localStorage.getItem(STORE) || "{}")); } catch {}
}
function loadSiteSettings() {
  try { writeFields("[data-site]", JSON.parse(localStorage.getItem(SITE_STORE + site.id) || "{}"), false); } catch {}
}

// ---------- email tự tạo ----------
// Ghép từ họ tên (không dấu) + ngày sinh theo một kiểu ngẫu nhiên, ví dụ
// tranthimyduyen1508@gmail.com, duyen.tran95@gmail.com, myduyen150895@yahoo.com
let emailAuto = true; // còn tự cập nhật cho tới khi người dùng tự gõ email
function plain(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
}
function makeEmail(name, dob) {
  const w = plain(name);
  if (!w.length) return "";
  const r = (n) => Math.floor(Math.random() * n);
  const pick = (a) => a[r(a.length)];
  const [d = "", m = "", y = ""] = (dob.match(/\d+/g) || []);
  const dd = d.padStart(2, "0"), mm = m.padStart(2, "0"), yyyy = y, yy = y.slice(-2);
  const last = w[w.length - 1], first = w[0], mid = w.slice(1, -1);
  const initials = w.slice(0, -1).map((x) => x[0]).join("");
  const names = [w.join(""), last + first, first + last, last + "." + first, (mid.at(-1) || "") + last,
    last + initials, initials + last, last + "_" + first, w.join(".")]
    .filter((x) => x.length > 2 && !(first === last && /^(\w+)[._]?\1$/.test(x))); // tránh "nguyen_nguyen"
  const nums = [dd + mm, yyyy, yy, dd + mm + yy, dd + mm + yyyy, mm + yy, dd + yy, ""].filter((x) => x !== undefined);
  const dom = Math.random() < 0.82 ? "gmail.com" : pick(["yahoo.com", "icloud.com", "outlook.com", "hotmail.com"]);
  return `${pick(names)}${pick(nums)}@${dom}`.replace(/\.{2,}/g, ".");
}
function refreshEmail(force = false) {
  if (!force && !emailAuto) return;
  $("tenant_email").value = makeEmail($("tenant_name").value, $("tenant_dob").value);
  if (force) emailAuto = true;
}
$("tenant_email").addEventListener("input", () => (emailAuto = !$("tenant_email").value));
$("btnEmail").addEventListener("click", () => refreshEmail(true));
["tenant_name", "tenant_dob"].forEach((id) => $(id).addEventListener("change", () => refreshEmail()));

// ---------- form ----------
function fillTenant(d) {
  if (d.gender) d.tenant_gender = /n[ữu]/i.test(d.gender) ? "Nữ" : "Nam";
  for (const k of ["tenant_name", "tenant_dob", "tenant_id", "tenant_address", "tenant_gender"]) {
    if (d[k]) { $(k).value = d[k]; $(k).classList.add("filled"); }
  }
  signNameTouched = false;
  syncSignName(true);
  clearTimeout(signTimer);
  drawGeneratedSignature({ newSeed: true });
  refreshEmail();
}
function setToday() {
  const t = toISO(new Date());
  $("sign_date").value = t;
  if (!$("term_from").value) $("term_from").value = t;
  updateEnd();
}
function updateEnd() {
  const n = parseInt($("term_months").value, 10);
  if ($("term_from").value && n > 0) $("term_to").value = addMonths($("term_from").value, n);
}
$("term_months").addEventListener("input", updateEnd);
$("term_from").addEventListener("change", updateEnd);
document.querySelectorAll(".money").forEach((el) => el.addEventListener("input", () => { el.value = money(el.value); }));
document.querySelectorAll("[data-keep],[data-site]").forEach((el) => el.addEventListener("change", saveSettings));
document.querySelectorAll("input,textarea").forEach((el) => el.addEventListener("input", () => el.classList.remove("filled")));
function syncFillMode() {
  document.querySelectorAll(".handOnly").forEach((el) => (el.style.visibility = $("fillMode").value === "hand" ? "" : "hidden"));
}
$("fillMode").addEventListener("change", syncFillMode);
$("inkColor").addEventListener("change", () => { if (currentSignName()) drawGeneratedSignature({ newSeed: false }); });
$("intensity").addEventListener("input", () => ($("intensityOut").textContent = $("intensity").value + "%"));

$("btnReset").addEventListener("click", () => {
  if (!confirm("Xoá thông tin khách hiện tại?")) return;
  ["tenant_name", "tenant_dob", "tenant_id", "tenant_address", "tenant_email", "tenant_gender", "term_from", "term_to"].forEach((k) => { $(k).value = ""; $(k).classList.remove("filled"); });
  $("term_months").value = DEFAULT_MONTHS;
  clearTimeout(signTimer);
  signNameTouched = false;
  signSeed = 0;
  $("sign_name").value = "";
  signCanvas = null;
  drawSignPreview();
  emailAuto = true;
  $("results").innerHTML = ""; $("resultActions").hidden = true; $("btnAgain").hidden = true;
  outputs = [];
  setToday(); status("");
  window.scrollTo({ top: 0, behavior: "smooth" });
});

// ---------- chọn loại giấy tờ ----------
document.querySelectorAll(".seg button").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".seg button").forEach((x) => x.classList.toggle("on", x === b));
    kind = b.dataset.kind;
    $("scanHint").textContent = kind === "cccd"
      ? "Đưa mã QR ở góc trên bên phải mặt trước CCCD vào khung."
      : "Chụp trang có ảnh của hộ chiếu, rõ 2 dòng chữ <<< ở cuối trang. Cũng đọc được mặt sau CCCD (3 dòng).";
    if (kind === "passport") warmupOCR();
  }));

function applyResult(res) {
  if (res.error) { status(res.error, "err"); return false; }
  const d = res.data;
  fillTenant(d);
  let msg = d.kind === "cccd" ? "Đã đọc CCCD. Kiểm tra lại thông tin bên dưới." : "Đã đọc MRZ. Kiểm tra lại thông tin bên dưới.";
  if (d.kind !== "cccd" && !d.valid) msg = "Đọc được một phần, có ô chưa khớp mã kiểm tra — hãy soát lại số giấy tờ và ngày sinh.";
  if (d.noAccents) msg += " Tên từ MRZ không có dấu, nên sửa lại cho đúng.";
  if (d.kind !== "cccd" && !$("tenant_address").value && d.nationality) $("tenant_address").placeholder = `Quốc tịch: ${d.nationality} — nhập địa chỉ`;
  status(msg, d.valid === false ? "err" : "ok");
  navigator.vibrate?.(60);
  return true;
}

// ---------- quét từ ảnh ----------
$("fileScan").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  status("Đang đọc ảnh…");
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" }).catch(() => createImageBitmap(f));
    const res = kind === "cccd" ? await scanCCCDImage(bmp) : await scanMRZImage(bmp, null, (m) => status(m));
    applyResult(res);
  } catch (err) {
    console.error(err);
    status("Lỗi đọc ảnh: " + err.message, "err");
  }
});

// ---------- quét trực tiếp ----------
let stopCam = null, stopLoop = null;
function closeCam() {
  stopLoop?.(); stopCam?.();
  stopLoop = stopCam = null;
  $("cam").hidden = true;
}
$("btnCamClose").addEventListener("click", closeCam);

// vị trí khung hướng dẫn trên màn hình -> toạ độ tỉ lệ trong khung hình video (object-fit: cover)
function guideRegion() {
  const v = $("video"), box = $("guideBox").getBoundingClientRect(), vr = v.getBoundingClientRect();
  const k = Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight);
  const offX = (vr.width - v.videoWidth * k) / 2, offY = (vr.height - v.videoHeight * k) / 2;
  const x = (box.left - vr.left - offX) / k / v.videoWidth, y = (box.top - vr.top - offY) / k / v.videoHeight;
  const w = box.width / k / v.videoWidth, h = box.height / k / v.videoHeight;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  return { x: clamp(x), y: clamp(y), w: Math.min(w, 1 - clamp(x)), h: Math.min(h, 1 - clamp(y)) };
}

$("btnLive").addEventListener("click", async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    status("Trình duyệt không mở được camera (cần HTTPS). Dùng nút “Chụp / chọn ảnh”.", "err");
    return;
  }
  $("cam").hidden = false;
  $("guideBox").className = "box " + (kind === "cccd" ? "qr" : "mrz");
  $("btnSnap").hidden = kind === "cccd";
  $("camMsg").textContent = "Đang mở camera…";
  try {
    stopCam = await openCamera($("video"));
  } catch (err) {
    closeCam();
    status("Không mở được camera: " + err.message + ". Dùng nút “Chụp / chọn ảnh”.", "err");
    return;
  }
  if (kind === "cccd") {
    $("camMsg").textContent = "Đưa mã QR vào khung, giữ yên ~10–15 cm";
    stopLoop = liveQR($("video"), (raw) => {
      const d = parseCCCD(raw);
      closeCam();
      applyResult(d ? { data: d } : { error: "Mã QR không phải CCCD." });
    });
  } else {
    $("camMsg").textContent = "Đặt trang hộ chiếu vừa khung, dòng <<< nằm trong vạch vàng, rồi bấm chụp";
  }
});

$("btnSnap").addEventListener("click", async () => {
  const v = $("video");
  if (!v.videoWidth) return;
  const g = guideRegion();
  const frame = toCanvas(v);
  closeCam();
  status("Đang đọc MRZ…");
  const band = { x: g.x, y: g.y + g.h * 0.62, w: g.w, h: g.h * 0.38 };
  const regions = [band, { x: g.x, y: g.y + g.h * 0.45, w: g.w, h: g.h * 0.55 }, g, { x: 0, y: 0, w: 1, h: 1 }];
  try { applyResult(await scanMRZImage(frame, regions, (m) => status(m))); }
  catch (err) { console.error(err); status("Lỗi OCR: " + err.message, "err"); }
});

// ---------- chữ ký bên thuê: tự sinh từ tên, không ký tay ----------
let signCanvas = null; // canvas chữ ký đã cắt sát nét (dùng để đưa vào giấy tờ)
let padLandlord = null;
const sigPreview = $("sigPreview");

function drawSignPreview() {
  const c = sigPreview;
  if (!c) return;
  const r = c.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const W = Math.max(1, Math.round((r.width || 300) * dpr));
  const H = Math.max(1, Math.round((r.height || 150) * dpr));
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, W, H);
  if (!signCanvas) return;
  const k = Math.min((W * 0.93) / signCanvas.width, (H * 0.82) / signCanvas.height);
  const w = signCanvas.width * k, h = signCanvas.height * k;
  ctx.drawImage(signCanvas, (W - w) / 2, (H - h) / 2, w, h);
}

// ---------- chữ ký tự vẽ từ tên (tên lót + tên, bỏ dấu, viết liền) ----------
let signSeed = 0;
let signNameTouched = false;
let signTimer = 0;

function currentSignName() {
  return ($("sign_name").value || signatureName($("tenant_name").value) || "").trim();
}
function syncSignName(force = false) {
  if (!force && signNameTouched) return;
  const d = signatureName($("tenant_name").value);
  if ($("sign_name").value !== d) $("sign_name").value = d;
}
async function drawGeneratedSignature({ newSeed = true } = {}) {
  const name = currentSignName();
  if (!name) { signCanvas = null; drawSignPreview(); return false; }
  await ensureSignatureFonts();
  if (newSeed || !signSeed) signSeed = Math.floor(Math.random() * 0x7fffffff) || 1;
  const c = generateSignature(name, { style: $("sign_style").value, inkColor: $("inkColor").value, seed: signSeed });
  if (!c) return false;
  signCanvas = c;
  drawSignPreview();
  return true;
}
function scheduleAutoSign() {
  clearTimeout(signTimer);
  if (!currentSignName()) { signCanvas = null; drawSignPreview(); return; }
  signTimer = setTimeout(() => drawGeneratedSignature({ newSeed: true }), 350);
}

$("tenant_name").addEventListener("input", () => { syncSignName(); scheduleAutoSign(); });
$("sign_name").addEventListener("input", () => { signNameTouched = true; scheduleAutoSign(); });
$("sign_style").addEventListener("change", () => {
  if (currentSignName()) drawGeneratedSignature({ newSeed: true });
});
$("btnGenSign").addEventListener("click", async () => {
  if (!currentSignName()) { alert("Chưa có tên để ký. Nhập họ tên khách ở mục 2, hoặc điền ô “Tên ký”."); return; }
  await drawGeneratedSignature({ newSeed: true });
});

function loadLandlordSig() {
  if (!padLandlord || !site) return;
  padLandlord.clear();
  const saved = localStorage.getItem(LANDLORD_SIG + site.id);
  if (!saved) return;
  const im = new Image();
  im.onload = () => {
    const c = padLandlord.c, k = Math.min(c.width / im.width, c.height / im.height) * 0.9;
    padLandlord.ctx.drawImage(im, (c.width - im.width * k) / 2, (c.height - im.height * k) / 2, im.width * k, im.height * k);
    padLandlord.empty = false;
  };
  im.src = saved;
}
function showLandlord() {
  const on = $("useLandlord").checked;
  $("landlordBox").hidden = !on;
  if (on && !padLandlord) {
    padLandlord = new SignaturePad($("padLandlord"));
    $("padLandlord").addEventListener("pointerup", () => setTimeout(() => {
      if (!site) return;
      const t = padLandlord.trimmed();
      try { t ? localStorage.setItem(LANDLORD_SIG + site.id, t.toDataURL("image/png")) : localStorage.removeItem(LANDLORD_SIG + site.id); } catch {}
    }, 50));
    loadLandlordSig();
  }
}
$("useLandlord").addEventListener("change", showLandlord);
$("clrLandlord").addEventListener("click", () => { padLandlord?.clear(); if (site) localStorage.removeItem(LANDLORD_SIG + site.id); });

// ---------- giấy tờ cần xuất ----------
function selectedDocs() {
  return ["contract", "ct01"].filter((d) => $("doc_" + d).checked && site?.docs?.[d]);
}
["doc_contract", "doc_ct01"].forEach((id) => $(id).addEventListener("change", () => {
  if (site?.ready) { assetsP = Promise.all(selectedDocs().map((d) => loadAssets(site.id, d))); assetsP.catch(() => {}); }
}));

// ---------- cơ sở ----------
function selectSite(id) {
  if (site) saveSettings();
  site = sites.find((x) => x.id === id) || sites[0];
  if (!site) return;
  $("site").value = site.id;
  try { localStorage.setItem(LAST_SITE, site.id); } catch {}
  loadSiteSettings();
  showLandlord();
  loadLandlordSig();
  $("siteNote").hidden = site.ready;
  $("btnMake").disabled = !site.ready;
  for (const doc of ["contract", "ct01"]) {
    const has = !!site.docs?.[doc];
    $("doc_" + doc).disabled = !has;
    $("doc_" + doc).closest("label").classList.toggle("off", !has);
  }
  $("results").innerHTML = ""; $("resultActions").hidden = true; $("btnAgain").hidden = true;
  if (site.ready) { assetsP = Promise.all(selectedDocs().map((d) => loadAssets(site.id, d))); assetsP.catch((e) => { $("siteNote").hidden = false; $("siteNote").textContent = e.message; }); }
}
$("site").addEventListener("change", () => selectSite($("site").value));
async function initSites() {
  try { sites = await loadSites(); } catch { sites = []; }
  $("site").innerHTML = sites.map((x) => `<option value="${x.id}">${x.name}${x.ready ? "" : " (chưa có form)"}</option>`).join("");
  selectSite(localStorage.getItem(LAST_SITE) || sites.find((x) => x.ready)?.id);
}

// ---------- tạo ảnh ----------
function collect() {
  const sd = $("sign_date").value;
  const [y, m, d] = sd ? sd.split("-") : ["", "", ""];
  return {
    sign_day: d, sign_month: m, sign_year: y,
    tenant_name: $("tenant_name").value.trim(),
    tenant_dob: $("tenant_dob").value.trim(),
    tenant_id: $("tenant_id").value.trim(),
    tenant_address: $("tenant_address").value.replace(/\s+/g, " ").trim(),
    tenant_phone: "", // số điện thoại để trống trên mọi form
    tenant_email: $("tenant_email").value.trim(),
    tenant_gender: $("tenant_gender").value,
    term_months: $("term_months").value.trim(),
    term_from: vnDate($("term_from").value),
    term_to: vnDate($("term_to").value),
    rent: $("rent").value.trim(),
    deposit: $("deposit").value.trim(),
    pay_cycle: $("pay_cycle").value.trim(),
    pay_before: $("pay_before").value.trim(),
    tenant_sign: signCanvas,
    tenant_sign_name: $("tenant_name").value.trim(),
    landlord_sign: $("useLandlord").checked && padLandlord ? padLandlord.trimmed() : null,
  };
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function make() {
  let data = collect();
  if (!data.tenant_sign && currentSignName()) {
    await drawGeneratedSignature({ newSeed: true });
    data = collect();
  }
  const missing = [];
  if (!data.tenant_name) missing.push("họ tên");
  if (!data.tenant_id) missing.push("số giấy tờ");
  if (!data.tenant_sign) missing.push("chữ ký bên thuê");
  if (missing.length && !confirm(`Chưa có ${missing.join(", ")}. Vẫn tạo ảnh?`)) return;

  const btn = $("btnMake");
  btn.disabled = true;
  $("results").innerHTML = "";
  outputs.forEach((o) => URL.revokeObjectURL(o.url));
  outputs = [];
  try {
    if (!site?.ready) throw new Error("Cơ sở này chưa có form");
    const docs = selectedDocs();
    if (!docs.length) throw new Error("Chọn ít nhất một loại giấy tờ để xuất");
    const opt = { mode: $("fillMode").value, style: $("handStyle").value, inkColor: $("inkColor").value };
    const size = $("res").value.split("x").map(Number);
    const session = newSession($("bg").value); // mỗi lần xuất: mặt bàn, ánh sáng, máy ảnh khác nhau
    const stamp = toISO(new Date()).replace(/-/g, "");
    // danh sách trang cần xuất của từng giấy tờ
    const jobs = [];
    for (const doc of docs) {
      const { exportPages } = await loadAssets(site.id, doc);
      exportPages.forEach((p, k) => jobs.push({ doc, p, k, n: exportPages.length }));
    }
    for (const [idx, job] of jobs.entries()) {
      btn.textContent = `Đang tạo ảnh ${idx + 1}/${jobs.length}…`;
      await nextFrame();
      await loadAssets(site.id, job.doc);
      const page = renderPage(job.p, data, opt);
      const photo = makePhoto(page, { session, index: idx, intensity: $("intensity").value / 100, bg: $("bg").value, size });
      const blob = await toJpeg(photo, $("bg").value === "none" ? 0.9 : undefined);
      const prefix = job.doc === "ct01" ? "CT01" : "HopDong";
      const suffix = job.n > 1 ? `_trang${job.k + 1}` : "";
      const name = `${prefix}_${slug(site.name)}_${slug(data.tenant_name)}_${stamp}${suffix}.jpg`;
      const url = URL.createObjectURL(blob);
      outputs.push({ blob, name, url });
      const img = document.createElement("img");
      img.src = url; img.alt = name;
      img.addEventListener("click", () => { $("viewerImg").src = url; $("viewer").hidden = false; });
      $("results").append(img);
    }
    $("resultActions").hidden = false;
    $("btnAgain").hidden = false;
    $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    console.error(err);
    alert("Lỗi tạo ảnh: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Tạo ảnh";
  }
}
$("btnMake").addEventListener("click", make);
$("btnAgain").addEventListener("click", make);
$("viewer").addEventListener("click", () => ($("viewer").hidden = true));

$("btnShare").addEventListener("click", async () => {
  const files = outputs.map((o) => new File([o.blob], o.name, { type: "image/jpeg" }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files, title: "Hợp đồng thuê căn hộ" }); } catch {}
  } else {
    alert("Máy này không hỗ trợ chia sẻ trực tiếp. Dùng “Tải về máy”.");
  }
});
$("btnDownload").addEventListener("click", async () => {
  for (const o of outputs) {
    const a = document.createElement("a");
    a.href = o.url; a.download = o.name;
    document.body.append(a); a.click(); a.remove();
    await new Promise((r) => setTimeout(r, 400));
  }
});

// ---------- khởi động ----------
loadSettings();
syncSignName(true);
drawSignPreview();
if (currentSignName()) drawGeneratedSignature({ newSeed: true });
if (!$("term_months").value) $("term_months").value = DEFAULT_MONTHS;
setToday();
initSites();
$("intensityOut").textContent = $("intensity").value + "%";
showLandlord();
syncFillMode();
let lastW = window.innerWidth;
window.addEventListener("resize", () => {
  // chỉ vẽ lại bảng ký khi xoay màn hình (bỏ qua lúc bàn phím / thanh địa chỉ đổi chiều cao)
  if (window.innerWidth === lastW) return;
  lastW = window.innerWidth;
  drawSignPreview(); padLandlord?.resize();
});
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
