/**
 * demo/api.js —— 纯浏览器版数据层（GitHub Pages 静态演示用）
 *
 * 与 server/index.js 的 REST 接口一一对应，但不走 HTTP：
 * 直接读写 localStorage 里的一份 JSON 数据库（11 张"表"的数组形态）。
 * 服务端版（Node + SQLite）与本文件接口形状保持一致，前端视图无需改动。
 */

/* ---------- 本地数据库 ---------- */

const LS_KEY = "sat_diagnostic_demo_v1";

const EMPTY = () => ({
  students: [],
  sessions: [],
  responses: [],
  events: [],
  exposures: [],
  attributions: [],
  plans: [],
  seq: 0,
});

let DB = (() => {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return EMPTY();
    const parsed = JSON.parse(raw);
    return { ...EMPTY(), ...parsed };
  } catch {
    return EMPTY();
  }
})();

function save() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(DB));
  } catch (e) {
    // 配额满了也不能让页面崩掉
    console.warn("demo storage full", e);
  }
}

const now = () => new Date().toISOString();
const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${(DB.seq = (DB.seq || 0) + 1)}`;

/* ---------- 题库静态数据（构建时注入） ---------- */
/* global BANK, TAXONOMY, SELFCHECK */

const SKILLS = Object.fromEntries((TAXONOMY.topics || []).flatMap((t) => (t.skills || []).map((s) => [s.id, { ...s, topic_id: t.id }])));
const TOPICS = Object.fromEntries((TAXONOMY.topics || []).map((t) => [t.id, t]));
const ITEMS = Object.fromEntries(BANK.map((i) => [i.id, i]));
const RULE_CARDS = TAXONOMY.rule_cards || {};

function skillName(id) {
  return (SKILLS[id] && SKILLS[id].name) || id;
}
function topicName(id) {
  return (TOPICS[id] && TOPICS[id].name) || id;
}

/* ---------- 题目下发 ---------- */

function withMeta(item) {
  const t = TOPICS[item.topic_id];
  return {
    ...item,
    options: item.options,
    micro_skill_name: skillName(item.micro_skill),
    topic_name: topicName(item.topic_id),
    official_domain: t ? t.official_domain : "",
    official_skill: t ? t.official_skill : "",
    correct_label: item.correct,
    source: item.source,
  };
}

function publicItem(item) {
  const { correct, correct_label, rationale, distractor_notes, official_note, lexical_label, syntax_label, ...rest } = withMeta(item);
  return rest;
}

function fullItem(item) {
  return {
    ...withMeta(item),
    distractor_notes: item.distractor_notes || {},
    official_note: (item.official_note || "").replace(/^[.。·\s]+/, ""),
  };
}

/* ---------- 曝光 ---------- */

function isExposed(studentId, itemId) {
  const row = DB.exposures.find((e) => e.student_id === studentId && e.item_id === itemId);
  return !!row && row.is_exposed === 1;
}

function markExposed(studentId, itemId, sessionId) {
  const row = DB.exposures.find((e) => e.student_id === studentId && e.item_id === itemId);
  if (row) {
    row.times_seen += 1;
    row.last_seen_at = now();
    row.last_session_id = sessionId;
    row.is_exposed = 1;
  } else {
    DB.exposures.push({
      student_id: studentId,
      item_id: itemId,
      first_seen_at: now(),
      last_seen_at: now(),
      times_seen: 1,
      last_session_id: sessionId,
      is_exposed: 1,
    });
  }
  save();
}

/* ---------- 选型 ---------- */

function pickMotherSet(studentId, limit = 10) {
  const mothers = BANK.filter((i) => i.tier === "mother").sort((a, b) => a.id.localeCompare(b.id));
  const picked = [];
  const notes = [];
  for (const m of mothers.slice(0, limit)) {
    if (!isExposed(studentId, m.id)) {
      picked.push(m);
    } else {
      const alt = BANK.filter((x) => x.skill_group === m.skill_group && x.tier !== "mother")
        .sort((a, b) => a.word_count - b.word_count)
        .find((x) => !isExposed(studentId, x.id));
      if (alt) {
        picked.push(alt);
        notes.push(`${m.id} 已做过的原题，已替换为同考点新题 ${alt.id}`);
      }
    }
  }
  return { picked, notes };
}

function scoreCandidates(mother, studentId) {
  const all = BANK.filter(
    (c) => c.skill_group === mother.skill_group && c.id !== mother.id && !isExposed(studentId, c.id)
  );
  const same = all.filter((c) => c.micro_skill === mother.micro_skill);
  const pool = same.length ? same : all;
  return pool
    .map((c) => {
      const ruleMatch = c.micro_skill === mother.micro_skill ? 1 : 0.7;
      const loadDiff = mother.lexical_load + mother.syntactic_complexity - (c.lexical_load + c.syntactic_complexity);
      const loadGain = Math.max(0, Math.min(1, loadDiff / 8));
      const tierPref = c.tier === "easy" ? 1 : c.tier === "parallel" ? 0.6 : 0.2;
      const score = +(0.45 * ruleMatch + 0.3 * loadGain + 0.15 * tierPref + 0.1).toFixed(3);
      return { item: c, score };
    })
    .sort((a, b) => b.score - a.score || a.item.lexical_load - b.item.lexical_load);
}

function describeSelection(mother, variant) {
  const loadDiff = mother.lexical_load + mother.syntactic_complexity - (variant.lexical_load + variant.syntactic_complexity);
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

/* ---------- 归因 ---------- */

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

function reconcile(hypothesis, choice) {
  const self = { A: "lexical", B: "syntax", C: "core_rule", D: "logic" }[choice] || null;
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

/* ---------- 恢复训练 ---------- */

function buildRecoveryPath(attr) {
  const mother = ITEMS[attr.mother_item_id];
  const studentId = attr.student_id;
  const load = (x) => x.lexical_load + x.syntactic_complexity;
  const available = (x) => x.tier !== "mother" && x.id !== mother.id && !isExposed(studentId, x.id);

  const groupPool = BANK.filter((x) => x.skill_group === mother.skill_group && available(x));
  const topicPool = BANK.filter(
    (x) => x.topic_id === mother.topic_id && x.skill_group !== mother.skill_group && available(x)
  );
  const need = attr.hypothesis === "core_rule" ? 3 : 5;
  // 同考点族优先；不够时用同一主题下的其他微技能补位，保证阶梯完整、且全部未曝光
  const pool = groupPool.length >= need ? groupPool.slice() : groupPool.concat(topicPool);

  const borrowedNote = (arr) => {
    const n = arr.filter((x) => x.skill_group !== mother.skill_group).length;
    return n ? `其中 ${n} 道来自同一主题下的其他微技能（同考点域补位，非原题重复）` : null;
  };

  if (attr.hypothesis === "core_rule") {
    const drills = pool.slice().sort((a, b) => a.syntactic_complexity - b.syntactic_complexity).slice(0, 3);
    return {
      path_type: "core_rule",
      steps: [
        { kind: "rule_card", title: "规则拆解卡片", text: RULE_CARDS[mother.micro_skill] || "" },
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
  const used = new Set(easy.map((x) => x.id));
  const parallel = pool
    .filter((x) => !used.has(x.id))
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

/* ---------- 报告 ---------- */

function buildReport(sessionId) {
  const session = DB.sessions.find((s) => s.id === sessionId);
  if (!session) return null;
  const student = DB.students.find((s) => s.id === session.student_id);

  const all = DB.responses.filter((r) => r.session_id === sessionId).sort((a, b) => a.seq - b.seq);
  const mothers = all.filter((r) => r.phase === "mother");
  const variants = all.filter((r) => r.phase === "variant");
  const valid = session.status === "invalid" ? [] : mothers.filter((r) => r.is_valid === 1);

  const layer1 = {};
  for (const r of valid) {
    const item = ITEMS[r.item_id];
    const key = `${item.topic_id}||${item.micro_skill}`;
    if (!layer1[key]) layer1[key] = { topic_id: item.topic_id, micro_skill: item.micro_skill, attempts: 0, correct: 0, total_ms: 0 };
    layer1[key].attempts += 1;
    layer1[key].correct += r.is_correct;
    layer1[key].total_ms += r.elapsed_ms;
  }
  const layer1Rows = Object.values(layer1).map((x) => ({
    ...x,
    accuracy: +(x.correct / x.attempts).toFixed(3),
    avg_seconds: +(x.total_ms / x.attempts / 1000).toFixed(1),
  }));

  const attrs = session.status === "invalid" ? [] : DB.attributions.filter((a) => a.session_id === sessionId);
  const pathology = {};
  for (const a of attrs) {
    const label = a.locked ? a.final_label || a.hypothesis : a.hypothesis;
    pathology[label] = (pathology[label] || 0) + 1;
  }

  return {
    session,
    student,
    started_at: session.started_at,
    summary: {
      total: mothers.length,
      valid: valid.length,
      invalid: mothers.length - valid.length,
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
    attributions: attrs.map((a) => ({
      ...a,
      mother: ITEMS[a.mother_item_id] ? publicItem(ITEMS[a.mother_item_id]) : null,
      plan: hydratePlan(DB.plans.find((p) => p.attribution_id === a.id)),
    })),
    responses: mothers,
    variants,
  };
}

/* ---------- 自检题 ---------- */

function selfCheckFor(microSkill) {
  return SELFCHECK[microSkill] || SELFCHECK.default;
}

/* ---------- 路由实现 ---------- */

function fail(msg) {
  throw new Error(msg);
}

function studentOf(session) {
  return DB.students.find((s) => s.id === session.student_id);
}

function upsertResponse(sessionId, studentId, payload) {
  const { item_id, phase = "mother", seq, selected, elapsed_ms = 0, first_view_ms = 0, review_count = 0, answer_changes = 0, events = [] } = payload;
  const item = ITEMS[item_id] || fail("题目不存在");
  const existing = DB.responses.find((r) => r.session_id === sessionId && r.item_id === item_id && r.phase === phase);
  const isCorrect = selected === item.correct ? 1 : 0;
  const isVisible = Math.round(elapsed_ms) >= 3000 ? 1 : 0;
  const row = existing || {
    id: uid("res"),
    session_id: sessionId,
    student_id: studentId,
    item_id,
    phase,
    seq,
    created_at: now(),
  };
  Object.assign(row, {
    selected_label: selected || null,
    correct_label: item.correct,
    is_correct: isCorrect,
    elapsed_ms: Math.round(elapsed_ms),
    first_view_ms: Math.round(first_view_ms),
    review_count,
    answer_changes,
    is_valid: isVisible,
    invalid_reason: isVisible ? null : `作答 ${Math.round(elapsed_ms)}ms < 3000ms，判为秒选`,
    seq,
  });
  if (!existing) DB.responses.push(row);

  DB.events = DB.events.filter((e) => e.response_id !== row.id);
  for (const ev of events.slice(0, 60)) {
    DB.events.push({
      id: uid("evt"),
      response_id: row.id,
      type: ev.type,
      payload: JSON.stringify(ev.payload || {}),
      at_ms: Math.round(ev.at_ms || 0),
      created_at: now(),
    });
  }

  const session = DB.sessions.find((s) => s.id === sessionId);
  if (session) {
    session.answered_count = new Set(
      DB.responses.filter((r) => r.session_id === sessionId && r.phase === "mother" && r.selected_label).map((r) => r.item_id)
    ).size;
  }
  markExposed(studentId, item_id, sessionId);
  save();
  return row;
}

function submitSession(sessionId) {
  const session = DB.sessions.find((s) => s.id === sessionId);
  if (!session) fail("会话不存在");
  const student = studentOf(session);
  const rows = DB.responses.filter((r) => r.session_id === sessionId && r.phase === "mother").sort((a, b) => a.seq - b.seq);
  const answered = rows.filter((r) => r.selected_label).length;
  const half = session.planned_count / 2;

  let status = "submitted";
  let invalid_reason = null;
  if (answered < half) {
    status = "invalid";
    invalid_reason = `计划 ${session.planned_count} 题，实际作答 ${answered} 题（不足一半），本次样本不计入正式档案`;
  }
  session.status = status;
  session.invalid_reason = invalid_reason;
  session.submitted_at = now();

  const valid = rows.filter((r) => r.is_valid === 1);
  const correct = valid.filter((r) => r.is_correct === 1).length;
  const accuracy = valid.length ? +(correct / valid.length).toFixed(3) : null;
  const high = accuracy !== null && accuracy >= 0.9;

  const review = rows.map((r) => ({
    response_id: r.id,
    seq: r.seq,
    item: fullItem(ITEMS[r.item_id]),
    selected: r.selected_label,
    is_correct: r.is_correct === 1,
    is_valid: r.is_valid === 1,
    invalid_reason: r.invalid_reason,
    elapsed_ms: r.elapsed_ms,
    first_view_ms: r.first_view_ms,
    review_count: r.review_count,
    answer_changes: r.answer_changes,
    probe_required: status !== "invalid" && r.is_valid === 1 && r.is_correct === 0,
    trigger_reason: high && r.is_valid === 1 && r.is_correct === 0 ? "high_accuracy_slip" : "wrong_probe",
  }));

  save();
  return {
    session: { id: session.id, status, invalid_reason, started_at: session.started_at, answered_count: answered },
    student,
    accuracy,
    high_accuracy: high,
    review,
  };
}

function snapshot(sessionId) {
  const rows = DB.responses.filter((r) => r.session_id === sessionId && r.phase === "mother");
  const answered = rows.length;
  const invalid = rows.filter((r) => r.is_valid === 0);
  const wrong = rows.filter((r) => r.is_valid === 1 && r.is_correct === 0);
  const signals = [];
  if (wrong.length) {
    const first = wrong[0];
    signals.push({
      title: "第一处值得再看",
      text: `第 ${first.seq} 题在「${skillName(ITEMS[first.item_id].micro_skill)}」上没有选对。先记住这里；做完后，我们会用一道更简单的同考点题，再看是词句卡住，还是规则没掌握。`,
    });
  }
  if (rows.length) {
    const slowest = rows.slice().sort((a, b) => b.elapsed_ms - a.elapsed_ms)[0];
    signals.push({
      title: "当时停得比较久的一题",
      text: `第 ${slowest.seq} 题你停得比较久${slowest.is_correct ? "，最后还是选对了" : "，最后仍然没选对"}。这个点会留到做完后，和追问一起看，不单独作结论。`,
    });
  }
  if (invalid.length) {
    signals.push({
      title: "有题没算进这次分析",
      text: `${invalid.length} 题作答很快，没算进这次分析；不影响继续做，做完仍然可以看解析。`,
    });
  }
  return { ready: answered >= 4, answered, signals };
}

function createProbe(sessionId, motherItemId, triggerReason) {
  const session = DB.sessions.find((s) => s.id === sessionId) || fail("会话不存在");
  const mother = ITEMS[motherItemId] || fail("母题不存在");

  const exist = DB.attributions.find((a) => a.session_id === sessionId && a.mother_item_id === motherItemId);
  if (exist && exist.variant_item_id) {
    const v = ITEMS[exist.variant_item_id];
    return { attribution_id: exist.id, variant: publicItem(v), select: describeSelection(mother, v), reused: true };
  }

  const ranked = scoreCandidates(mother, session.student_id);
  if (!ranked.length) return { unavailable: true, reason: "该考点族内已无未曝光的变体题，探针无法继续" };

  const pick = ranked[0];
  const id = exist ? exist.id : uid("att");
  if (!exist) {
    DB.attributions.push({
      id,
      session_id: sessionId,
      student_id: session.student_id,
      mother_item_id: motherItemId,
      variant_item_id: pick.item.id,
      behavior_branch: "pending",
      hypothesis: "pending",
      confidence: "initial",
      trigger_reason: triggerReason || "wrong_probe",
      self_check_choice: null,
      self_check_text: null,
      self_check_at: null,
      variant_selected: null,
      variant_is_correct: null,
      variant_answered_at: null,
      reconcile_status: null,
      reconcile_note: null,
      teacher_note: null,
      teacher_note_at: null,
      final_label: null,
      locked: 0,
      created_at: now(),
    });
  } else {
    exist.variant_item_id = pick.item.id;
  }
  markExposed(session.student_id, pick.item.id, sessionId);
  save();
  return { attribution_id: id, variant: publicItem(pick.item), select: describeSelection(mother, pick.item) };
}

function answerProbe(attrId, payload) {
  const attr = DB.attributions.find((a) => a.id === attrId) || fail("归因记录不存在");
  const variant = ITEMS[attr.variant_item_id];
  const mother = ITEMS[attr.mother_item_id];
  const elapsed = Math.round(payload.elapsed_ms || 0);
  const isCorrect = payload.selected === variant.correct ? 1 : 0;

  upsertResponse(attr.session_id, attr.student_id, { ...payload, item_id: variant.id, phase: "variant", seq: 99 });

  if (elapsed < 3000) {
    return { invalid: true, reason: "变体作答不足 3 秒，视为秒选：本次不作归因证据，需要正常速度重做一道变体题。" };
  }

  const h = initialHypothesis(mother, variant, isCorrect === 1);
  Object.assign(attr, {
    behavior_branch: h.branch,
    hypothesis: h.hypothesis,
    confidence: "initial",
    variant_selected: payload.selected || null,
    variant_is_correct: isCorrect,
    variant_answered_at: now(),
  });
  save();

  return {
    invalid: false,
    is_correct: isCorrect === 1,
    correct_label: variant.correct,
    hypothesis: h.hypothesis,
    hypothesis_text: HYPOTHESIS_TEXT[h.hypothesis],
    branch: h.branch,
    rationale: variant.rationale,
    official_note: (variant.official_note || "").replace(/^[.。·\s]+/, ""),
    self_check: selfCheckFor(mother.micro_skill),
  };
}

function finalize(attr) {
  if (!attr.self_check_choice || !attr.teacher_note) {
    attr.locked = 0;
    return attr;
  }
  const rec = reconcile(attr.hypothesis, attr.self_check_choice);
  attr.final_label = attr.final_label || rec.final_label || HYPOTHESIS_TEXT[attr.hypothesis];
  attr.locked = 1;
  attr.confidence = "confirmed";
  return attr;
}

function selfCheck(attrId, choice, text) {
  const attr = DB.attributions.find((a) => a.id === attrId) || fail("归因记录不存在");
  attr.self_check_choice = choice || null;
  attr.self_check_text = text || "";
  attr.self_check_at = now();
  const rec = reconcile(attr.hypothesis, choice);
  attr.reconcile_status = rec.status;
  attr.reconcile_note = rec.note;
  finalize(attr);
  save();
  return { ...rec, attribution: attr };
}

function teacherNote(attrId, note, finalLabel) {
  const attr = DB.attributions.find((a) => a.id === attrId) || fail("归因记录不存在");
  attr.teacher_note = note;
  attr.teacher_note_at = now();
  if (finalLabel) attr.final_label = finalLabel;
  const rec = reconcile(attr.hypothesis, attr.self_check_choice);
  attr.reconcile_status = rec.status;
  attr.reconcile_note = rec.note;
  finalize(attr);
  save();
  return { attribution: attr };
}

function hydratePlan(plan) {
  if (!plan) return null;
  const steps = JSON.parse(plan.steps_json).map((s) =>
    s.kind === "item" ? { ...s, item: publicItem(ITEMS[s.item_id]) } : s
  );
  return { id: plan.id, path_type: plan.path_type, steps, note: plan.note || null };
}

function recovery(attrId) {
  const attr = DB.attributions.find((a) => a.id === attrId) || fail("归因记录不存在");
  const exist = DB.plans.find((p) => p.attribution_id === attrId);
  if (exist) return { plan: hydratePlan(exist) };

  const path = buildRecoveryPath(attr);
  const plan = {
    id: uid("plan"),
    attribution_id: attrId,
    session_id: attr.session_id,
    student_id: attr.student_id,
    path_type: path.path_type,
    steps_json: JSON.stringify(path.steps),
    note: [path.shortage, path.note].filter(Boolean).join("；") || null,
    created_at: now(),
  };
  DB.plans.push(plan);
  save();

  return { plan: hydratePlan(plan) };
}

function teacherQueue() {
  const rows = DB.attributions
    .slice()
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
    .slice(0, 50)
    .map((a) => {
      const student = DB.students.find((s) => s.id === a.student_id) || {};
      const mother = ITEMS[a.mother_item_id] || {};
      return {
        ...a,
        student_name: student.name || "—",
        skill_name: skillName(mother.micro_skill),
        topic_name: topicName(mother.topic_id),
      };
    });
  return { queue: rows };
}

/* ---------- 导出 ---------- */

function csvEsc(v) {
  if (v === null || v === undefined) return "";
  const s = String(v).replace(/"/g, '""');
  return /[",\n]/.test(s) ? `"${s}"` : s;
}

function buildCSV() {
  const rows = DB.responses
    .slice()
    .sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""))
    .map((r) => {
      const item = ITEMS[r.item_id] || {};
      const student = DB.students.find((s) => s.id === r.student_id) || {};
      const attr = DB.attributions.find((a) => a.mother_item_id === r.item_id && a.session_id === r.session_id) || {};
      const trace = DB.events
        .filter((e) => e.response_id === r.id)
        .sort((a, b) => a.at_ms - b.at_ms)
        .map((e) => `${e.type}@${e.at_ms}ms ${e.payload}`)
        .join(" | ");
      return {
        created_at: r.created_at,
        student_name: student.name,
        session_id: r.session_id,
        phase: r.phase,
        seq: r.seq,
        item_id: r.item_id,
        source_test: item.source ? item.source.test : "",
        source_locator: item.source ? item.source.locator : "",
        topic_id: item.topic_id,
        micro_skill: item.micro_skill,
        tier: item.tier,
        selected_label: r.selected_label,
        correct_label: r.correct_label,
        is_correct: r.is_correct,
        elapsed_ms: r.elapsed_ms,
        first_view_ms: r.first_view_ms,
        review_count: r.review_count,
        answer_changes: r.answer_changes,
        is_valid: r.is_valid,
        invalid_reason: r.invalid_reason,
        attribution_id: attr.id || "",
        variant_item_id: attr.variant_item_id || "",
        variant_is_correct: attr.variant_is_correct,
        behavior_branch: attr.behavior_branch || "",
        hypothesis: attr.hypothesis || "",
        trigger_reason: attr.trigger_reason || "",
        self_check_choice: attr.self_check_choice || "",
        self_check_text: attr.self_check_text || "",
        reconcile_status: attr.reconcile_status || "",
        teacher_note: attr.teacher_note || "",
        locked: attr.locked ?? "",
        final_label: attr.final_label || "",
        events_trace: trace,
      };
    });
  const cols = Object.keys(rows[0] || { created_at: "" });
  return "\uFEFF" + [cols.join(","), ...rows.map((r) => cols.map((c) => csvEsc(r[c])).join(","))].join("\n");
}

window.__demoExportCSV = buildCSV;

function download(content, filename, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 5000);
}

// 静态页里 <a href="/api/export/csv"> 不能真的请求服务器：拦下来改成浏览器下载
document.addEventListener("click", (e) => {
  const a = e.target.closest && e.target.closest("a");
  if (!a) return;
  const href = a.getAttribute("href") || "";
  if (!href.startsWith("/api/export/")) return;
  e.preventDefault();
  if (href.includes("csv")) {
    download(buildCSV(), `sat-diagnostic-log-${Date.now()}.csv`, "text/csv;charset=utf-8");
  }
  else
    download(
      JSON.stringify(
        {
          exported_at: now(),
          students: DB.students,
          sessions: DB.sessions,
          responses: DB.responses,
          answer_events: DB.events,
          exposures: DB.exposures,
          attributions: DB.attributions,
          recovery_plans: DB.plans,
        },
        null,
        2
      ),
      `sat-diagnostic-${Date.now()}.json`,
      "application/json"
    );
});

/* ---------- 后台 ---------- */

const SCHEMA = [
  ["topics", "id TEXT · name TEXT · official_domain TEXT · official_skill TEXT · sort INTEGER"],
  ["micro_skills", "id TEXT · topic_id TEXT · name TEXT · active INTEGER"],
  ["items", "id TEXT · skill_group TEXT · micro_skill TEXT · topic_id TEXT · tier TEXT · difficulty TEXT · passage TEXT · stem TEXT · options_json TEXT · correct_label TEXT · lexical_load INTEGER · syntactic_complexity INTEGER · rationale TEXT · distractor_notes_json TEXT · official_note TEXT · source_test TEXT · source_locator TEXT"],
  ["students", "id TEXT · name TEXT · created_at TEXT"],
  ["sessions", "id TEXT · student_id TEXT · planned_count INTEGER · started_at TEXT · submitted_at TEXT · status TEXT · invalid_reason TEXT · answered_count INTEGER"],
  ["responses", "id TEXT · session_id TEXT · student_id TEXT · item_id TEXT · phase TEXT · seq INTEGER · selected_label TEXT · correct_label TEXT · is_correct INTEGER · elapsed_ms INTEGER · first_view_ms INTEGER · review_count INTEGER · answer_changes INTEGER · is_valid INTEGER · invalid_reason TEXT"],
  ["answer_events", "id TEXT · response_id TEXT · type TEXT · payload TEXT · at_ms INTEGER"],
  ["exposures", "student_id TEXT · item_id TEXT · first_seen_at TEXT · times_seen INTEGER · last_session_id TEXT · is_exposed INTEGER"],
  ["attributions", "id TEXT · session_id TEXT · mother_item_id TEXT · variant_item_id TEXT · behavior_branch TEXT · hypothesis TEXT · variant_is_correct INTEGER · trigger_reason TEXT · self_check_choice TEXT · reconcile_status TEXT · teacher_note TEXT · final_label TEXT · locked INTEGER"],
  ["recovery_plans", "id TEXT · attribution_id TEXT · path_type TEXT · steps_json TEXT · note TEXT"],
  ["audit_log", "id TEXT · actor TEXT · action TEXT · target TEXT · payload TEXT · created_at TEXT"],
];

function adminSummary() {
  return {
    counts: {
      students: DB.students.length,
      sessions: DB.sessions.length,
      responses: DB.responses.length,
      answer_events: DB.events.length,
      exposures: DB.exposures.length,
      attributions: DB.attributions.length,
      recovery_plans: DB.plans.length,
      items: BANK.length,
    },
    recent: DB.sessions
      .slice()
      .sort((a, b) => (b.started_at || "").localeCompare(a.started_at || ""))
      .slice(0, 12)
      .map((s) => {
        const st = DB.students.find((x) => x.id === s.student_id) || {};
        return { id: s.id, name: st.name, status: s.status, answered_count: s.answered_count, planned_count: s.planned_count, started_at: s.started_at };
      }),
    db_path: "localStorage://sat_diagnostic_demo_v1",
    taxonomy: TAXONOMY,
  };
}

function adminSchema() {
  return {
    db_path: "localStorage://sat_diagnostic_demo_v1",
    tables: SCHEMA.map(([name, cols]) => ({
      name,
      rows:
        name === "items" ? BANK.length
        : name === "topics" ? TAXONOMY.topics.length
        : name === "micro_skills" ? Object.keys(SKILLS).length
        : name === "answer_events" ? DB.events.length
        : name === "recovery_plans" ? DB.plans.length
        : (DB[name] || []).length,
      columns: cols.split(" · ").map((c) => ({ name: c.split(" ")[0], type: c.split(" ").slice(1).join(" ") })),
    })),
  };
}

function bankIndex() {
  return {
    topics: TAXONOMY.topics.map((t) => ({
      id: t.id,
      name: t.name,
      official_domain: t.official_domain,
      official_skill: t.official_skill,
      sort: t.order,
    })),
    skills: Object.values(SKILLS).map((s) => ({ id: s.id, topic_id: s.topic_id, name: s.name, active: s.active ? 1 : 0 })),
    items: BANK.map((i) => ({
      id: i.id,
      micro_skill: i.micro_skill,
      topic_id: i.topic_id,
      tier: i.tier,
      lexical_load: i.lexical_load,
      syntactic_complexity: i.syntactic_complexity,
      micro_skill_name: skillName(i.micro_skill),
    })),
  };
}

/* ---------- 对外 api（与 server 的路由一一对应） ---------- */

async function handle(method, url, body = {}) {
  const path = url.split("?")[0];

  if (method === "POST" && path === "/api/session/start") {
    // 学生端不再要求姓名/学号：浏览器保留一个匿名学生 id，用于延续曝光记录。
    const providedName = String(body.name || "").trim();
    const anonId = String(body.anonymous_id || "").trim();
    let student;
    if (providedName) {
      student = DB.students.find((s) => s.name === providedName);
      if (!student) {
        student = { id: uid("stu"), name: providedName, created_at: now() };
        DB.students.push(student);
      }
    } else {
      const id = /^stu_[a-z0-9_]{8,64}$/i.test(anonId) ? anonId : `stu_anon_${uid("x").slice(-12)}`;
      student = DB.students.find((s) => s.id === id);
      if (!student) {
        student = { id, name: "匿名同学", created_at: now() };
        DB.students.push(student);
      }
    }
    const { picked, notes } = pickMotherSet(student.id);
    const session = {
      id: uid("ses"),
      student_id: student.id,
      planned_count: picked.length,
      started_at: now(),
      submitted_at: null,
      status: "active",
      invalid_reason: null,
      answered_count: 0,
    };
    DB.sessions.push(session);
    save();
    return { session_id: session.id, student, planned_count: picked.length, items: picked.map(publicItem), notes };
  }

  if (method === "POST" && path === "/api/responses") {
    const session = DB.sessions.find((s) => s.id === body.session_id) || fail("会话不存在");
    upsertResponse(session.id, session.student_id, body);
    return { ok: true };
  }

  if (method === "GET" && path.startsWith("/api/snapshot/")) {
    return snapshot(path.split("/").pop());
  }

  if (method === "POST" && /^\/api\/sessions\/[^/]+\/submit$/.test(path)) {
    return submitSession(path.split("/")[3]);
  }

  if (method === "POST" && path === "/api/probes") {
    return createProbe(body.session_id, body.mother_item_id, body.trigger_reason);
  }

  if (method === "POST" && /^\/api\/probes\/[^/]+\/answer$/.test(path)) {
    return answerProbe(path.split("/")[3], body);
  }

  if (method === "POST" && /^\/api\/attributions\/[^/]+\/self-check$/.test(path)) {
    return selfCheck(path.split("/")[3], body.choice, body.text);
  }

  if (method === "POST" && /^\/api\/attributions\/[^/]+\/teacher-note$/.test(path)) {
    return teacherNote(path.split("/")[3], body.note, body.final_label);
  }

  if (method === "POST" && /^\/api\/attributions\/[^/]+\/recovery$/.test(path)) {
    return recovery(path.split("/")[3]);
  }

  if (method === "GET" && path.startsWith("/api/reports/")) {
    const rep = buildReport(path.split("/").pop()) || fail("会话不存在");
    return rep;
  }

  if (method === "GET" && path === "/api/bank") return bankIndex();
  if (method === "GET" && path === "/api/teacher/queue") return teacherQueue();
  if (method === "GET" && path === "/api/admin/summary") return adminSummary();
  if (method === "GET" && path === "/api/admin/schema") return adminSchema();

  fail(`演示版未实现：${method} ${path}`);
}

export const api = {
  get: (url) => handle("GET", url),
  post: (url, body) => handle("POST", url, body || {}),
};

window.__SAT_DEMO__ = true;
export const demoInfo = { mode: "static", storage: LS_KEY };
