"""解析 College Board 官方答案解析 PDF，抽取「正确答案 + 官方考点描述 + 各干扰项错因」。

思路：答案解析中每道题都恰好有一句 "Choice X is the best answer"，
按出现顺序顺次映射到题号，避免 PDF 分页导致的 "QUESTION n" 标记丢失。
"""
import pymupdf
import re
import json
import sys


def load_text(path):
    doc = pymupdf.open(path)
    return "\n".join(doc[i].get_text() for i in range(len(doc))).replace("\u00ad", "").replace("\xa0", " ")


def parse_module(chunk, module):
    marks = list(re.finditer(r"Choice ([A-D]) is the best answer", chunk))
    out = {}
    for i, m in enumerate(marks):
        qn = i + 1
        body = chunk[m.end(): marks[i + 1].start() if i + 1 < len(marks) else len(chunk)]
        why = re.sub(r"\s+", " ", body).strip()
        conv = ""
        cm = re.search(r"convention being tested is (.+?)\.", why)
        if cm:
            conv = cm.group(1)
        distractors = {}
        for dm in re.finditer(r"Choice ([A-D]) is (?:incorrect|not the best answer)", why):
            lab = dm.group(1)
            if lab == m.group(1):
                continue
            seg = why[dm.end():]
            nxt = re.search(r"Choice [A-D] is", seg)
            txt = seg[: nxt.start()] if nxt else seg[:400]
            txt = re.sub(r"\.\s.*$", "", txt).strip()
            distractors[lab] = txt[:240]
        out[(module, qn)] = {
            "correct": m.group(1),
            "why": why[:700],
            "convention": conv,
            "distractors": distractors,
        }
    return out


def parse_answers(text):
    rw_end = text.find("MATH: MODULE 1")
    rw = text[:rw_end] if rw_end > 0 else text
    m2 = re.search(r"MODULE 2\s*\nReading and Writing\s*\nModule 2", rw)
    if not m2:
        m2 = re.search(r"MODULE 2", rw)
    split_at = m2.start() if m2 else len(rw)
    out = {}
    out.update(parse_module(rw[:split_at], 1))
    out.update(parse_module(rw[split_at:], 2))
    return out


def main():
    srcs = json.loads(sys.argv[1])
    all_keys = {}
    for test_id, path in srcs:
        keys = parse_answers(load_text(path))
        for (module, qn), v in keys.items():
            all_keys[f"{test_id}-M{module}-Q{qn:02d}"] = v
    with open(sys.argv[2], "w") as f:
        json.dump(all_keys, f, ensure_ascii=False, indent=1)


main()
