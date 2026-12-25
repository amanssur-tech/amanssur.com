#!/usr/bin/env python3
"""Rebuild publication-ready CV PDFs from Safari/Quartz exports.

Fixes the Quartz export issues, verifies the result, then installs the PDFs:
  * normalizes Persian ToUnicode mappings (presentation forms -> Persian letters)
  * removes export metadata and writes the localized title/author/subject/keywords
  * sets the PDF language (`/Lang`)
  * tags the PDF structure tree so PDFKit copies/searches in logical line order
  * checks A4 proportions, pixel identity, fonts, links, images, ICC profile,
    metadata, and PDFKit selection order before replacing the installed files

Usage:
  python3 scripts/cv/fix-cv-pdf.py ~/Desktop/cv-fa.pdf
  python3 scripts/cv/fix-cv-pdf.py ~/Desktop/cv-fa.pdf ~/Desktop/cv-fa-image.pdf

  pnpm run fix:cv-pdf ~/Desktop/cv-fa.pdf
  pnpm run fix:cv-pdf ~/Desktop/cv-fa.pdf ~/Desktop/cv-fa-image.pdf

The photo and no-photo variants are detected automatically from the export.
Metadata can be overridden with --title/--author/--subject/--keywords.

Requires: python3 with PyMuPDF, exiftool, qpdf, pdfinfo, pdftoppm, swiftc
(swiftc is used to run the PDFKit verification probe; if absent the PDFKit
check is skipped with a warning).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from collections import Counter
from pathlib import Path

try:
    import pymupdf as fitz
except ImportError:
    import fitz


ROOT = Path(__file__).resolve().parents[2]

META = {
    "title": "امان‌الله منصور | سی‌وی",
    "author": "Amanullah Manssur",
    "subject": "Solutions Engineer | Enterprise SaaS, Data & Technical Pre-Sales",
    "keywords": "Solutions Engineer, Technical Pre-Sales, Enterprise SaaS, Systems Integration",
    "source": ROOT / "src/content/cv/fa-AF.md",
    "no_photo": "Amanullah_Manssur_CV_fa-AF.pdf",
    "with_photo": "Amanullah_Manssur_CV_fa-AF_with_photo.pdf",
    "persian": True,
}
LANG = "fa-AF"

BLOCK_RE = re.compile(
    r"q\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+cm\s+BT(.*?)ET\s+Q",
    re.S,
)
TM_RE = re.compile(
    r"([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+Tm"
)


def block_baseline(m) -> float:
    """Effective PDF y of the block's first text matrix after its outer cm."""
    oa, ob, oc, od, oe, of = (float(m.group(i)) for i in range(1, 7))
    tm = TM_RE.search(m.group(7))
    if not tm:
        return of
    _, _, _, _, e, f = (float(v) for v in tm.groups())
    return ob * e + od * f + of
EXIFTOOL_DELETE = [
    "-PDF:Producer=", "-PDF:Creator=", "-PDF:CreateDate=", "-PDF:ModifyDate=",
    "-PDF:Trapped=", "-XMP-x:XMPToolkit=", "-XMP-xmp:CreatorTool=",
    "-XMP-xmp:CreateDate=", "-XMP-xmp:ModifyDate=", "-XMP-xmp:MetadataDate=",
    "-XMP-xmp:Label=", "-XMP-xmp:Rating=", "-XMP-xmpMM:DocumentID=",
    "-XMP-xmpMM:InstanceID=", "-XMP-pdf:Producer=", "-XMP-pdf:Keywords=",
]


def die(msg: str) -> None:
    print(f"error: {msg}", file=sys.stderr)
    raise SystemExit(1)


def run(cmd, *, capture=False):
    p = subprocess.run(cmd, text=True, capture_output=capture)
    if p.returncode != 0:
        detail = (p.stderr or p.stdout or "").strip()
        die(f"{' '.join(str(x) for x in cmd)} failed: {detail}")
    return p


def require_bins() -> None:
    missing = [b for b in ("exiftool", "qpdf", "pdfinfo", "pdftoppm") if not shutil.which(b)]
    if missing:
        die("missing required command(s): " + ", ".join(missing))


def sha(data: bytes) -> str:
    return hashlib.md5(data).hexdigest()


def exiftool_json(path: Path) -> dict:
    p = run(["exiftool", "-j", "-G1", "-a", str(path)], capture=True)
    return json.loads(p.stdout)[0]


def icc_md5(path: Path) -> str:
    p = subprocess.run(["exiftool", "-icc_profile", "-b", str(path)], capture_output=True)
    return sha(p.stdout) if p.returncode == 0 else ""


# ---------- ToUnicode normalization ----------

def convert_dest(raw: str, persian: bool, allah_zwnj: bool) -> str:
    if raw == "\ufdf2":
        out = unicodedata.normalize("NFKC", raw)
        return ("\u200c" + out) if allah_zwnj else out
    out = unicodedata.normalize("NFKC", raw)
    if persian:
        out = out.replace("\u064a", "\u06cc").replace("\u0643", "\u06a9")
        out = out.replace("\u06c0", "\u0647\u0654")
    return out


def parse_cmap(cmap: str):
    entries = []
    for block in re.findall(r"beginbfchar(.*?)endbfchar", cmap, re.S):
        for code, dest in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", block):
            entries.append((code.lower(), dest))
    for block in re.findall(r"beginbfrange(.*?)endbfrange", cmap, re.S):
        for start, end, dest in re.findall(
            r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", block
        ):
            if start.lower() != end.lower():
                die(f"unsupported ToUnicode range {start}..{end}")
            entries.append((start.lower(), dest))
    if not entries:
        die("no ToUnicode mappings found")
    return entries


def rebuild_cmap(cmap: str, persian: bool, allah_zwnj: bool) -> str:
    cs = re.search(r"\d+\s+begincodespacerange.*?endcodespacerange", cmap, re.S)
    if not cs:
        die("ToUnicode codespacerange not found")
    fixed = []
    for code, dest in parse_cmap(cmap):
        raw = bytes.fromhex(dest).decode("utf-16-be")
        norm = convert_dest(raw, persian, allah_zwnj)
        fixed.append((code, norm.encode("utf-16-be").hex()))
    lines = [
        "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
        "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def", cs.group(0),
    ]
    for i in range(0, len(fixed), 100):
        chunk = fixed[i:i + 100]
        lines.append(f"{len(chunk)} beginbfchar")
        lines.extend(f"<{code}><{dest}>" for code, dest in chunk)
        lines.append("endbfchar")
    lines += ["endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end", ""]
    return "\n".join(lines)


def normalize_to_unicode(src: Path, dst: Path, persian: bool) -> None:
    if not persian:
        shutil.copyfile(src, dst)
        return
    doc = fitz.open(src)
    seen = set()
    changed = []
    for xref in range(1, doc.xref_length()):
        kind, val = doc.xref_get_key(xref, "ToUnicode")
        if kind != "xref":
            continue
        obj = int(val.split()[0])
        if obj in seen:
            continue
        seen.add(obj)
        old = doc.xref_stream(obj).decode("ascii")
        new = rebuild_cmap(old, persian=True, allah_zwnj=True)
        doc.update_stream(obj, new.encode("ascii"))
        changed.append(obj)
    doc.save(dst, garbage=3, deflate=True)
    doc.close()
    if not changed:
        die(f"no ToUnicode streams found in {src}")


# ---------- metadata scrub ----------

def regen_id(src: Path, dst: Path) -> None:
    raw = src.read_bytes()
    pat = re.compile(rb"/ID\s*\[\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\]")
    out = bytearray()
    pos = 0
    count = 0
    for m in pat.finditer(raw):
        w = len(m.group(1))
        fresh = lambda: os.urandom((w + 1) // 2).hex().encode()[:w]
        out += raw[pos:m.start()] + b"/ID [<" + fresh() + b"><" + fresh() + b">]"
        pos = m.end()
        count += 1
    out += raw[pos:]
    if len(out) != len(raw):
        die("/ID rewrite changed file length")
    dst.write_bytes(bytes(out))
    if not count:
        print("warning: no trailer /ID found while scrubbing", file=sys.stderr)


def scrub_metadata(src: Path, dst: Path, meta: dict, work: Path) -> None:
    p1 = work / "meta1.pdf"
    p2 = work / "meta2.pdf"
    args = [
        "exiftool", "-overwrite_original", "-q", *EXIFTOOL_DELETE,
        f"-PDF:Title={meta['title']}", f"-XMP-dc:Title={meta['title']}",
        f"-PDF:Author={meta['author']}", f"-XMP-dc:Creator={meta['author']}",
        f"-PDF:Subject={meta['subject']}", f"-XMP-dc:Description={meta['subject']}",
        f"-PDF:Keywords={meta['keywords']}", f"-XMP-dc:Subject={meta['keywords']}",
        str(p1),
    ]
    shutil.copyfile(src, p1)
    run(args)
    run(["qpdf", "--linearize", str(p1), str(p2)])
    regen_id(p2, dst)


# ---------- structure tree ----------

def tag_reading_order(src: Path, dst: Path, lang: str) -> int:
    doc = fitz.open(src)
    if doc.page_count != 1:
        die("only single-page CV exports are supported")
    page = doc[0]
    if len(page.get_contents()) != 1:
        die("expected exactly one page content stream")
    if doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")[0] != "null":
        die("input already has a structure tree; pass the raw export")
    content_xref = page.get_contents()[0]
    stream = doc.xref_stream(content_xref).decode("latin1")
    blocks = list(BLOCK_RE.finditer(stream))
    bt_count = len(re.findall(r"\bBT\b", stream))
    if not blocks or len(blocks) != bt_count:
        die(f"matched {len(blocks)} text objects but stream has {bt_count} BT operators")

    groups = []
    i = 0
    while i < len(blocks):
        y = block_baseline(blocks[i])
        j = i + 1
        while j < len(blocks) and abs(block_baseline(blocks[j]) - y) < 0.2:
            j += 1
        groups.append((blocks[i].start(), blocks[j - 1].end()))
        i = j

    out = []
    cursor = 0
    for mcid, (start, end) in enumerate(groups):
        out.append(stream[cursor:start])
        out.append(f"/P <</MCID {mcid}>> BDC\n")
        out.append(stream[start:end])
        out.append("\nEMC")
        cursor = end
    out.append(stream[cursor:])
    doc.update_stream(content_xref, "".join(out).encode("latin1"))

    doc_x = doc.get_new_xref()
    root_x = doc.get_new_xref()
    pt_x = doc.get_new_xref()
    elems = []
    for mcid in range(len(groups)):
        e = doc.get_new_xref()
        elems.append(e)
        doc.update_object(
            e, f"<< /Type /StructElem /S /P /P {doc_x} 0 R /Pg {page.xref} 0 R /K {mcid} >>"
        )
    doc.update_object(
        doc_x,
        f"<< /Type /StructElem /S /Document /P {root_x} 0 R /K ["
        + " ".join(f"{e} 0 R" for e in elems) + "] >>",
    )
    doc.xref_set_key(page.xref, "StructParents", "0")
    doc.update_object(
        pt_x, "<< /Nums [ 0 [" + " ".join(f"{e} 0 R" for e in elems) + "] ] >>"
    )
    doc.update_object(
        root_x,
        f"<< /Type /StructTreeRoot /K [ {doc_x} 0 R ] "
        f"/ParentTree {pt_x} 0 R /ParentTreeNextKey 1 >>",
    )
    doc.xref_set_key(doc.pdf_catalog(), "StructTreeRoot", f"{root_x} 0 R")
    doc.xref_set_key(doc.pdf_catalog(), "MarkInfo", "<< /Marked true >>")
    doc.xref_set_key(doc.pdf_catalog(), "Lang", f"({lang})")
    doc.save(dst, garbage=3, deflate=True)
    doc.close()
    return len(groups)


# ---------- PDFKit probe and source-order checks ----------

SWIFT_PROBE = r'''
import Foundation
import PDFKit
let args = CommandLine.arguments
guard args.count >= 2, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])),
      let page = doc.page(at: 0) else { exit(1) }
let bounds = page.bounds(for: .mediaBox)
for sel in page.selection(for: bounds)?.selectionsByLine() ?? [] {
    if let s = sel.string, !s.isEmpty {
        print(s.replacingOccurrences(of: "\n", with: " "))
    }
}
'''

def make_pdfkit_probe(work: Path):
    if not shutil.which("swiftc"):
        return None
    src = work / "probe.swift"
    exe = work / "probe"
    src.write_text(SWIFT_PROBE, encoding="utf-8")
    p = subprocess.run(["swiftc", "-O", str(src), "-o", str(exe)], capture_output=True, text=True)
    if p.returncode != 0:
        print("warning: could not compile PDFKit probe; skipping PDFKit order checks", file=sys.stderr)
        return None
    return exe


def pdfkit_lines(exe: Path, pdf: Path):
    p = run([str(exe), str(pdf)], capture=True)
    return [line for line in p.stdout.splitlines() if line.strip()]


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = text.replace("\u200c", "").replace("\u200d", "")
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = text.replace("**", "").replace("`", "")
    text = re.sub(r"[()\[\]{}.,:;«»|–—·\-]", " ", text)
    text = re.sub(r"\s+", " ", text)
    return text.casefold().strip()


def markdown_order_checks(source: Path, lines: list[str]) -> None:
    if not source.exists():
        print(f"warning: source markdown not found ({source}); skipping source order checks", file=sys.stderr)
        return
    text = source.read_text(encoding="utf-8")
    norm_lines = [norm(l) for l in lines]
    joined = " ".join(norm_lines)

    headings = re.findall(r"^#{1,3}\s+(.+)$", text, re.M)
    cursor = 0
    for raw in headings:
        needle = norm(raw)
        if not needle:
            continue
        found = next((i for i in range(cursor, len(norm_lines)) if needle in norm_lines[i]), None)
        if found is None:
            die(f"PDFKit selection is missing or misorders heading: {raw!r}")
        cursor = found

    cursor = 0
    role_heads = re.findall(
        r'<div class="role-head[^"]*">\s*<strong>(.*?)</strong>\s*<em>(.*?)</em>',
        text, re.S,
    )
    for company, date in role_heads:
        cneedle, dneedle = norm(company), norm(date)
        cidx = next((i for i in range(cursor, len(norm_lines)) if cneedle in norm_lines[i]), None)
        if cidx is None:
            die(f"PDFKit selection is missing or misorders company: {company!r}")
        didx = next((i for i in range(cidx, len(norm_lines)) if dneedle in norm_lines[i]), None)
        if didx is None:
            die(f"PDFKit selection is missing or misorders date: {date!r}")
        if didx == cidx:
            line = norm_lines[cidx]
            if line.find(cneedle) > line.find(dneedle):
                die(f"PDFKit selection returns date before company: {company!r} / {date!r}")
        cursor = didx

    # The multi-run education paragraph was the original rectangle-selection
    # failure, so verify its complete normalized sentence survives in order.
    # Contact labels are intentionally replaced by icons on the site.
    main_text = text.split("<!-- col:right -->")[0]
    for raw in re.findall(r"^\*\*(.+?):\*\*\s+(.+)$", main_text, re.M):
        expected = norm(raw[0] + ": " + raw[1])
        if expected and expected not in joined:
            die(f"PDFKit selection lost or reordered paragraph: {raw[0]!r}")


def verify(raw: Path, fixed: Path, meta: dict, lang: str, source: Path, probe):
    q = subprocess.run(["qpdf", "--check", str(fixed)], capture_output=True, text=True)
    if q.returncode != 0 or "No syntax or stream encoding errors found" not in (q.stdout + q.stderr):
        die(f"qpdf validation failed for {fixed}")

    d_raw, d_fixed = fitz.open(raw), fitz.open(fixed)
    if d_raw.page_count != 1 or d_fixed.page_count != 1:
        die("CV PDF must be a single page")
    r_raw, r_fixed = d_raw[0].rect, d_fixed[0].rect
    a4 = 210.0 / 297.0
    if abs((r_fixed.width / r_fixed.height) - a4) > 0.002:
        die(f"page is not A4-proportional: {r_fixed.width} x {r_fixed.height}")
    if (r_raw.width, r_raw.height) != (r_fixed.width, r_fixed.height):
        die("page box changed")

    if icc_md5(raw) != icc_md5(fixed):
        die("ICC colour profile changed")

    fonts_raw = sorted(f[3] for f in d_raw[0].get_fonts(full=True))
    fonts_fixed = sorted(f[3] for f in d_fixed[0].get_fonts(full=True))
    if fonts_raw != fonts_fixed:
        die("font list changed")
    links_raw = sorted(x.get("uri", "") for x in d_raw[0].get_links())
    links_fixed = sorted(x.get("uri", "") for x in d_fixed[0].get_links())
    if links_raw != links_fixed:
        die("links changed")
    if len(d_raw[0].get_images(full=True)) != len(d_fixed[0].get_images(full=True)):
        die("embedded images changed")

    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        for name, path in (("raw", raw), ("fixed", fixed)):
            run(["pdftoppm", "-f", "1", "-singlefile", "-png", "-r", "150", str(path), str(td / name)])
        if (td / "raw.png").read_bytes() != (td / "fixed.png").read_bytes():
            die("150-DPI render differs from source export")

    tags = exiftool_json(fixed)
    for key, val in (("PDF:Title", meta["title"]), ("XMP-dc:Title", meta["title"]),
                     ("PDF:Author", meta["author"]), ("XMP-dc:Creator", meta["author"]),
                     ("PDF:Subject", meta["subject"]), ("XMP-dc:Description", meta["subject"])):
        if tags.get(key) != val:
            die(f"metadata {key} mismatch: {tags.get(key)!r}")
    xmp_keywords = tags.get("XMP-dc:Subject")
    if isinstance(xmp_keywords, list):
        xmp_keywords = ", ".join(xmp_keywords)
    if xmp_keywords != meta["keywords"]:
        die(f"metadata XMP-dc:Subject mismatch: {xmp_keywords!r}")
    if tags.get("PDF:Language") != lang:
        die(f"missing/wrong PDF language: {tags.get('PDF:Language')!r}")
    if tags.get("PDF:TaggedPDF") != "Yes":
        die("output is not reported as TaggedPDF")
    for k in ("PDF:Producer", "PDF:Creator", "PDF:CreateDate", "PDF:ModifyDate",
              "XMP-x:XMPToolkit", "XMP-xmp:CreatorTool", "XMP-xmp:CreateDate",
              "XMP-xmp:ModifyDate", "XMP-xmp:MetadataDate", "XMP-pdf:Producer",
              "XMP-xmpMM:DocumentID", "XMP-xmpMM:InstanceID"):
        if tags.get(k):
            die(f"metadata not scrubbed: {k}={tags.get(k)!r}")
    blob = fixed.read_bytes().lower()
    for needle in (b"quartz", b"exiftool", b"xpmptoolkit", b"creationdate", b"moddate"):
        if needle in blob:
            die(f"export trace remains in file bytes: {needle.decode()}")

    cat = d_fixed.pdf_catalog()
    if d_fixed.xref_get_key(cat, "StructTreeRoot")[0] == "null":
        die("structure tree missing")
    if d_fixed.xref_get_key(cat, "MarkInfo")[0] == "null":
        die("MarkInfo missing")
    if d_fixed.xref_get_key(d_fixed[0].xref, "StructParents")[0] == "null":
        die("page missing /StructParents")

    if probe is not None:
        lines = pdfkit_lines(probe, fixed)
        if not lines:
            die("PDFKit returned no selectable text")
        markdown_order_checks(source, lines)
        def strip_all(s):
            s = unicodedata.normalize("NFKD", s)
            s = "".join(c for c in s if unicodedata.category(c) != "Mn")
            s = s.replace("\u200c", "").replace("\u200d", "")
            return re.sub(r"[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]", "", s)
        selected = Counter(strip_all(" ".join(lines)))
        extracted = Counter(strip_all(d_fixed[0].get_text()))
        if selected != extracted:
            missing = extracted - selected
            extra = selected - extracted
            die(f"PDFKit selection does not cover full text: missing={dict(missing)} extra={dict(extra)}")
        print(f"  PDFKit: {len(lines)} lines, text complete, headings and role lines in logical order")
    else:
        print("  PDFKit: verification skipped (swiftc unavailable)")

    print(f"  verified {fixed.name}: 1 page A4 ratio, pixel-identical, fonts/links/images/ICC preserved")
    d_raw.close()
    d_fixed.close()


def process_one(src: Path, out_name: str, out_dir: Path, meta: dict, lang: str, probe, work: Path) -> None:
    if not src.exists():
        die(f"input not found: {src}")
    out_dir.mkdir(parents=True, exist_ok=True)
    job = Path(tempfile.mkdtemp(dir=work))
    step1 = job / ("norm-" + src.name)
    step2 = job / ("scrub-" + src.name)
    fixed = job / ("fixed-" + src.name)
    normalize_to_unicode(src, step1, meta["persian"])
    scrub_metadata(step1, step2, meta, job)
    groups = tag_reading_order(step2, fixed, lang)
    print(f"tagged {src.name}: {groups} logical lines")
    verify(src, fixed, meta, lang, meta["source"], probe)
    dest = out_dir / out_name
    shutil.copyfile(fixed, dest)
    verify(src, dest, meta, lang, meta["source"], probe)


def has_photo(pdf: Path) -> bool:
    doc = fitz.open(pdf)
    try:
        if doc.page_count != 1:
            die(f"{pdf} must be a single-page CV export")
        for info in doc[0].get_image_info():
            if info.get("width", 0) >= 100 and info.get("height", 0) >= 100:
                return True
        return False
    finally:
        doc.close()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdfs", nargs="+", metavar="PDF", help="raw no-photo and/or with-photo Quartz export(s)")
    ap.add_argument("--out-dir", type=Path, default=ROOT / "public/docs",
                    help="destination directory (default: public/docs)")
    ap.add_argument("--title", help="override metadata title")
    ap.add_argument("--author", help="override metadata author")
    ap.add_argument("--subject", help="override metadata subject")
    ap.add_argument("--keywords", help="override metadata keywords")
    ap.add_argument("--source", type=Path, help="override markdown source used for order checks")
    args = ap.parse_args()

    meta = dict(META)
    for key in ("title", "author", "subject", "keywords"):
        if getattr(args, key):
            meta[key] = getattr(args, key)
    if args.source:
        meta["source"] = args.source
    require_bins()

    jobs = []
    seen_kinds = set()
    for raw in args.pdfs:
        src = Path(raw).expanduser()
        if not src.exists():
            die(f"input not found: {src}")
        kind = "with_photo" if has_photo(src) else "no_photo"
        if kind in seen_kinds:
            die(f"multiple {kind.replace('_', '-')} PDFs supplied; pass one of each variant")
        seen_kinds.add(kind)
        out_name = meta[kind]
        print(f"{src.name}: detected {kind.replace('_', '-')} -> {out_name}")
        jobs.append((src, out_name))
    jobs.sort(key=lambda job: 0 if job[1] == meta["no_photo"] else 1)

    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        probe = make_pdfkit_probe(td)
        for src, out_name in jobs:
            process_one(src, out_name, args.out_dir.expanduser(), meta, LANG, probe, td)
    print(f"installed {len(jobs)} PDF(s) in {args.out_dir}")


if __name__ == "__main__":
    main()
