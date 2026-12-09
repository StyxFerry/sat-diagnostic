#!/usr/bin/env python3
"""
expand_bank.py —— 在 45 道人工精标题的基础上，把题库扩到 80 道官方真题。

原则不变：
  题干 / 选项 / 正确答案 / 官方解析全部来自 College Board 官方 PDF 抽取结果（data-raw.json + keys.json）；
  脚本只补「考点归属、层级、负荷标签、中文规则说明、干扰项错因」，不改写题目。

运行：python3 scripts/expand_bank.py
"""
import json, re, statistics

RAW = {x["id"]: x for x in json.load(open("data-raw.json"))}
KEYS = json.load(open("keys.json"))
TAX = json.load(open("data/taxonomy.json"))
BANK = json.load(open("data/bank.json"))

SOURCE_URL = "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-digital.pdf"
ANSWER_URL = "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-answers-digital.pdf"

# 新增题：id → (考点族, 微技能)
ADD = {
    # SG1 句子边界
    "PT6-M2-Q22": ("SG1", "1.3"),
    # SG2 连接副词标点
    "PT5-M1-Q26": ("SG2", "2.5"),
    "PT8-M2-Q23": ("SG2", "2.5"),
    # SG3 冒号
    "PT6-M2-Q25": ("SG3", "2.1"),
    # SG4 主谓一致
    "PT5-M1-Q24": ("SG4", "3.1"),
    "PT6-M1-Q21": ("SG4", "3.1"),
    "PT6-M2-Q26": ("SG4", "3.1"),
    "PT8-M1-Q19": ("SG4", "3.1"),
    # SG5 动词形式
    "PT5-M1-Q21": ("SG5", "4.1"),
    "PT5-M2-Q25": ("SG5", "4.1"),
    "PT6-M1-Q19": ("SG5", "4.1"),
    "PT7-M1-Q23": ("SG5", "4.1"),
    "PT8-M2-Q22": ("SG5", "4.1"),
    "PT9-M1-Q19": ("SG5", "4.1"),
    # SG7 转折
    "PT5-M1-Q29": ("SG7", "7.1"),
    "PT6-M1-Q26": ("SG7", "7.1"),
    "PT6-M1-Q28": ("SG7", "7.1"),
    "PT8-M1-Q27": ("SG7", "7.1"),
    "PT9-M1-Q30": ("SG7", "7.1"),
    # SG8 因果
    "PT5-M1-Q30": ("SG8", "7.2"),
    "PT5-M2-Q28": ("SG8", "7.2"),
    "PT5-M2-Q29": ("SG8", "7.2"),
    "PT6-M2-Q28": ("SG8", "7.2"),
    "PT8-M2-Q31": ("SG8", "7.2"),
    # SG9 递进
    "PT5-M2-Q26": ("SG9", "7.3"),
    "PT5-M2-Q27": ("SG9", "7.3"),
    "PT6-M1-Q30": ("SG9", "7.3"),
    "PT6-M2-Q27": ("SG9", "7.3"),
    "PT8-M1-Q28": ("SG9", "7.3"),
    # SG10 信息取舍
    "PT5-M1-Q31": ("SG10", "8.2"),
    "PT5-M1-Q32": ("SG10", "8.2"),
    "PT6-M1-Q31": ("SG10", "8.2"),
    "PT6-M2-Q32": ("SG10", "8.2"),
    "PT7-M1-Q32": ("SG10", "8.2"),
    "PT8-M1-Q31": ("SG10", "8.2"),
}

RULE_ZH = {
    "1.3": "两个主句之间只能用「逗号 + 并列连词（for/and/but/or/yet/so）」、分号或句号连接；只有逗号没有连词＝逗号粘连，连词和标点都没有＝融合句。",
    "2.5": "however / though 作插入语时，前后都要用标点与主句隔开，不能只隔一侧。",
    "2.1": "冒号只能出现在完整主句之后，用来引出对前文的解释、展开或列举。",
    "3.1": "先找主语中心词，跳过同位语、介词短语和分词短语，再决定谓语的单复数。",
    "4.1": "一个主句只能有一个限定谓语；其余动词用分词、不定式或动名词。",
    "4.3": "先找时间界标（by the 1990s / during the 1930s / In 1613），再判断动作发生在界标之前、同时还是之后。",
    "7.1": "转折 / 对比：后句与前句方向相反，或形成明确对照。",
    "7.2": "因果 / 结果：后句是前句的结果，或由前句推出。",
    "7.3": "递进 / 补充：后句在前句基础上再补一层同向信息。",
    "8.2": "先拆题干目标（相似 / 差异 / 强调某一点），再检查选项是否同时覆盖两个对象并完成该目标。",
}

DISTRACTOR_ZH = {
    "1.3": "该选项不能合法连接两个主句：缺连词、缺标点，或造成融合句 / 逗号粘连。",
    "2.5": "该选项没有把插入语 however / though 与主句两侧同时隔开。",
    "2.1": "该选项没有建立「解释 / 列举」关系，或破坏了主句边界。",
    "3.1": "谓语单复数与主语中心词不一致（被插入语或长修饰语带偏）。",
    "4.1": "该选项让一个主句出现第二个限定谓语，或动词形式与结构不匹配。",
    "4.3": "时态与句中的时间界标不一致。",
    "7.1": "该过渡词表达的不是转折 / 对比关系。",
    "7.2": "该过渡词表达的不是因果 / 结果关系。",
    "7.3": "该过渡词表达的不是递进 / 补充关系。",
    "8.2": "没有完成题干指定的修辞目标（未同时覆盖两个对象 / 未点出异同）。",
}


def metrics(passage):
    words = re.findall(r"[A-Za-z][A-Za-z\-]+", passage)
    if not words:
        return 0, 1, 0
    long_share = sum(1 for w in words if len(w) >= 9) / len(words)
    avg_len = statistics.mean(len(w) for w in words)
    sents = [s for s in re.split(r"[.!?]\s+", passage) if s.strip()]
    longest = max((len(re.findall(r"[A-Za-z']+", s)) for s in sents), default=0)
    sub = len(re.findall(r"\b(which|that|who|whom|whose|although|while|because|if|whereas|when|though)\b", passage, re.I))
    lex = long_share * 100 + avg_len * 3
    syn = longest * 0.9 + sub * 4 + len(sents) * 1.5
    return round(lex), round(syn), len(words)


def band(v, cuts):
    for i, c in enumerate(cuts):
        if v < c:
            return i + 1
    return len(cuts) + 1


def label(score):
    return {1: "低", 2: "较低", 3: "中", 4: "较高", 5: "高"}.get(score, "中")


def main():
    skill_name, topic_of, topic_obj = {}, {}, {}
    for t in TAX["topics"]:
        topic_obj[t["id"]] = t
        for s in t["skills"]:
            skill_name[s["id"]] = s["name"]
            topic_of[s["id"]] = t["id"]

    existing = {it["id"] for it in BANK}
    dup = [i for i in ADD if i in existing]
    assert not dup, f"already in bank: {dup}"

    added = []
    for cid, (group, micro) in ADD.items():
        src, key = RAW[cid], KEYS[cid]
        assert key["correct"] in [o["label"] for o in src["options"]], cid
        n = cid.split("-")[0].replace("PT", "")
        lex_raw, syn_raw, words = metrics(src["passage"])
        lex = band(lex_raw, [8, 14, 20, 27])
        syn = band(syn_raw, [45, 62, 80, 100])
        topic = topic_of[micro]
        t = topic_obj[topic]
        correct_text = next(o["text"] for o in src["options"] if o["label"] == key["correct"])
        added.append({
            "id": cid,
            "skill_group": group,
            "micro_skill": micro,
            "micro_skill_name": skill_name[micro],
            "topic_id": topic,
            "topic_order": t["order"],
            "official_domain": t["official_domain"],
            "official_skill": t["official_skill"],
            "tier": "parallel",
            "difficulty": "medium",
            "passage": src["passage"],
            "stem": src["stem"],
            "options": src["options"],
            "correct": key["correct"],
            "lexical_load": lex,
            "lexical_label": label(lex),
            "syntactic_complexity": syn,
            "syntax_label": label(syn),
            "word_count": words,
            "rationale": f"{RULE_ZH[micro]} 正确选项 {key['correct']}：{correct_text}",
            "distractor_notes": {
                o["label"]: f"{DISTRACTOR_ZH[micro]}" for o in src["options"] if o["label"] != key["correct"]
            },
            "official_note": re.sub(r"\s+", " ", key["why"])[:420],
            "source": {
                "test": f"SAT Practice Test #{n}",
                "locator": f"Module {src['module']}, Question {src['number']}",
                "pdf": SOURCE_URL.format(n=n),
                "answer_pdf": ANSWER_URL.format(n=n),
            },
            "curation": "expanded",
        })

    merged = BANK + added

    # 层级：同组内按负荷排序，最低的两道非母题标为 easy，其余 parallel
    by_group = {}
    for it in merged:
        by_group.setdefault(it["skill_group"], []).append(it)
    for group, items in by_group.items():
        mother = next((x for x in items if x["tier"] == "mother"), None)
        sibs = [x for x in items if x["tier"] != "mother"]
        sibs.sort(key=lambda x: x["lexical_load"] + x["syntactic_complexity"])
        if mother:
            for x in sibs:
                x["tier"] = "parallel"
            for x in sibs[:2]:
                x["tier"] = "easy"
            # 只有明显低于母题负荷时才保留 easy 身份，避免把高负荷题误标
            for x in sibs[:2]:
                if x["lexical_load"] + x["syntactic_complexity"] > mother["lexical_load"] + mother["syntactic_complexity"]:
                    x["tier"] = "parallel"

    merged.sort(key=lambda x: (x["topic_order"], x["skill_group"], x["micro_skill"], x["id"]))
    json.dump(merged, open("data/bank.json", "w"), ensure_ascii=False, indent=1)

    import collections
    c = collections.Counter(it["skill_group"] for it in merged)
    print(f"bank items: {len(merged)}  (+{len(added)})")
    print("groups:", dict(sorted(c.items())))
    print("easiest per group:", {g: sum(1 for x in v if x["tier"] == "easy") for g, v in sorted(by_group.items())})


if __name__ == "__main__":
    main()
