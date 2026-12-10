#!/usr/bin/env python3
"""build_v2.py —— 生成“第一版视觉 + 当前匿名流程/题库”的版本二静态页。

输出 docs/v2/index.html，不影响当前 docs/index.html。
"""
import json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUB = ROOT / "public"
DATA = ROOT / "data"
OUT = ROOT / "docs" / "v2"

SHARED = ["js/ui.js", "js/demo/api.js"]
VIEWS = [
    ("js/views/home_v1.js", "homeView"),
    ("js/views/exam.js", "examView"),
    ("js/views/result.js", "resultView"),
    ("js/views/review.js", "reviewView"),
    ("js/views/report.js", "reportView"),
    ("js/views/teacher.js", "teacherView"),
    ("js/views/admin.js", "adminView"),
]
ENTRY = "js/app.js"

IMPORT_RE = re.compile(r'^import\s+(?:\{[^}]*\}|(?:\*\s+as\s+\w+)|\w+)\s+from\s+["\'][^"\']+["\'];?\s*$', re.M)
EXPORT_RE = re.compile(r'^export\s+(?=(?:async\s+)?(?:function|const|let|var|class))', re.M)


def strip_module(code: str) -> str:
    return EXPORT_RE.sub("", IMPORT_RE.sub("", code)).strip()


def bundle() -> str:
    parts = ['/* 自动生成，请勿直接编辑。源码见 public/js/、public/css/ 与 shell_v1.html */', '"use strict";']
    for name, fname in [("BANK", "bank.json"), ("TAXONOMY", "taxonomy.json"), ("SELFCHECK", "selfcheck.json")]:
        payload = json.loads((DATA / fname).read_text("utf-8"))
        parts.append(f"\nconst {name} = {json.dumps(payload, ensure_ascii=False)};")
    for rel in SHARED:
        parts.append(f"\n/* ---------- {rel} ---------- */\n" + strip_module((PUB / rel).read_text("utf-8")))
    for rel, ns in VIEWS:
        body = strip_module((PUB / rel).read_text("utf-8"))
        parts.append(f"\n/* ---------- {rel} ---------- */\nconst {ns} = (function () {{\n{body}\nreturn {{ render }};\n}})();")
    parts.append("\n/* ---------- js/app.js ---------- */\n" + strip_module((PUB / ENTRY).read_text("utf-8")))
    return "\n".join(parts)


def main():
    css = (PUB / "css/app.css").read_text("utf-8")
    theme = (PUB / "css/app_v1.css").read_text("utf-8")
    js = bundle()
    shell = (PUB / "shell_v1.html").read_text("utf-8")
    out = shell.replace("<!--CSS-->", f"<style>\n{css}\n\n{theme}\n</style>").replace("<!--JS-->", f"<script>\n{js}\n</script>")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "index.html").write_text(out, "utf-8")
    (OUT / ".nojekyll").write_text("", "utf-8")
    print(f"built {OUT/'index.html'}  {len(out)/1024:.1f} KB")


if __name__ == "__main__":
    main()
