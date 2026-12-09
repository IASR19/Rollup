#!/usr/bin/env python3
"""Converts the report sheets of a spreadsheet into a PDF with headless LibreOffice (UNO).

Usage: convert_report.py <input> <output.pdf> <json-list-of-sheet-patterns>
An empty list exports the sheets that are visible in the file; otherwise only the matching sheets are
exported, hidden or not, through the PDF filter's Selection (hiding sheets at run time does not change
what the PDF filter exports).
Exit codes: 0 ok, 3 the list is not empty and no sheet matched, 4 environment failure (no uno/soffice), 1 any other failure.
Macros never run; no sheet is changed or removed (removing would recalculate formulas to #REF!).
Nothing from the document is printed.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

try:
    import uno
    from com.sun.star.beans import PropertyValue
except Exception:
    sys.exit(4)


def matches_sheet(name, patterns):
    n = name.strip().lower()
    for raw in patterns:
        p = raw.strip().lower()
        if (n.startswith(p[:-1]) if p.endswith("*") else n == p):
            return True
    return False


def prop(name, value):
    return PropertyValue(Name=name, Value=value)


def main():
    src, dst, patterns = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), json.loads(sys.argv[3])
    tmp = tempfile.mkdtemp(prefix="lo-")
    pipe = "rollup_" + os.path.basename(tmp)
    proc = doc = desktop = None
    try:
        try:
            proc = subprocess.Popen(
                [
                    "soffice", "--headless", "--invisible", "--norestore", "--nologo", "--nodefault",
                    "-env:UserInstallation=" + Path(tmp, "profile").as_uri(),
                    "--accept=pipe,name=%s;urp;" % pipe,
                ],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
        except OSError:
            return 4
        ctx = uno.getComponentContext()
        resolver = ctx.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", ctx)
        remote = None
        for _ in range(120):
            if proc.poll() is not None:
                return 4
            try:
                remote = resolver.resolve("uno:pipe,name=%s;urp;StarOffice.ComponentContext" % pipe)
                break
            except Exception:
                time.sleep(0.5)
        if remote is None:
            return 4
        desktop = remote.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", remote)
        # MacroExecutionMode 0 = NEVER_EXECUTE; UpdateDocMode 0 = NO_UPDATE (links to other files and
        # external data are never refreshed while loading).
        doc = desktop.loadComponentFromURL(
            src.as_uri(),
            "_blank",
            0,
            (prop("Hidden", True), prop("MacroExecutionMode", 0), prop("UpdateDocMode", 0)),
        )
        if doc is None:
            return 1
        export = [prop("FilterName", "calc_pdf_Export")]
        if patterns:
            sheets = doc.Sheets
            keep = [n for n in sheets.ElementNames if matches_sheet(n, patterns)]
            if not keep:
                return 3
            # Each kept sheet as a whole; its print area and page breaks still apply.
            ranges = doc.createInstance("com.sun.star.sheet.SheetCellRanges")
            for n in keep:
                ranges.addRangeAddress(sheets.getByName(n).getRangeAddress(), False)
            data = uno.Any("[]com.sun.star.beans.PropertyValue", (prop("Selection", ranges),))
            export.append(prop("FilterData", data))
        doc.storeToURL(dst.as_uri(), tuple(export))
        return 0 if dst.exists() else 1
    except Exception:
        return 1
    finally:
        try:
            if doc is not None:
                doc.close(True)
        except Exception:
            pass
        try:
            if desktop is not None:
                desktop.terminate()
        except Exception:
            pass
        if proc is not None:
            try:
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
            # Any soffice.bin left over shares our process group; the caller kills the group.
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
