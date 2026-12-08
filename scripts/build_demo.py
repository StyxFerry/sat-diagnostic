#!/usr/bin/env python3
"""
build_demo.py —— 生成 GitHub Pages 用的纯浏览器静态版 docs/index.html

与服务端版的差别：
  - 数据层换成 public/js/demo/api.js（localStorage，不走 HTTP）
  - 题库/分类法/自检题以 JSON 常量注入，页面完全自包含，无任何外部请求
  - 其余视图、CSS、导航逻辑与服务端版完全一致（同一份源码）

用法：python3 scripts/build_demo.py
"""
import json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUB = ROOT / "public"
DATA = ROOT / "data"
OUT = ROOT / "docs"

SHARED = ["js/ui.js", "js/demo/api.js"]
VIEWS = [
    ("js/views/home.js", "homeView"),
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
    parts = ['/* 自动生成，请勿直接编辑。源码见 public/js/ 与 public/css/app.css */', '"use strict";']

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
    js = bundle()
    shell = (PUB / "shell_demo.html").read_text("utf-8")
    out = shell.replace("<!--CSS-->", f"<style>\n{css}\n</style>").replace("<!--JS-->", f"<script>\n{js}\n</script>")
    OUT.mkdir(exist_ok=True)
    (OUT / "index.html").write_text(out, "utf-8")
    (OUT / ".nojekyll").write_text("", "utf-8")
    print(f"built {OUT/'index.html'}  {len(out)/1024:.1f} KB")


if __name__ == "__main__":
    main()
