#!/usr/bin/env python3
"""Normalize tables/images in Systemic Risk docx for Nahda template import."""

from __future__ import annotations

import re
import shutil
import zipfile
from pathlib import Path

DOCX = Path(
    "/Users/insight/Documents/Confidentials/NahdaDB/Systemic_Risk_in_AI-Driven_Digital_Platforms.docx"
)
BACKUP = DOCX.with_suffix(".docx.bak")

# Nahda article column (~6.0 in printable width)
MAX_CX = int(6.0 * 914400)
EMU_PER_IN = 914400


def scale_extents(xml: str) -> str:
    def repl(m: re.Match[str]) -> str:
        cx, cy = int(m.group(1)), int(m.group(2))
        if cx <= MAX_CX:
            return m.group(0)
        scale = MAX_CX / cx
        return f'cx="{int(cx * scale)}" cy="{int(cy * scale)}"'

    return re.sub(r'cx="(\d+)"\s+cy="(\d+)"', repl, xml)


def normalize_table_widths(xml: str) -> str:
    """Use full text width for fixed tables that exceed the column."""
    def tblw(m: re.Match[str]) -> str:
        w = int(float(m.group(1)))
        if m.group(2) == "dxa" and w > 8600:
            return '<w:tblW w:w="5000" w:type="pct"/>'
        return m.group(0)

    xml = re.sub(
        r'<w:tblW w:w="([\d.]+)" w:type="(dxa|pct)"/>',
        tblw,
        xml,
    )
    return xml


def main() -> None:
    if not DOCX.is_file():
        raise SystemExit(f"Missing {DOCX}")
    if not BACKUP.is_file():
        shutil.copy2(DOCX, BACKUP)

    with zipfile.ZipFile(DOCX, "r") as zin:
        names = zin.namelist()
        document = zin.read("word/document.xml").decode("utf-8")
        document = scale_extents(document)
        document = normalize_table_widths(document)

        tmp = DOCX.with_suffix(".docx.tmp")
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
            for name in names:
                if name == "word/document.xml":
                    zout.writestr(name, document.encode("utf-8"))
                else:
                    zout.writestr(name, zin.read(name))
        tmp.replace(DOCX)
    print(f"Updated {DOCX} (backup at {BACKUP.name})")


if __name__ == "__main__":
    main()