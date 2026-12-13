#!/usr/bin/env python3
"""Dựng ảnh trang + layout.json cho từng cơ sở từ file Word của form.

Danh sách cơ sở ở tools/sites.json (id, tên, đường dẫn file .docx trong tools/forms/).
Cách dùng:
  python3 tools/build_pages.py              # dựng mọi cơ sở đã có file .docx
  python3 tools/build_pages.py ton-dan      # chỉ dựng 1 cơ sở
Cần: libreoffice (soffice), pip install pymupdf
Kết quả: public/assets/sites/<id>/page1..N.png + layout.json, và public/assets/sites.json
"""
import json, re, subprocess, sys, tempfile, pathlib
import pymupdf

DPI = 200
ROOT = pathlib.Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
SITES_OUT = ROOT / "public/assets/sites"

# Ô có dấu chấm: (key, chữ đứng ngay trước dãy chấm trên cùng dòng)
DOT_FIELDS = [
    ("sign_day",    r"lập Ngày\s*$"),
    ("sign_month",  r"Tháng\s*$"),
    ("sign_year",   r"Năm\s*$"),
    ("term_months", r"hiệu lực trong\s*$"),
    ("term_from",   r"tháng từ\s*$"),
    ("term_to",     r"đến\s*$"),
    ("rent",        r"tổng cộng là\s*$"),
    ("pay_cycle",   r"thanh toán\s*$"),
    ("pay_before",  r"Trước ngày\s*$"),
    ("deposit",     r"đặt cọc là\s*$"),
]
# Ô sau dấu ":" trong phần BÊN THUÊ
COLON_FIELDS = [
    ("tenant_name",    "Họ và Tên"),
    ("tenant_dob",     "Ngày Tháng Năm Sinh"),
    ("tenant_id",      "Số CCCD/Hộ chiếu"),
    ("tenant_address", "Địa chỉ thường trú"),
    ("tenant_phone",   "Điện thoại"),
]
PAGE_RIGHT = 584.0


def lines_of(page):
    for b in page.get_text("rawdict")["blocks"]:
        for l in b.get("lines", []):
            chars = [c for s in l["spans"] for c in s["chars"]]
            if chars:
                yield chars, l["spans"]


def build_site(site_id, docx):
    OUT_PAGES = SITES_OUT / site_id
    OUT_LAYOUT = OUT_PAGES / "layout.json"
    tmp = pathlib.Path(tempfile.mkdtemp())
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(tmp), docx],
                   check=True, capture_output=True)
    pdf = pymupdf.open(next(tmp.glob("*.pdf")))
    OUT_PAGES.mkdir(parents=True, exist_ok=True)
    for old in OUT_PAGES.glob("page*.png"):
        old.unlink()

    layout = {"pageWidthPt": pdf[0].rect.width, "pageHeightPt": pdf[0].rect.height,
              "pages": [], "fields": {}}
    for i, page in enumerate(pdf):
        name = f"page{i+1}.png"
        page.get_pixmap(dpi=DPI).save(OUT_PAGES / name)
        layout["pages"].append(f"assets/sites/{site_id}/{name}")

    f = layout["fields"]
    tenant_section = None  # (page, y) của tiêu đề "BÊN THUÊ" in đậm
    for pi, page in enumerate(pdf):
        for chars, spans in lines_of(page):
            text = "".join(c["c"] for c in chars)
            size = spans[0]["size"]
            # dãy chấm
            for m in re.finditer(r"[…\.]{3,}", text):
                before = text[:m.start()]
                a, z = chars[m.start()], chars[m.end() - 1]
                for key, pat in DOT_FIELDS:
                    if key not in f and re.search(pat, before):
                        f[key] = {"type": "dots", "page": pi,
                                  "x0": a["bbox"][0], "x1": z["bbox"][2],
                                  "top": a["bbox"][1], "bottom": a["bbox"][3],
                                  "baseline": a["origin"][1], "size": size}
                        break
            span0 = "".join(c["c"] for c in spans[0]["chars"])
            if span0.strip() == "BÊN THUÊ" and "Bold" in spans[0]["font"] and tenant_section is None:
                tenant_section = (pi, chars[0]["origin"][1])

    # Phần BÊN THUÊ (sau dấu ":")
    pi0, y0 = tenant_section
    page = pdf[pi0]
    rows = []
    for chars, spans in lines_of(page):
        text = "".join(c["c"] for c in chars)
        if chars[0]["origin"][1] > y0:
            rows.append((chars, text))
    for key, label in COLON_FIELDS:
        for chars, text in rows:
            if text.strip().startswith(label) and key not in f:
                base = chars[0]["origin"][1]
                colon = next((c for cs, _ in rows for c in cs
                              if c["c"] == ":" and abs(c["origin"][1] - base) < 2), None)
                x0 = (colon["bbox"][2] if colon else chars[-1]["bbox"][2]) + 4
                f[key] = {"type": "line", "page": pi0, "x0": x0, "x1": PAGE_RIGHT,
                          "baseline": chars[0]["origin"][1], "size": spans[0]["size"]}
                break

    # Chữ ký: dòng có "BÊN CHO THUÊ ... BÊN THUÊ" ở trang cuối
    last = pdf[-1]
    sig_labels = [s for b in last.get_text("dict")["blocks"] for l in b.get("lines", [])
                  for s in l["spans"] if s["text"].strip() in ("BÊN CHO THUÊ", "BÊN THUÊ")]
    landlord = next(s for s in sig_labels if s["text"].strip() == "BÊN CHO THUÊ")
    tenant = [s for s in sig_labels if s["text"].strip() == "BÊN THUÊ"][-1]
    name_line = next((s for b in last.get_text("dict")["blocks"] for l in b.get("lines", [])
                      for s in l["spans"] if s["bbox"][1] > landlord["bbox"][3] + 20 and s["text"].strip()), None)
    name_base = name_line["origin"][1] if name_line else landlord["bbox"][3] + 80
    for key, s in (("tenant_sign", tenant), ("landlord_sign", landlord)):
        cx = (s["bbox"][0] + s["bbox"][2]) / 2
        f[key] = {"type": "sign", "page": len(pdf) - 1, "cx": cx,
                  "top": s["bbox"][3] + 4, "bottom": name_base - 14, "width": 170}
    f["tenant_sign_name"] = {"type": "center", "page": len(pdf) - 1,
                             "cx": (tenant["bbox"][0] + tenant["bbox"][2]) / 2,
                             "baseline": name_base, "size": name_line["size"] if name_line else 12}

    missing = [k for k, _ in DOT_FIELDS + COLON_FIELDS if k not in f]
    OUT_LAYOUT.write_text(json.dumps(layout, ensure_ascii=False, indent=1))
    print(f"[{site_id}] {len(pdf)} trang, {len(f)} ô. Không tìm thấy: {missing or 'không'}")
    return missing


def main(only=None):
    sites = json.loads((TOOLS / "sites.json").read_text())
    for site in sites:
        docx = TOOLS / site["docx"]
        if (only is None or site["id"] == only) and docx.exists():
            missing = build_site(site["id"], str(docx))
            if missing:
                print("  -> Sửa DOT_FIELDS / COLON_FIELDS cho khớp câu chữ của form này, các ô trên sẽ bị bỏ trống.")
    # danh sách cơ sở cho web app (ready = đã có form)
    listing = [{"id": s["id"], "name": s["name"],
                "ready": (SITES_OUT / s["id"] / "layout.json").exists()} for s in sites]
    SITES_OUT.mkdir(parents=True, exist_ok=True)
    (ROOT / "public/assets/sites.json").write_text(json.dumps(listing, ensure_ascii=False, indent=1))
    print("Cơ sở:", ", ".join(f"{s['name']}{'' if s['ready'] else ' (chưa có form)'}" for s in listing))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
