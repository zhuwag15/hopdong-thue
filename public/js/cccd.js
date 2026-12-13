// Đọc chuỗi trong mã QR của CCCD / thẻ Căn cước.
// Dạng thường gặp: số CCCD|số CMND cũ|Họ tên|ngày sinh ddmmyyyy|giới tính|địa chỉ|ngày cấp ddmmyyyy[|...]

export function fixMojibake(s) {
  // Một số máy trả về UTF-8 bị đọc thành Latin-1 (ví dụ "Nguyá»…n")
  if (!/[ÃÆá»Ä]/.test(s)) return s;
  try {
    const bytes = Uint8Array.from([...s].map((c) => c.charCodeAt(0) & 0xff));
    const out = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return out;
  } catch {
    return s;
  }
}

export function fmtDate8(d) {
  const m = String(d || "").replace(/\D/g, "");
  if (m.length !== 8) return d || "";
  return `${m.slice(0, 2)}/${m.slice(2, 4)}/${m.slice(4)}`;
}

export function parseCCCD(raw) {
  if (!raw) return null;
  const text = fixMojibake(String(raw)).normalize("NFC").trim();
  const parts = text.split("|").map((p) => p.trim());
  if (parts.length < 6) return null;
  const id = parts[0].replace(/\s/g, "");
  if (!/^\d{9,12}$/.test(id)) return null;
  return {
    kind: "cccd",
    tenant_name: parts[2] || "",
    tenant_dob: fmtDate8(parts[3]),
    gender: parts[4] || "",
    tenant_id: id,
    tenant_address: parts[5] || "",
    issued: fmtDate8(parts[6]),
    raw: text,
  };
}
