/**
 * engine.js —— 诊断引擎
 * 三件事：①按信息增益选探针题 ②行为+自述双证据归因 ③阶梯式恢复训练编排
 */
const db = require("./db");

/* ------------------------------------------------------------------
 * 1. 题集编排
 * ------------------------------------------------------------------ */

/** 母题摸底池：优先未曝光母题；若已曝光，用同考点未曝光平行题替补，并在 note 里说明 */
function pickMotherSet(studentId, limit = 10) {
  const mothers = db.all("SELECT * FROM items WHERE tier='mother' ORDER BY id");
  const picked = [];
  const notes = [];
  for (const m of mothers.slice(0, limit)) {
    if (!db.isExposed(studentId, m.id)) {
      picked.push({ item: m, substitute: false });
    } else {
      const alt = db.all(
        "SELECT * FROM items WHERE skill_group=? AND tier<>'mother' ORDER BY word_count ASC",
        [m.skill_group]
      ).find((x) => !db.isExposed(studentId, x.id));
      if (alt) {
        picked.push({ item: alt, substitute: true, replaced: m.id });
        notes.push(`${m.id} 已做过的原题，已替换为同考点新题 ${alt.id}`);
      }
    }
  }
  return { picked, notes };
}

/**
 * 信息价值定向探针：在同一考点族里，选「考点一致 + 认知负荷降幅最大 + 从未曝光」的那一道。
 * 返回候选打分明细，便于前端展示「为什么推这道题」。
 */
function scoreCandidates(mother, studentId) {
  const all = db
    .all("SELECT * FROM items WHERE skill_group=? AND id<>?", [mother.skill_group, mother.id])
    .filter((c) => !db.isExposed(studentId, c.id));

  // 先锁定「同一微技能」，保证考点与逻辑结构一致；没有同技能题时才放宽到同考点族
  const same = all.filter((c) => c.micro_skill === mother.micro_skill);
  const pool = same.length ? same : all;

  return pool
    .map((c) => {
      const ruleMatch = c.micro_skill === mother.micro_skill ? 1 : 0.7;
      const loadDiff =
        mother.lexical_load + mother.syntactic_complexity - (c.lexical_load + c.syntactic_complexity);
      const loadGain = Math.max(0, Math.min(1, loadDiff / 8));
      const tierPref = c.tier === "easy" ? 1 : c.tier === "parallel" ? 0.6 : 0.2;
      const score = +(0.45 * ruleMatch + 0.3 * loadGain + 0.15 * tierPref + 0.1 * 1).toFixed(3);
      return {
        item: c,
        score,
        ruleMatch,
        lexGap: mother.lexical_load - c.lexical_load,
        synGap: mother.syntactic_complexity - c.syntactic_complexity,
        loadGain: +loadGain.toFixed(2),
        tierPref,
      };
    })
    .sort((a, b) => b.score - a.score || a.item.lexical_load - b.item.lexical_load);
}

function pickVariant(mother, studentId) {
  const ranked = scoreCandidates(mother, studentId);
  if (!ranked.length) return null;
  return ranked[0];
}

/** 前端「为什么推这道题」所需的明细 */
function describeSelection(mother, variant) {
  const loadDiff =
    mother.lexical_load + mother.syntactic_complexity - (variant.lexical_load + variant.syntactic_complexity);
  const tierPref = variant.tier === "easy" ? 1 : variant.tier === "parallel" ? 0.6 : 0.2;
  const ruleMatch = variant.micro_skill === mother.micro_skill ? 1 : 0.7;
  const score = +(0.45 * ruleMatch + 0.3 * Math.max(0, Math.min(1, loadDiff / 8)) + 0.15 * tierPref + 0.1).toFixed(3);
  return {
    score,
    rule_match: ruleMatch,
    lexical_drop: mother.lexical_load - variant.lexical_load,
    syntax_drop: mother.syntactic_complexity - variant.syntactic_complexity,
    mother_lex: mother.lexical_load,
    mother_syn: mother.syntactic_complexity,
    variant_lex: variant.lexical_load,
    variant_syn: variant.syntactic_complexity,
    same_skill: variant.micro_skill === mother.micro_skill,
  };
}

/* ------------------------------------------------------------------
 * 2. 归因
 * ------------------------------------------------------------------ */

const HYPOTHESIS_TEXT = {
  lexical_or_syntax: "词汇负荷 / 长难句解析障碍",
  lexical: "词汇负荷（词义与词性识别）",
  syntax: "句法解析（长难句结构拆解）",
  core_rule: "核心语法规则 / 逻辑推理盲区",
};

function initialHypothesis(mother, variant, variantCorrect) {
  if (variantCorrect) {
    const lex = mother.lexical_load >= 4;
    const syn = mother.syntactic_complexity >= 4;
    if (lex && !syn) return { hypothesis: "lexical", branch: "mother_wrong_variant_right" };
    if (syn && !lex) return { hypothesis: "syntax", branch: "mother_wrong_variant_right" };
    return { hypothesis: "lexical_or_syntax", branch: "mother_wrong_variant_right" };
  }
  return { hypothesis: "core_rule", branch: "mother_wrong_variant_wrong" };
}

/** 自述选项与行为证据的一致性判定 */
function reconcile(hypothesis, selfChoice) {
  const map = {
    A: "lexical",
    B: "syntax",
    C: "core_rule",
    D: "logic",
  };
  const self = map[selfChoice] || null;
  if (!self) return { status: "pending", note: "尚未填写自述" };
  const behaviorCore = hypothesis === "core_rule";
  const selfCore = self === "core_rule" || self === "logic";
  if (behaviorCore === selfCore) {
    const fine = {
      logic: "逻辑关系误判",
      core_rule: "核心规则不会",
      lexical: HYPOTHESIS_TEXT.lexical,
      syntax: HYPOTHESIS_TEXT.syntax,
    }[self];
    return {
      status: "consistent",
      note:
        self === hypothesis
          ? "学生说法和追问结果对得上；你确认后会锁定"
          : "同属非规则卡点，按学生说法细分；你确认后会锁定",
      final_label: fine || HYPOTHESIS_TEXT[hypothesis],
    };
  }
  return {
    status: "conflict",
    note: "学生说法和追问结果对不上（例如更简单题做对了却说规则不会），需要你追问裁定",
    final_label: null,
  };
}

/* ------------------------------------------------------------------
 * 3. 阶梯式恢复训练
 * ------------------------------------------------------------------ */
function buildRecoveryPath(attribution, ruleCards) {
  const mother = db.get("SELECT * FROM items WHERE id=?", [attribution.mother_item_id]);
  const studentId = attribution.student_id;
  const group = mother.skill_group;
  const load = (x) => x.lexical_load + x.syntactic_complexity;

  const unseen = (sql, params) => db.all(sql, params).filter((x) => !db.isExposed(studentId, x.id));

  const groupPool = unseen("SELECT * FROM items WHERE skill_group=? AND tier<>'mother'", [group]);
  const topicPool = unseen(
    "SELECT * FROM items WHERE topic_id=? AND skill_group<>? AND tier<>'mother'",
    [mother.topic_id, group]
  );
  const need = attribution.hypothesis === "core_rule" ? 3 : 5;
  const pool = groupPool.length >= need ? groupPool : groupPool.concat(topicPool);

  const borrowedNote = (arr) => {
    const n = arr.filter((x) => x.skill_group !== group).length;
    return n ? `其中 ${n} 道来自同一主题下的其他微技能（同考点域补位，非原题重复）` : null;
  };

  if (attribution.hypothesis === "core_rule") {
    const drills = pool.slice().sort((a, b) => a.syntactic_complexity - b.syntactic_complexity).slice(0, 3);
    return {
      path_type: "core_rule",
      steps: [
        { kind: "rule_card", title: "规则拆解卡片", text: ruleCards[mother.micro_skill] || "" },
        ...drills.map((d, i) => ({ kind: "item", order: i + 1, item_id: d.id, tier: d.tier })),
      ],
      shortage: drills.length < 3 ? `同考点未曝光新题仅剩 ${drills.length} 道` : null,
      note: borrowedNote(drills),
    };
  }

  const motherLoad = mother.lexical_load + mother.syntactic_complexity;
  let easy = pool.filter((x) => load(x) < motherLoad).sort((a, b) => load(a) - load(b)).slice(0, 2);
  let fallback = false;
  if (easy.length < 2) {
    const chosen = new Set(easy.map((x) => x.id));
    const rest = pool.filter((x) => !chosen.has(x.id)).sort((a, b) => load(a) - load(b));
    easy = easy.concat(rest.slice(0, 2 - easy.length));
    fallback = true;
  }
  const usedIds = new Set(easy.map((x) => x.id));
  const parallel = pool
    .filter((x) => !usedIds.has(x.id))
    .sort((a, b) => load(b) - load(a))
    .slice(0, 3);

  const steps = [
    ...easy.map((d, i) => ({ kind: "item", stage: "过渡", order: i + 1, item_id: d.id, tier: d.tier })),
    ...parallel.map((d, i) => ({ kind: "item", stage: "原难度", order: easy.length + i + 1, item_id: d.id, tier: d.tier })),
  ];
  const shortage =
    easy.length < 2 || parallel.length < 3
      ? `降维过渡题 ${easy.length}/2、原难度平行题 ${parallel.length}/3（题库余量不足，按上限推送）`
      : null;
  const note = borrowedNote([...easy, ...parallel])
    || (fallback ? "同族内没有更低负荷的题，过渡题取同族最低负荷（仍为未曝光新题）" : null);
  return { path_type: "lexical_syntax", steps, shortage, note };
}

/* ------------------------------------------------------------------
 * 4. 双层报告
 * ------------------------------------------------------------------ */
function hydratePlanSteps(json) {
  return JSON.parse(json || "[]").map((s) => {
    if (s.kind !== "item") return s;
    const it = db.get(
      "SELECT i.id, i.micro_skill, i.lexical_load, i.syntactic_complexity, i.source_test, i.source_locator, m.name AS micro_skill_name " +
      "FROM items i LEFT JOIN micro_skills m ON m.id=i.micro_skill WHERE i.id=?",
      [s.item_id]
    );
    return {
      ...s,
      item: it ? { ...it, source: { test: it.source_test, locator: it.source_locator } } : null,
    };
  });
}

function buildReport(sessionId) {
  const session = db.get("SELECT * FROM sessions WHERE id=?", [sessionId]);
  if (!session) return null;
  const student = db.get("SELECT * FROM students WHERE id=?", [session.student_id]);

  // 只有母题属于「本次测评」；变体作答单独作为探查证据，不混进正确率
  const allResponses = db.all(
    "SELECT r.*, i.topic_id, i.micro_skill, i.skill_group, i.lexical_load, i.syntactic_complexity, i.tier, i.difficulty " +
    "FROM responses r JOIN items i ON i.id=r.item_id WHERE r.session_id=? ORDER BY r.seq",
    [sessionId]
  );
  const responses = allResponses.filter((r) => r.phase === "mother");
  const variants = allResponses.filter((r) => r.phase === "variant");
  const valid = session.status === "invalid" ? [] : responses.filter((r) => r.is_valid === 1);
  const invalidCount = responses.length - valid.length;

  /* ---- 第一层：题目属性层（准确率 + 用时，按 Topic/SubTopic） ---- */
  const layer1 = {};
  for (const r of valid) {
    const key = `${r.topic_id}||${r.micro_skill}`;
    if (!layer1[key]) {
      layer1[key] = {
        topic_id: r.topic_id,
        micro_skill: r.micro_skill,
        attempts: 0,
        correct: 0,
        total_ms: 0,
      };
    }
    layer1[key].attempts += 1;
    layer1[key].correct += r.is_correct;
    layer1[key].total_ms += r.elapsed_ms;
  }
  const layer1Rows = Object.values(layer1).map((x) => ({
    ...x,
    accuracy: +(x.correct / x.attempts).toFixed(3),
    avg_seconds: +(x.total_ms / x.attempts / 1000).toFixed(1),
  }));

  /* ---- 第二层：病理归因层（只统计归因结论，不与准确率混画） ---- */
  const attrs = session.status === "invalid"
    ? []
    : db.all("SELECT * FROM attributions WHERE session_id=?", [sessionId]).map((a) => {
        const p = db.get("SELECT * FROM recovery_plans WHERE attribution_id=?", [a.id]);
        return p ? { ...a, plan: { id: p.id, path_type: p.path_type, note: p.note, steps: hydratePlanSteps(p.steps_json) } } : a;
      });
  const pathology = {};
  for (const a of attrs) {
    const label = a.locked ? a.final_label || a.hypothesis : a.hypothesis;
    pathology[label] = (pathology[label] || 0) + 1;
  }

  return {
    session,
    student,
    summary: {
      total: responses.length,
      valid: valid.length,
      invalid: invalidCount,
      correct: valid.filter((r) => r.is_correct === 1).length,
      accuracy: valid.length ? +(valid.filter((r) => r.is_correct === 1).length / valid.length).toFixed(3) : null,
      avg_seconds: valid.length ? +(valid.reduce((s, r) => s + r.elapsed_ms, 0) / valid.length / 1000).toFixed(1) : null,
      status: session.status,
      invalid_reason: session.invalid_reason,
      variant_attempts: variants.length,
    },
    layer1: layer1Rows,
    layer2: Object.entries(pathology).map(([label, count]) => ({
      label,
      count,
      share: attrs.length ? +(count / attrs.length).toFixed(3) : 0,
    })),
    attributions: attrs,
    responses,
    variants,
    started_at: session.started_at,
  };
}

module.exports = {
  pickMotherSet,
  pickVariant,
  describeSelection,
  scoreCandidates,
  initialHypothesis,
  reconcile,
  buildRecoveryPath,
  hydratePlanSteps,
  buildReport,
  HYPOTHESIS_TEXT,
};
