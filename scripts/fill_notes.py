#!/usr/bin/env python3
"""给题库里缺干扰项说明的题目补官方错因（来自 keys.json），保持题目原文不变。"""
import json, re
KEYS = json.load(open("keys.json"))
BANK = json.load(open("data/bank.json"))

GENERIC = {
    "1.3": "不能合法连接两个主句：缺连词、缺标点，或造成融合句 / 逗号粘连。",
    "2.5": "没有把插入语 however / though 与主句两侧同时隔开。",
    "2.1": "没有建立「解释 / 列举」关系，或破坏了主句边界。",
    "3.1": "谓语单复数与主语中心词不一致（被插入语或长修饰语带偏）。",
    "4.1": "让一个主句出现第二个限定谓语，或动词形式与结构不匹配。",
    "4.3": "时态与句中的时间界标不一致。",
    "7.1": "该过渡词表达的不是转折 / 对比关系。",
    "7.2": "该过渡词表达的不是因果 / 结果关系。",
    "7.3": "该过渡词表达的不是递进 / 补充关系。",
    "8.2": "没有完成题干指定的修辞目标（未同时覆盖两个对象 / 未点出异同）。",
}

def trim(s, n=200):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    s = re.sub(r"^Choice [A-D] is incorrect because\s*", "", s, flags=re.I)
    s = re.sub(r"^because\s*", "", s, flags=re.I)
    if len(s) > n:
        s = s[:n].rsplit(" ", 1)[0] + "…"
    return s[0].upper() + s[1:] if s else s

changed = 0
for it in BANK:
    notes = it.get("distractor_notes") or {}
    wrong = [o["label"] for o in it["options"] if o["label"] != it["correct"]]
    for lab in wrong:
        if notes.get(lab):
            continue
        off = (KEYS.get(it["id"], {}).get("distractors") or {}).get(lab)
        notes[lab] = ("官方错因：" + trim(off)) if off else GENERIC.get(it["skill_group"], "与题干规则或写作目标不符。")
        changed += 1
    it["distractor_notes"] = notes

json.dump(BANK, open("data/bank.json", "w"), ensure_ascii=False, indent=1)
print("filled notes:", changed)
