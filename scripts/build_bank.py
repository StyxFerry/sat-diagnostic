"""把官方真题原文 + 官方答案 + 人工标注合成为题库 data/bank.json。

原则：题干、选项、正确答案全部来自 College Board 官方 PDF 抽取结果；
人工只补「考点归属、难度标签、中文教学说明」，不改动题目本身。
"""
import json
import re
import statistics

RAW = json.load(open("data-raw.json"))
KEYS = json.load(open("keys.json"))
BY_ID = {x["id"]: x for x in RAW}

SOURCE_URL = "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-digital.pdf"
ANSWER_URL = "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-answers-digital.pdf"

# (题目 id, 考点族, 微技能, 层级, 中文理由, 逐项错因)
CURATION = [
    # ---------- SG1 句子边界 ----------
    ("PT10-M1-Q20", "SG1", "1.3", "mother", "B 用「逗号 + but」把两个主句（Alvarez 理论主张…／它没解决…）合法连接，并标明第二句是对第一句的转折补充。",
     {"A": "缺连词前的逗号：两个较长主句并列时，并列连词前必须有逗号。", "C": "既无连词也无标点，两个主句直接相接，属于融合句（run-on）。", "D": "只有逗号没有连词，属于逗号粘连（comma splice）。"}),
    ("PT10-M1-Q21", "SG1", "1.3", "easy", "A 用「逗号 + but」连接两个独立句，结构与母题同型，只是句子更短、词汇更常见。", None),
    ("PT7-M1-Q22", "SG1", "1.3", "parallel", "C 用「逗号 + but」连接「Leibniz wheel 计算器曾很流行」与「这些装置最终被电子计算器取代」两个主句。", None),
    ("PT8-M2-Q21", "SG1", "1.4", "parallel", "C 用句号切断两个句子，Such 另起一句，回指前句的「反弹效应」。", None),
    ("PT6-M1-Q25", "SG1", "1.4", "parallel", "B 先用句号把「针孔相机如何成像」收束成一句，Because 引导的从句属于下一句。", None),
    ("PT7-M1-Q24", "SG1", "1.4", "parallel", "A 用句号切断，With 引导的介词短语修饰新句「在压力锅里…」。", None),

    # ---------- SG2 连接副词标点 ----------
    ("PT9-M1-Q22", "SG2", "2.5", "mother", "C 用一对逗号把插入语 however 同时与前面的主句、后面的补充短语隔开，这是连接副词作插入语的标准写法。",
     {"A": "只隔开了 however 前面，它与后面的 feeling 短语仍然粘连。", "B": "分号不能用来连接「副词 + 补充短语」这种非主句成分。", "D": "分号不能把主句和「however + 短语」这样切开。"}),
    ("PT6-M2-Q24", "SG2", "2.5", "easy", "A 用逗号隔开插入语 however，再用冒号引出后面五项舞蹈名单。", None),
    ("PT8-M1-Q24", "SG2", "2.5", "parallel", "C 前用逗号隔开 however、后用分号切开两个主句，两处都合法。", None),
    ("PT8-M2-Q26", "SG2", "2.5", "parallel", "A 用逗号隔开副词 though，再用分号引出后面的解释。", None),
    ("PT8-M1-Q22", "SG2", "2.5", "parallel", "A 用逗号隔开 though，再用冒号引出同位语式的补充说明。", None),

    # ---------- SG3 冒号 ----------
    ("PT9-M1-Q24", "SG3", "2.1", "mother", "C 用冒号引出对前文「分化出不同保存策略」的具体展开：后面 wherea​s 一句正是这两种策略的对照。",
     {"A": "没有冒号，两个主句直接相接，形成融合句。", "B": "and 只能并列，无法建立这里需要的「解释／展开」关系。", "D": "只有逗号没有连词，属于逗号粘连。"}),
    ("PT10-M1-Q25", "SG3", "2.1", "easy", "C 用冒号引出对「光合作用速率随光强上升」的具体解释。", None),
    ("PT8-M2-Q24", "SG3", "2.1", "parallel", "A 用冒号引出具体数字：有的顾客面对 24 种果酱，有的只有 6 种。", None),
    ("PT5-M2-Q22", "SG3", "2.1", "parallel", "B 先用逗号插入「部分因为体积」，再用冒号引出对体积的具体说明（和两千头蓝鲸一样重）。", None),

    # ---------- SG4 主谓一致 ----------
    ("PT8-M1-Q23", "SG4", "3.1", "mother", "D 复数主语是 accomplishments，中间的「winner of the 2023 Nobel Prize…」整段是同位语干扰，谓语要用复数 attest。",
     {"A": "attests 是单数，与复数主语 accomplishments 不一致（被同位语带偏）。", "B": "has attested 是单数，同样被同位语带偏。", "C": "is attesting 是单数，且进行体在这里也不需要。"}),
    ("PT9-M1-Q20", "SG4", "3.1", "easy", "A 主语中心词是单数的 landing，谓语用单数 allows。", None),
    ("PT5-M1-Q22", "SG4", "3.1", "parallel", "D 主语是动名词短语 Using one of these noncopyrighted songs，视为单数，用 ensures。", None),
    ("PT6-M1-Q23", "SG4", "3.1", "parallel", "D 主语中心词是复数 objects，中间的「depicted in exquisite detail…」是分词干扰，谓语用 reveal。", None),
    ("PT9-M1-Q26", "SG4", "3.1", "parallel", "B 主语中心词是单数 the shape，like the shape of each person's ears 是插入语，谓语用 is。", None),

    # ---------- SG5 动词形式 ----------
    ("PT9-M1-Q25", "SG5", "4.1", "mother", "A 用现在分词 suggesting 构成限制性分词短语，主句谓语仍是 cannot stand；一个主句只能有一个限定谓语。",
     {"B": "suggested 是限定动词，会让句子出现第二个谓语，结构不成立。", "C": "suggests 同样是限定动词，造成双谓语。", "D": "has suggested 也是限定动词，同样破坏句子结构。"}),
    ("PT8-M2-Q19", "SG5", "4.1", "easy", "A 主句需要限定动词，enter 直接作谓语。", None),
    ("PT8-M1-Q20", "SG5", "4.1", "parallel", "B 与前面的 increase 并列，情态动词 would 之后要用原形 create。", None),
    ("PT10-M1-Q22", "SG5", "4.1", "parallel", "C 用现在分词 forcing 作结果状语，主句谓语是 may become。", None),
    ("PT5-M2-Q18", "SG5", "4.1", "parallel", "A 主句需要限定动词，published 作谓语，与 In January 2023 匹配。", None),
    ("PT7-M1-Q19", "SG5", "4.1", "parallel", "A 主句谓语 describes 与后面的 shows、includes 并列。", None),

    # ---------- SG6 时态 ----------
    ("PT8-M2-Q20", "SG6", "4.3", "mother", "B by the end of the 1990s 是过去时间界标，扩员动作在该界标之前已完成，用过去完成时 had doubled。",
     {"A": "现在完成时 has doubled 把锚点放在现在，与过去的界标冲突。", "C": "一般现在时 doubles 无法表达「在过去某时之前完成」。", "D": "将来时 will double 与 1990s 的时间定位冲突。"}),
    ("PT7-M2-Q20", "SG6", "4.3", "easy", "D 与 In 1613、was gone 一致，用一般过去时 malfunctioned。", None),
    ("PT10-M1-Q24", "SG6", "4.3", "parallel", "C 小说情节描述惯用现在时，与前半句 connects 保持一致，用 experiences。", None),
    ("PT7-M1-Q21", "SG6", "4.3", "parallel", "D 与 The Dust Bowl was、during the 1930s 一致，用一般过去时 affected。", None),

    # ---------- SG7 转折 ----------
    ("PT8-M2-Q29", "SG7", "7.1", "mother", "C by contrast 标明后句（狗两周内能看能听能嗅）与前句（狼同年龄只能嗅）构成对照。",
     {"A": "in other words 表示同义改写，两句并非同义。", "B": "for instance 表示举例，狗并不是狼的例子。", "D": "accordingly 表示结果，狗的能力并非狼的能力造成的结果。"}),
    ("PT5-M1-Q28", "SG7", "7.1", "easy", "D though 作插入语表示让步转折：不能否认 Morton 的贡献确实塑造了早期爵士。", None),
    ("PT8-M2-Q30", "SG7", "7.1", "parallel", "B On the contrary 标明后句「只是错觉」与前句「以为街上有个深洞」正好相反。", None),

    # ---------- SG8 因果 ----------
    ("PT10-M1-Q30", "SG8", "7.2", "mother", "B Hence 标明后句结论由前两句推出：地幔亲铁元素比模型预测的更丰富，所以必然有地外物质加入。",
     {"A": "that said 表示让步或例外，这里不是例外而是推论。", "C": "for example 表示举例，后句是结论不是例子。", "D": "likewise 表示类比，两句不是并列同类关系。"}),
    ("PT5-M1-Q27", "SG8", "7.2", "easy", "D As a result 标明后句（陶器变黑）是前句还原烧制的结果。", None),
    ("PT9-M1-Q29", "SG8", "7.2", "parallel", "D Thus 标明后句是由前句原理推出的推论：只做基本动作的动物应少分配脑组织资源。", None),

    # ---------- SG9 递进 ----------
    ("PT9-M1-Q28", "SG9", "7.3", "mother", "B Additionally 标明后句补充了大法官们的第二重担忧（观众只看被曲解的片段），与前一重担忧同向叠加。",
     {"A": "however 表示转折，但两句担忧是同向的。", "C": "in comparison 表示比较，这里没有可比对象。", "D": "for example 表示举例，后句不是前句的例子。"}),
    ("PT6-M1-Q29", "SG9", "7.3", "easy", "C In addition 标明后句补充了 quipus 的另一种用途（记录故事与神话）。", None),
    ("PT7-M1-Q27", "SG9", "7.3", "parallel", "A Additionally 标明后句补充 guard cells 的第二项功能：调节水分流失。", None),
    ("PT6-M2-Q29", "SG9", "7.3", "parallel", "B in fact 标明后句是对「差异极大」这一判断的强化确认。", None),

    # ---------- SG10 信息取舍 ----------
    ("PT6-M2-Q30", "SG10", "8.2", "mother", "C 同时点到 Choctaw 与 Navajo 两组人，并点出共同点：都用母语传递编码军情，符合「强调相似」的目标。",
     {"A": "只讲 Choctaw 一组，无法完成「两者相似」的比较目标。", "B": "只讲 Navajo 一组，同样缺一半对象。", "D": "强调两组「不同」（服役于不同战争），与目标的「相似」相反。"}),
    ("PT7-M1-Q30", "SG10", "8.2", "easy", "C 用 whereas 把 arista（图案压印）与 majolica（图案手绘）并列对照，完成「对比两种风格」的目标。", None),
    ("PT6-M2-Q31", "SG10", "8.2", "parallel", "D 用 while 把 1,200 与 60,000 两个数字并置，形成数量对比。", None),
    ("PT7-M1-Q31", "SG10", "8.2", "parallel", "B 用 whereas 对比两首歌的题材（肯塔基煤矿工人 vs 南非曼德拉）。", None),
    ("PT8-M2-Q32", "SG10", "8.2", "parallel", "B 点明 infilling 的优势（比电动打磨侵入性更小），并与 power grinding 对照。", None),
]

MICRO_TO_GROUP = {c[2]: c[1] for c in CURATION}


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
    tax = json.load(open("data/taxonomy.json"))
    skill_name = {}
    topic_of = {}
    for t in tax["topics"]:
        for s in t["skills"]:
            skill_name[s["id"]] = s["name"]
            topic_of[s["id"]] = t["id"]

    items = []
    for cid, group, micro, tier, rationale, distractors in CURATION:
        src = BY_ID[cid]
        key = KEYS[cid]
        n = cid.split("-")[0].replace("PT", "")
        lex_raw, syn_raw, words = metrics(src["passage"])
        lex = band(lex_raw, [8, 14, 20, 27])
        syn = band(syn_raw, [45, 62, 80, 100])
        topic = topic_of[micro]
        order = next(o for o in tax["topics"] if o["id"] == topic)["order"]
        items.append({
            "id": cid,
            "skill_group": group,
            "micro_skill": micro,
            "micro_skill_name": skill_name[micro],
            "topic_id": topic,
            "topic_order": order,
            "official_domain": f"Standard English Conventions" if topic in ("T1", "T2", "T3", "T4", "T5", "T6") else "Expression of Ideas",
            "official_skill": (next(t["official_skill"] for t in tax["topics"] if t["id"] == topic)),
            "tier": tier,
            "difficulty": {"mother": "hard", "easy": "easy", "parallel": "medium"}.get(tier, "medium"),
            "passage": src["passage"],
            "stem": src["stem"],
            "options": src["options"],
            "correct": key["correct"],
            "lexical_load": lex,
            "lexical_label": label(lex),
            "syntactic_complexity": syn,
            "syntax_label": label(syn),
            "word_count": words,
            "rationale": rationale,
            "distractor_notes": distractors or {},
            "official_note": re.sub(r"\s+", " ", key["why"])[:420],
            "source": {
                "test": f"SAT Practice Test #{n}",
                "locator": f"Module {src['module']}, Question {src['number']}",
                "pdf": SOURCE_URL.format(n=n),
                "answer_pdf": ANSWER_URL.format(n=n),
            },
        })

    # 校验：正确答案必须存在于选项中
    for it in items:
        assert it["correct"] in [o["label"] for o in it["options"]], it["id"]

    with open("data/bank.json", "w") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    print(f"bank items: {len(items)}")


main()
