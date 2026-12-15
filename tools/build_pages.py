#!/usr/bin/env python3
"""Dựng ảnh trang + layout.json cho từng cơ sở từ file Word của form.

Danh sách cơ sở ở tools/sites.json: id, tên, và các loại giấy tờ (docs):
  contract = hợp đồng thuê, ct01 = Tờ khai thay đổi thông tin cư trú (CT01).
Cách dùng:
  python3 tools/build_pages.py              # dựng mọi cơ sở đã có file .docx
  python3 tools/build_pages.py ton-dan      # chỉ dựng 1 cơ sở
Cần: libreoffice (soffice), pip install pymupdf
Kết quả: public/assets/sites/<id>/<loại>/page1..N.png + layout.json, và public/assets/sites.json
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
    ("rent",        r"(tổng cộng|Tiền thuê[^.:]*) là\s*$"),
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


def render_pdf(docx, out_dir, url_prefix):
    tmp = pathlib.Path(tempfile.mkdtemp())
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(tmp), docx],
                   check=True, capture_output=True)
    pdf = pymupdf.open(next(tmp.glob("*.pdf")))
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("page*.png"):
        old.unlink()
    pages = []
    for i, page in enumerate(pdf):
        name = f"page{i+1}.png"
        page.get_pixmap(dpi=DPI).save(out_dir / name)
        pages.append(f"{url_prefix}/{name}")
    return pdf, pages


# ======================================================================= HỢP ĐỒNG
def detect_contract(pdf, f):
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

    # Địa chỉ dài được xuống 2 dòng, gói trong khoảng giữa dòng địa chỉ và dòng kế tiếp
    if "tenant_address" in f:
        nxt = f.get("tenant_phone")
        gap = (nxt["baseline"] - f["tenant_address"]["baseline"]) if nxt else 19
        f["tenant_address"].update({"wrap": True, "rowGap": gap})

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

    return [k for k, _ in DOT_FIELDS + COLON_FIELDS if k not in f]


# ======================================================================= TỜ KHAI CT01
def line_items(page):
    for chars, spans in lines_of(page):
        yield chars, "".join(c["c"] for c in chars), spans[0]["size"]


def after_label(page, label, start_pat=None):
    """Vị trí ngay sau `label` (kể cả dấu ':' và chỉ số chú thích phía sau) trên cùng dòng."""
    for chars, text, size in line_items(page):
        if start_pat and not re.match(start_pat, text.strip()):
            continue
        i = text.find(label)
        if i < 0:
            continue
        j = i + len(label)
        # bỏ qua "(2)", ":", khoảng trắng
        m = re.match(r"\s*(\(\d\))?\s*:?", text[j:])
        j += m.end() if m else 0
        ch = chars[min(j, len(chars) - 1)] if j < len(chars) else chars[-1]
        x = ch["bbox"][0] if j < len(chars) else chars[-1]["bbox"][2]
        return {"x": x + 3, "baseline": chars[i]["origin"][1], "size": size, "chars": chars, "text": text, "end": j}
    return None


def dot_runs(chars, text, start=0, stop=None):
    out = []
    for m in re.finditer(r"[…\.]{2,}", text[start:stop]):
        a, z = chars[start + m.start()], chars[start + m.end() - 1]
        out.append({"x0": a["bbox"][0], "x1": z["bbox"][2], "top": a["bbox"][1], "bottom": a["bbox"][3],
                    "baseline": a["origin"][1]})
    return out


def id_boxes(page, near_y):
    """Ô số định danh: các đường dọc (≥13) gần cùng độ cao với nhãn."""
    groups = {}
    for d in page.get_drawings():
        for it in d["items"]:
            pts = None
            if it[0] == "l" and abs(it[1].x - it[2].x) < 0.6:
                pts = (it[1].x, min(it[1].y, it[2].y), max(it[1].y, it[2].y))
            elif it[0] == "re" and it[1].width < 1.2:
                pts = (it[1].x0, it[1].y0, it[1].y1)
            if pts and abs((pts[1] + pts[2]) / 2 - near_y) < 14:
                key = round(pts[1] / 4)
                groups.setdefault(key, []).append(pts)
    best = max(groups.values(), key=len, default=[])
    xs = sorted({round(p[0], 1) for p in best})
    if len(xs) < 13:
        return None
    xs = xs[-13:]
    top = min(p[1] for p in best); bottom = max(p[2] for p in best)
    return {"cells": [(xs[k] + xs[k + 1]) / 2 for k in range(12)], "cellW": xs[1] - xs[0],
            "top": top, "bottom": bottom}


def detect_ct01(pdf, f):
    page = pdf[0]
    right = page.rect.width - 40
    need = []

    def line(key, src, label, start_pat=None, x1=None):
        r = after_label(page, label, start_pat)
        if not r:
            need.append(key); return None
        f[key] = {"type": "line", "src": src, "page": 0, "x0": r["x"], "x1": x1 or right,
                  "baseline": r["baseline"], "size": r["size"]}
        return r

    line("ct_name", "tenant_name", "khai sinh", r"1\.")
    g = after_label(page, "Giới tính", r"2\.")
    line("ct_dob", "tenant_dob", "năm sinh", r"2\.", x1=(g["chars"][g["text"].find("3.")]["bbox"][0] - 6) if g and "3." in g["text"] else None)
    if g:
        f["ct_gender"] = {"type": "line", "src": "tenant_gender", "page": 0, "x0": g["x"], "x1": g["x"] + 90,
                          "baseline": g["baseline"], "size": g["size"]}
    else:
        need.append("ct_gender")
    line("ct_owner_name", "tenant_name", "chủ hộ", r"7\.")

    # SĐT + email (dãy chấm)
    r = after_label(page, "liên hệ", r"5\.")
    if r:
        runs = dot_runs(r["chars"], r["text"], r["end"])
        if runs:
            f["ct_phone"] = {"type": "dots", "src": "tenant_phone", "page": 0, "size": r["size"], **runs[0]}
        email_y = r["baseline"]
        e = after_label(page, "Email", r"5\.")
        tail = dot_runs(e["chars"], e["text"], e["end"]) if e else []
        if tail and tail[-1]["x1"] - tail[-1]["x0"] > 40:
            f["ct_email"] = {"type": "dots", "src": "tenant_email", "page": 0, "size": r["size"], **tail[-1]}
        else:  # dòng chấm ngay bên dưới
            for chars, text, size in line_items(page):
                y = chars[0]["origin"][1]
                if 4 < y - email_y < 24 and re.match(r"^[\.…]{10,}", text.strip()):
                    run = dot_runs(chars, text)[0]
                    f["ct_email"] = {"type": "dots", "src": "tenant_email", "page": 0, "size": size, **run}
                    break
    for k in ("ct_phone", "ct_email"):
        if k not in f: need.append(k)

    # ô số định danh của người khai (mục 4) và của chủ hộ (mục 9)
    for key, label, pat in (("ct_id", "định danh cá nhân", r"4\."), ("ct_owner_id", "của chủ hộ", r"9\.")):
        r = after_label(page, label, pat)
        bx = id_boxes(page, r["baseline"] - 4) if r else None
        if bx:
            f[key] = {"type": "boxes", "src": "tenant_id", "page": 0, "size": 12,
                      "baseline": bx["bottom"] - (bx["bottom"] - bx["top"]) * 0.28, **bx}
        else:
            need.append(key)

    # ngày tháng năm ở cột "Ý KIẾN CỦA CHỦ SỞ HỮU" (cột 2) và "NGƯỜI KÊ KHAI" (cột 4)
    cols = []
    all_lines = list(line_items(page))
    for chars, text, size in all_lines:
        if re.search(r",\s*ngày", text) and "tháng" in text and chars[0]["origin"][1] > 400:
            cols.append((chars, text, size))
    cols.sort(key=lambda t: t[0][0]["bbox"][0])
    for ci, tag in ((1, "owner"), (3, "decl")):
        if ci >= len(cols):
            need.append(f"ct_{tag}_date"); continue
        chars, text, size = cols[ci]
        m = re.search(r"ngày([\.…]+)tháng([\.…]+)n", text)
        if not m:
            need.append(f"ct_{tag}_date"); continue
        for grp, src in ((1, "sign_day"), (2, "sign_month")):
            a, z = chars[m.start(grp)], chars[m.end(grp) - 1]
            f[f"ct_{tag}_{src}"] = {"type": "dots", "src": src, "page": 0, "size": size, "minK": 0.72,
                                    "x0": a["bbox"][0], "x1": z["bbox"][2], "top": a["bbox"][1],
                                    "bottom": a["bbox"][3], "baseline": a["origin"][1]}
        x0, y0 = chars[0]["bbox"][0], chars[0]["origin"][1]
        # năm nằm cùng dòng (form đã chỉnh cho không xuống dòng)
        my = re.search(r"năm([\.…]+)", text)
        if my:
            a, z = chars[my.start(1)], chars[my.end(1) - 1]
            # năm cuối dòng: còn khoảng trống tới mép ô nên cho rộng thêm
            f[f"ct_{tag}_sign_year"] = {"type": "dots", "src": "sign_year", "page": 0, "size": size, "minK": 0.72,
                                        "x0": a["bbox"][0], "x1": z["bbox"][2] + 8, "top": a["bbox"][1],
                                        "bottom": a["bbox"][3], "baseline": a["origin"][1]}
            continue
        # năm bị đẩy xuống dòng dưới ("m.....")
        for c2, t2, s2 in all_lines:
            if abs(c2[0]["bbox"][0] - x0) < 3 and 8 < c2[0]["origin"][1] - y0 < 20 and t2.startswith("m"):
                runs = dot_runs(c2, t2, 1)
                if runs:
                    run = runs[0]
                    f[f"ct_{tag}_sign_year"] = {"type": "dots", "src": "sign_year", "page": 0, "size": s2,
                                                **run, "x1": run["x0"] + max(28, run["x1"] - run["x0"])}
                break
        else:
            need.append(f"ct_{tag}_sign_year")

    # chữ ký + họ tên người kê khai
    lab = page.search_for("NGƯỜI KÊ KHAI")
    if lab:
        r = lab[0]
        cx = (r.x0 + r.x1) / 2 + 4
        f["ct_decl_sign"] = {"type": "sign", "src": "tenant_sign", "page": 0, "cx": cx,
                             "top": r.y1 + 6, "bottom": r.y1 + 62, "width": 120}
        f["ct_decl_name"] = {"type": "center", "src": "tenant_name", "page": 0, "cx": cx,
                             "baseline": r.y1 + 80, "size": 11, "maxWidth": 125}
    else:
        need.append("ct_decl_sign")
    return need


DETECT = {"contract": detect_contract, "ct01": detect_ct01}
# trang đưa ra ảnh: hợp đồng = mọi trang, CT01 = trang 1 (các trang sau chỉ là chú thích)
EXPORT = {"contract": None, "ct01": [0]}


def build_doc(site_id, doc, docx):
    out = SITES_OUT / site_id / doc
    pdf, pages = render_pdf(docx, out, f"assets/sites/{site_id}/{doc}")
    layout = {"doc": doc, "pageWidthPt": pdf[0].rect.width, "pageHeightPt": pdf[0].rect.height,
              "pages": pages, "exportPages": EXPORT[doc] or list(range(len(pages))), "fields": {}}
    missing = DETECT[doc](pdf, layout["fields"])
    (out / "layout.json").write_text(json.dumps(layout, ensure_ascii=False, indent=1))
    print(f"[{site_id}/{doc}] {len(pdf)} trang, {len(layout['fields'])} ô. Không tìm thấy: {missing or 'không'}")
    return missing


DOC_NAMES = {"contract": "Hợp đồng", "ct01": "Tờ khai CT01"}


def main(only=None):
    sites = json.loads((TOOLS / "sites.json").read_text())
    for site in sites:
        if only and site["id"] != only:
            continue
        for doc, rel in site.get("docs", {}).items():
            docx = TOOLS / rel
            if docx.exists():
                if build_doc(site["id"], doc, str(docx)):
                    print("  -> Một số ô không dò được, sẽ bị bỏ trống. Xem lại câu chữ của form này.")
    # danh sách cơ sở cho web app
    listing = []
    for s in sites:
        docs = {d: (SITES_OUT / s["id"] / d / "layout.json").exists() for d in DOC_NAMES}
        listing.append({"id": s["id"], "name": s["name"], "docs": docs, "ready": any(docs.values())})
    SITES_OUT.mkdir(parents=True, exist_ok=True)
    (ROOT / "public/assets/sites.json").write_text(json.dumps(listing, ensure_ascii=False, indent=1))
    for s in listing:
        have = [DOC_NAMES[d] for d, ok in s["docs"].items() if ok]
        print(f"  {s['name']}: {', '.join(have) or 'chưa có form'}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)
