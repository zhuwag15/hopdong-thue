// Đọc dòng MRZ: hộ chiếu (TD3, 2 dòng x 44) và mặt sau CCCD (TD1, 3 dòng x 30).
// Có sửa lỗi OCR hay gặp (O/0, I/1, B/8...) dựa trên chữ số kiểm tra.

const TO_DIGIT = { O: "0", Q: "0", D: "0", U: "0", I: "1", L: "1", T: "1", Z: "2", S: "5", G: "6", B: "8" };
const TO_ALPHA = { 0: "O", 1: "I", 2: "Z", 5: "S", 6: "G", 8: "B" };
const AMBIG = { O: "0", 0: "O", I: "1", 1: "I", B: "8", 8: "B", S: "5", 5: "S", Z: "2", 2: "Z", G: "6", 6: "G", D: "0" };

function val(c) {
  if (c === "<") return 0;
  if (c >= "0" && c <= "9") return c.charCodeAt(0) - 48;
  return c.charCodeAt(0) - 55;
}
export function checkDigit(s) {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += val(s[i]) * w[i % 3];
  return String(sum % 10);
}
const num = (s) => [...s].map((c) => TO_DIGIT[c] || c).join("");
const alpha = (s) => [...s].map((c) => TO_ALPHA[c] || c).join("");
const digitOf = (c) => (c === "<" ? "0" : TO_DIGIT[c] || c);

// Thử các biến thể ký tự dễ nhầm cho tới khi khớp chữ số kiểm tra
function fixAlnum(field, check) {
  const cd = digitOf(check);
  if (checkDigit(field) === cd) return { v: field, ok: true };
  const pos = [...field].map((c, i) => (AMBIG[c] ? i : -1)).filter((i) => i >= 0).slice(0, 10);
  for (let mask = 1; mask < 1 << pos.length; mask++) {
    const arr = [...field];
    pos.forEach((p, k) => { if (mask & (1 << k)) arr[p] = AMBIG[arr[p]]; });
    const v = arr.join("");
    if (checkDigit(v) === cd) return { v, ok: true };
  }
  return { v: field, ok: false };
}
function fixNum(field, check) {
  const v = num(field);
  const cd = digitOf(check);
  if (checkDigit(v) === cd) return { v, ok: true };
  // Đúng một ký tự không phải số (OCR đọc nhầm, ví dụ 9 -> I): chữ số kiểm tra xác định được nó
  const bad = [...field].map((c, i) => (/\d/.test(c) ? -1 : i)).filter((i) => i >= 0);
  if (bad.length === 1 && /\d/.test(cd)) {
    for (let k = 0; k < 10; k++) {
      const t = v.slice(0, bad[0]) + k + v.slice(bad[0] + 1);
      if (checkDigit(t) === cd) return { v: t, ok: true, solved: true };
    }
  }
  return { v, ok: false };
}

function clean(line) {
  return line
    .toUpperCase()
    .replace(/[«‹(\[{]/g, "<")
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9<]/g, "");
}
function fit(line, n) {
  if (line.length > n) return line.slice(0, n);
  return line.padEnd(n, "<");
}

function yymmdd(s, future = false) {
  if (!/^\d{6}$/.test(s)) return "";
  const yy = +s.slice(0, 2);
  const now = new Date().getFullYear() % 100;
  const century = future ? 2000 : yy > now ? 1900 : 2000;
  return `${s.slice(4, 6)}/${s.slice(2, 4)}/${century + yy}`;
}

function nameFrom(field) {
  let f = field;
  // Cắt phần ký tự lấp đầy (OCR đôi khi đọc "<<<" thành "KKK", "CCC")
  const cut = f.search(/<<<|[<KCE]{4,}(?=[<KCE]*$)/);
  if (cut > 0) f = f.slice(0, cut);
  const [sur, ...rest] = f.split("<<");
  const tidy = (s) => (s || "").replace(/</g, " ").replace(/\s+/g, " ").trim();
  return { surname: tidy(alpha(sur)), given: tidy(alpha(rest.join(" "))) };
}

function parseTD3(l1, l2) {
  const country = alpha(l1.slice(2, 5));
  const { surname, given } = nameFrom(l1.slice(5));
  const doc = fixAlnum(l2.slice(0, 9), l2[9]);
  const nat = alpha(l2.slice(10, 13));
  const dob = fixNum(l2.slice(13, 19), l2[19]);
  const sex = l2[20];
  const exp = fixNum(l2.slice(21, 27), l2[27]);
  return {
    kind: "passport", format: "TD3", country, nationality: nat,
    surname, given,
    tenant_name: [surname, given].filter(Boolean).join(" "),
    tenant_id: doc.v.replace(/</g, ""),
    tenant_dob: yymmdd(dob.v),
    gender: sex === "F" ? "Nữ" : sex === "M" ? "Nam" : "",
    expiry: yymmdd(exp.v, true),
    checks: { number: doc.ok, dob: dob.ok, expiry: exp.ok },
    valid: doc.ok && dob.ok && exp.ok,
  };
}

function parseTD1(l1, l2, l3) {
  const country = alpha(l1.slice(2, 5));
  const doc = fixAlnum(l1.slice(5, 14), l1[14]);
  const opt1 = num(l1.slice(15, 30).replace(/<+$/, ""));
  const dob = fixNum(l2.slice(0, 6), l2[6]);
  const sex = l2[7];
  const exp = fixNum(l2.slice(8, 14), l2[14]);
  const nat = alpha(l2.slice(15, 18));
  const { surname, given } = nameFrom(l3);
  // CCCD Việt Nam: số 12 chữ số nằm trong phần dữ liệu tuỳ chọn của dòng 1
  const id12 = (opt1.match(/\d{12}/) || [])[0];
  return {
    kind: "id-mrz", format: "TD1", country, nationality: nat,
    surname, given,
    tenant_name: [surname, given].filter(Boolean).join(" "),
    tenant_id: id12 || doc.v.replace(/</g, ""),
    tenant_dob: yymmdd(dob.v),
    gender: sex === "F" ? "Nữ" : sex === "M" ? "Nam" : "",
    expiry: yymmdd(exp.v, true),
    checks: { number: doc.ok, dob: dob.ok, expiry: exp.ok },
    valid: doc.ok && dob.ok && exp.ok,
    noAccents: true,
  };
}

export function parseMRZ(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map(clean)
    .filter((l) => l.length >= 26);
  let best = null;
  const consider = (r) => {
    if (!r) return;
    const score = Object.values(r.checks).filter(Boolean).length + (r.tenant_name ? 0.5 : 0);
    if (!best || score > best._score) best = { ...r, _score: score };
  };
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i], b = lines[i + 1];
    // OCR hay "nuốt" bớt dấu <<< ở cuối dòng nên chỉ cần đủ phần dữ liệu (~28 ký tự)
    if (a.length >= 28 && b.length >= 28 && /^[PV]/.test(a) && /^[A-Z0-9<]{9}[0-9OIL<]/.test(b))
      consider(parseTD3(fit(a, 44), fit(b, 44)));
  }
  for (let i = 0; i + 2 < lines.length; i++) {
    const [a, b, c] = lines.slice(i, i + 3);
    if ([a, b, c].every((l) => l.length >= 26 && l.length <= 36) && /^[IAC]/.test(a))
      consider(parseTD1(fit(a, 30), fit(b, 30), fit(c, 30)));
  }
  return best;
}
