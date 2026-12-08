#!/usr/bin/env python3
"""
build_single.py —— 把模块化前端压成单文件 public/index.html
用途：公网隧道带宽很小，单文件只需 1 个请求即可打开页面。
开发时请用 /dev.html（直接加载 /js/app.js，改完刷新即可，无需构建）。
每次改完 views/ 或 css，跑一次：python3 scripts/build_single.py
"""
import re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
PUB = ROOT / "public"

SHARED = ["js/ui.js", "js/api.js"]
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
    code = IMPORT_RE.sub("", code)
    code = EXPORT_RE.sub("", code)
    return code.strip()


def bundle() -> str:
    parts = ['/* 自动生成，请勿直接编辑。源码见 public/js/ 与 public/css/app.css */', '"use strict";']

    for rel in SHARED:
        parts.append(f"\n/* ---------- {rel} ---------- */\n" + strip_module((PUB / rel).read_text("utf-8")))

    for rel, ns in VIEWS:
        body = strip_module((PUB / rel).read_text("utf-8"))
        # 只暴露 render；其余内部函数留在闭包里，避免跨视图重名
        parts.append(
            f"\n/* ---------- {rel} ---------- */\nconst {ns} = (function () {{\n{body}\nreturn {{ render }};\n}})();"
        )

    parts.append("\n/* ---------- js/app.js ---------- */\n" + strip_module((PUB / ENTRY).read_text("utf-8")))
    return "\n".join(parts)


def main():
    css = (PUB / "css/app.css").read_text("utf-8")
    js = bundle()
    shell = (PUB / "shell.html").read_text("utf-8")
    out = shell.replace("<!--CSS-->", f"<style>\n{css}\n</style>").replace(
        "<!--JS-->", f"<script>\n{js}\n</script>"
    )
    (PUB / "index.html").write_text(out, "utf-8")
    print(f"built public/index.html  {len(out)/1024:.1f} KB")


if __name__ == "__main__":
    main()
