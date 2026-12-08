"""从 College Board 官方 SAT 纸质练习册 PDF 抽取 Reading & Writing 题目。

用途：只做「文本抽取 + 按双栏阅读顺序切分」，不对题干/选项做任何改写。
输出：JSON 数组，每项含 id/passage/stem/options，供人工标注使用。
"""
import pymupdf
import re
import json
import sys

OPT = re.compile(r"^([A-D])\)\s*(.*)$")
DROP_PREFIX = (
    "Unauthorized copying", "The questions in this section", "question includes one or more",
    "and question carefully", "All questions in this section", "single best answer",
    "based on the passage", "question, and then choose", "The questions in this module",
)
DROP_EXACT = {
    "CONTINUE", "Module", "Reading and Writing", "33 QUESTIONS", "DIRECTIONS",
    "Module 1", "Module 2", "Reading and Writing Module", "1", "2",
}


def page_lines(page):
    """按双栏阅读顺序返回 (列, y, x, 字号, 文本)。页脚与页眉一律丢弃。"""
    out = []
    for block in page.get_text("dict")["blocks"]:
        if block["type"] != 0:
            continue
        for line in block["lines"]:
            y0 = line["bbox"][1]
            if y0 > 700 or y0 < 80:
                continue
            txt = "".join(s["text"] for s in line["spans"]).strip()
            if not txt:
                continue
            if txt in DROP_EXACT and not re.fullmatch(r"\d{1,2}", txt):
                continue
            if txt.startswith(DROP_PREFIX):
                continue
            if re.fullmatch(r"[~\-–—\s|.·]+", txt):
                continue
            size = line["spans"][0]["size"]
            x = line["bbox"][0]
            out.append((0 if x < 300 else 1, y0, x, size, txt))
    out.sort(key=lambda t: (t[0], t[1]))
    return out


def parse_pdf(path, test_id):
    doc = pymupdf.open(path)
    items, cur, expected, module = [], None, 1, 1
    for pno in range(len(doc)):
        for col, y, x, size, s in page_lines(doc[pno]):
            is_num = re.fullmatch(r"\d{1,2}", s) and 9.5 <= size <= 11.5
            if is_num:
                n = int(s)
                start_new = (n == expected) or (n == 1 and expected > 1)
                if not start_new:
                    continue
                if n == 1 and expected > 1:
                    module += 1
                if cur:
                    items.append(cur)
                    cur = None
                cur = {"test": test_id, "module": module, "number": n, "lines": [], "page": pno}
                expected = n + 1
                continue
            if cur is not None:
                cur["lines"].append(s)
    if cur:
        items.append(cur)
    return items


def split_body(lines):
    opts, opt_i, stem_i = [], None, None
    for i, ln in enumerate(lines):
        m = OPT.match(ln)
        if m:
            if opt_i is None:
                opt_i = i
            opts.append({"label": m.group(1), "text": m.group(2).strip()})
        elif opt_i is not None:
            opts[-1]["text"] += " " + ln
    if len(opts) != 4 or opt_i is None:
        return None
    body = lines[:opt_i]
    for i in range(len(body) - 1, -1, -1):
        if re.match(
            r"^(Which|Based on|According to|The student wants|How would|"
            r"It can most reasonably|As used in|In response to|The following)", body[i]
        ):
            stem_i = i
            break
    if stem_i is None:
        return None
    start = stem_i
    while start > 0 and not body[start - 1].rstrip().endswith((".", "?", "”", "’", ":")):
        start -= 1
    return " ".join(body[:start]).strip(), " ".join(body[start:]).strip(), opts


def normalize(s):
    s = s.replace("Start referenced Content:", "<<U>>").replace("End referenced Content.", "<</U>>")
    s = s.replace("End referenced Content", "<</U>>")
    s = s.replace("blank", "<<BLANK>>")
    s = re.sub(r"(\w)<<BLANK>>", r"\1 <<BLANK>>", s)
    s = re.sub(r"<<BLANK>>(\w)", r"<<BLANK>> \1", s)
    s = re.sub(r"(\w)<<U>>", r"\1 <<U>>", s)
    s = re.sub(r"\s+", " ", s).strip()
    for _ in range(4):
        s = re.sub(r"(<<U>>(.+?)<</U>>)\s*\1", r"\1", s)
    return s


def main():
    srcs = json.loads(sys.argv[1])
    out = []
    for test_id, path in srcs:
        for it in parse_pdf(path, test_id):
            r = split_body(it["lines"])
            if not r:
                continue
            passage, stem, opts = r
            out.append({
                "id": f"{test_id}-M{it['module']}-Q{it['number']:02d}",
                "test": test_id,
                "module": it["module"],
                "number": it["number"],
                "passage": normalize(passage),
                "stem": normalize(stem),
                "options": [{"label": o["label"], "text": normalize(o["text"])} for o in opts],
            })
    with open(sys.argv[2], "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


main()
