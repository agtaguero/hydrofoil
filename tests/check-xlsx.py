"""Read-only RC2.1 CSV versus delivered XLSX check. No Excel or spreadsheet library."""
import csv
import json
import posixpath
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def check(condition, error):
    if not condition:
        raise ValueError(error)


def col(n):
    label = ""
    while n:
        n, i = divmod(n-1, 26)
        label = chr(65+i) + label
    return label


def read_book(path):
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    rel = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    with ZipFile(path) as z:
        check(z.testzip() is None, "ZIP CRC failure")
        names = ET.fromstring(z.read("xl/workbook.xml")).find(ns+"sheets")
        rels = {r.get("Id"): r for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
        check([s.get("name") for s in names] == ["原文", "字段说明"], "Unexpected tabs")
        styles = ET.fromstring(z.read("xl/styles.xml"))
        formats = {"49"} | {f.get("numFmtId") for f in styles.iter(ns+"numFmt") if f.get("formatCode") == "@"}
        xf = styles.find(ns+"cellXfs")

        def text(element):
            return "".join(t.text or "" for t in element.iter(ns+"t"))

        strings = []
        if "xl/sharedStrings.xml" in z.namelist():
            strings = [text(s) for s in ET.fromstring(z.read("xl/sharedStrings.xml"))]
        sheets = []
        for i, tab in enumerate(names):
            r = rels[tab.get(rel+"id")]
            check(r.get("Type").endswith("/worksheet") and r.get("TargetMode") != "External", "Not a worksheet")
            part = posixpath.normpath(posixpath.join("xl", r.get("Target"))).lstrip("/")
            doc = ET.fromstring(z.read(part))
            if i == 0:
                pane = doc.find(".//"+ns+"pane")
                check(pane is not None and pane.get("state") == "frozen" and
                      pane.get("ySplit") == "1" and pane.get("xSplit") == "2", "Missing frozen header or indices")
                check(doc.find(".//"+ns+"mergeCell") is None, "Merged raw cells")
            check(doc.find(".//"+ns+"f") is None, "Unexpected formula")
            cells = {}
            for cell in doc.iter(ns+"c"):
                address = cell.get("r")
                check(address not in cells, f"Duplicate {address}")
                kind = cell.get("t")
                value = cell.findtext(ns+"v")
                if kind == "inlineStr":
                    value = text(cell.find(ns+"is"))
                elif kind == "s":
                    idx = int(value)
                    check(0 <= idx < len(strings), f"Invalid shared string {address}")
                    value = strings[idx]
                elif value is not None:
                    check(kind == "str", f"{address} is not text")
                if i == 0 and value is not None:
                    style = xf[int(cell.get("s", "0"))]
                    check(style.get("numFmtId") in formats, f"Missing text format {address}")
                    check(value != "", f"Expected a blank, found an empty string at {address}")
                cells[address] = value
            sheets.append(cells)
    return sheets


def main():
    if len(sys.argv) not in (2, 3):
        raise SystemExit("python3 tests/check-xlsx.py <workbook.xlsx> [results/R/runs.csv]")
    source = Path(sys.argv[2]) if len(sys.argv) == 3 else Path(__file__).resolve().parents[1] / "results/R/runs.csv"
    with source.open(newline="", encoding="utf-8-sig") as file:
        rows = list(csv.reader(file, strict=True))
    check(len(rows) == 19 and all(len(row) == 29 for row in rows), "Unexpected CSV shape")
    raw, guide = read_book(sys.argv[1])
    expected = {f"{col(c)}{r}": value or None for r, row in enumerate(rows, 1) for c, value in enumerate(row, 1)}
    for addr, value in expected.items():
        check(raw.get(addr) == value, f"{addr} CSV {value!r} XLSX {raw.get(addr)!r}")
    check(not any(raw[a] is not None for a in raw.keys()-expected.keys()), "Unexpected additional raw data")
    check([guide.get("B"+str(i)) for i in range(10, 39)] == rows[0], "Dictionary order mismatch")
    counts = {label: sum(raw["H"+str(i)] == label for i in range(2, 20)) for label in ("未形成翼航", "持续翼航")}
    check(list(counts.values()) == [12, 6], "Unexpected category counts")
    check((raw["A8"], raw["B8"], raw["C8"]) == ("2.64", "480", "18.520833333333332"), "Reference cell mismatch")
    blank = sum(value is None for value in expected.values())
    print(json.dumps(dict(check="PASS", scope="CSV and XLSX XML only; Excel not tested",
                          rows_including_header=len(rows), columns=len(rows[0]), compared=len(expected),
                          text=len(expected)-blank, blank=blank, frozen_rows=1, frozen_columns=2,
                          type=counts, firstDry_C8=raw["C8"]), ensure_ascii=False))


if __name__ == "__main__":
    main()
