/**
 * index.js —— HTTP 服务 + REST API
 * 无第三方依赖：node:http + node:sqlite，启动即用。
 */
const http = require("node:http");
const zlib = require("node:zlib");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");

const db = require("./db");
const engine = require("./engine");

const PORT = process.env.PORT || 8787;
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const TAXONOMY = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "taxonomy.json"), "utf8"));
const BANK = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "bank.json"), "utf8"));
const SELF_CHECK = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "selfcheck.json"), "utf8"));

/* ---------- 初始化数据 ---------- */
db.seedTaxonomy(TAXONOMY);
db.seedItems(BANK);

/* ---------- 工具 ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

/** 公网隧道带宽很小：文本类响应统一 gzip，页面 ~73KB → ~18KB */
function gzipMaybe(res, payload, type) {
  const ae = (res.req && res.req.headers["accept-encoding"]) || "";
  if (!/\bgzip\b/.test(ae)) return null;
  if (String(payload).length < 1024) return null;
  if (!/(text|json|javascript|svg)/i.test(type)) return null;
  try {
    return zlib.gzipSync(Buffer.from(payload));
  } catch {
    return null;
  }
}

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  const type = headers["Content-Type"] || "application/json; charset=utf-8";
  const head = { "Content-Type": type, "Cache-Control": "no-store", ...headers };
  const gz = gzipMaybe(res, payload, type);
  if (gz) {
    head["Content-Encoding"] = "gzip";
    head["Vary"] = "Accept-Encoding";
  }
  res.writeHead(status, head);
  res.end(gz || payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch { resolve({}); }
    });
  });
}

function withMeta(item) {
  const skill = db.get("SELECT name, topic_id FROM micro_skills WHERE id=?", [item.micro_skill]);
  const topic = db.get("SELECT name FROM topics WHERE id=?", [item.topic_id]);
  return {
    ...item,
    options: JSON.parse(item.options_json),
    micro_skill_name: skill ? skill.name : item.micro_skill,
    topic_name: topic ? topic.name : item.topic_id,
    official_domain: topic ? topic.official_domain : item.official_domain || "",
    official_skill: topic ? topic.official_skill : item.official_skill || "",
    source: {
      test: item.source_test,
      locator: item.source_locator,
      pdf: item.source_pdf,
      answer_pdf: item.answer_pdf,
    },
  };
}

/** 做题时下发给前端：不含答案与解析 */
function publicItem(item) {
  const meta = withMeta(item);
  const { correct_label, rationale, distractor_notes_json, official_note, ...rest } = meta;
  return rest;
}

/** 复核/报告时下发：含答案、逐项错因、官方解析 */
function fullItem(item) {
  const meta = withMeta(item);
  return {
    ...meta,
    official_note: (item.official_note || "").replace(/^[.。·\s]+/, ""),
    distractor_notes: JSON.parse(item.distractor_notes_json || "{}"),
  };
}

function selfCheckFor(microSkill) {
  return SELF_CHECK[microSkill] || SELF_CHECK.default;
}

/* ---------- 路由 ---------- */
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

/* 学生进入 */
route("POST", "/api/session/start", async (req, res, body) => {
  // 学生端默认匿名：浏览器生成一个稳定的 anonymous_id，用来延续曝光记录。
  // 仍保留 name 入参，兼容旧的班级使用方式。
  const name = (body.name || "").trim();
  const anonymousId = (body.anonymous_id || "").trim();
  let student;
  if (name) {
    student = db.get("SELECT * FROM students WHERE name=?", [name]);
    if (!student) {
      const id = db.uid("stu");
      db.run("INSERT INTO students (id,name,created_at) VALUES (?,?,?)", [id, name, db.now()]);
      student = db.get("SELECT * FROM students WHERE id=?", [id]);
    }
  } else {
    const id = /^stu_[a-z0-9_]{8,64}$/i.test(anonymousId) ? anonymousId : db.uid("stu");
    student = db.get("SELECT * FROM students WHERE id=?", [id]);
    if (!student) {
      db.run("INSERT INTO students (id,name,created_at) VALUES (?,?,?)", [id, "匿名同学", db.now()]);
      student = db.get("SELECT * FROM students WHERE id=?", [id]);
    }
  }

  const { picked, notes } = engine.pickMotherSet(student.id, 10);
  if (picked.length < 3) {
    return send(res, 400, { error: "该学生已完成题库内全部母题，暂无未曝光题目可测。请换一位学生或先补充题库。" });
  }

  const sessionId = db.uid("ses");
  db.run("INSERT INTO sessions (id,student_id,planned_count,started_at,status,answered_count) VALUES (?,?,?,?,?,0)",
    [sessionId, student.id, picked.length, db.now(), "active"]);

  for (const p of picked) db.markExposed(student.id, p.item.id, sessionId);
  db.audit(student.name, "session_start", sessionId, { count: picked.length, notes });

  send(res, 200, {
    session_id: sessionId,
    student: { id: student.id, name: student.name },
    planned_count: picked.length,
    notes,
    items: picked.map((p, i) => ({ seq: i + 1, ...publicItem(p.item), substitute: p.substitute })),
  });
});

/* 单题（复核时读取） */
route("GET", "/api/items/:id", async (req, res, body, params) => {
  const item = db.get("SELECT * FROM items WHERE id=?", [params.id]);
  if (!item) return send(res, 404, { error: "题目不存在" });
  send(res, 200, publicItem(item));
});

/* 作答上报 */
route("POST", "/api/responses", async (req, res, body) => {
  const { session_id, item_id, phase = "mother", selected, elapsed_ms = 0, first_view_ms = 0,
    review_count = 0, answer_changes = 0, events = [] } = body;
  const session = db.get("SELECT * FROM sessions WHERE id=?", [session_id]);
  if (!session) return send(res, 404, { error: "会话不存在" });
  const item = db.get("SELECT * FROM items WHERE id=?", [item_id]);
  if (!item) return send(res, 404, { error: "题目不存在" });

  const elapsed = Math.max(0, Math.round(elapsed_ms));
  const isCorrect = selected === item.correct_label ? 1 : 0;
  const isVisibleSample = elapsed >= 3000;
  const invalid_reason = isVisibleSample ? null : `作答 ${elapsed}ms < 3000ms，判为秒选`;

  // 同一会话同一题的作答以最后一次为准（支持回看改答，不产生重复行）
  const prev = db.get("SELECT * FROM responses WHERE session_id=? AND item_id=? AND phase=?", [session_id, item_id, phase]);
  const responseId = prev ? prev.id : db.uid("res");
  const seq = prev ? prev.seq : db.get("SELECT COALESCE(MAX(seq),0)+1 AS s FROM responses WHERE session_id=?", [session_id]).s;
  if (prev) {
    db.run("DELETE FROM answer_events WHERE response_id=?", [prev.id]);
    db.run(`UPDATE responses SET selected_label=?,correct_label=?,is_correct=?,elapsed_ms=?,first_view_ms=?,
            review_count=?,answer_changes=?,is_valid=?,invalid_reason=?,created_at=? WHERE id=?`,
      [selected || null, item.correct_label, isCorrect, elapsed, Math.round(first_view_ms), review_count,
       answer_changes, isVisibleSample ? 1 : 0, invalid_reason, db.now(), responseId]);
  } else {
  db.run(`INSERT INTO responses (id,session_id,student_id,item_id,phase,seq,selected_label,correct_label,is_correct,
          elapsed_ms,first_view_ms,review_count,answer_changes,is_valid,invalid_reason,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [responseId, session_id, session.student_id, item_id, phase, seq, selected || null, item.correct_label,
      isCorrect, elapsed, Math.round(first_view_ms), review_count, answer_changes, isVisibleSample ? 1 : 0,
      invalid_reason, db.now()]);
  }

  for (const ev of events.slice(0, 60)) {
    db.run("INSERT INTO answer_events (id,response_id,type,payload,at_ms,created_at) VALUES (?,?,?,?,?,?)",
      [db.uid("evt"), responseId, ev.type, JSON.stringify(ev.payload || {}), Math.round(ev.at_ms || 0), db.now()]);
  }

  if (phase === "mother") {
    const cnt = db.get("SELECT COUNT(*) AS c FROM responses WHERE session_id=? AND phase='mother'", [session_id]);
    db.run("UPDATE sessions SET answered_count=? WHERE id=?", [cnt.c, session_id]);
    db.markExposed(session.student_id, item_id, session_id);
  }

  send(res, 200, { response_id: responseId, is_valid: isVisibleSample, invalid_reason });
});

/* 早期反馈快照：答到第 4 题即可拿到第一条有效反馈 */
route("GET", "/api/snapshot/:session_id", async (req, res, body, params) => {
  const rows = db.all(
    "SELECT r.*, i.topic_id, i.micro_skill, i.lexical_load, i.syntactic_complexity, i.rationale, i.skill_group, m.name AS micro_skill_name " +
    "FROM responses r JOIN items i ON i.id=r.item_id LEFT JOIN micro_skills m ON m.id=i.micro_skill WHERE r.session_id=? AND r.phase='mother' ORDER BY r.seq",
    [params.session_id]);
  if (rows.length < 4) return send(res, 200, { ready: false, answered: rows.length });

  const validRows = rows.filter((r) => r.is_valid === 1);
  const slowest = validRows.slice().sort((a, b) => b.elapsed_ms - a.elapsed_ms)[0];
  const firstWrong = validRows.find((r) => r.is_correct === 0);
  const invalid = rows.filter((r) => r.is_valid === 0);

  const signals = [];
  if (firstWrong) {
    signals.push({
      type: "wrong",
      title: "第一处值得看的地方",
      text: `你在「${firstWrong.micro_skill_name || firstWrong.micro_skill}」这个考点上第一次没选对。先记住这里，做完后我们会用一道更简单的同考点题再确认。`,
      micro_skill: firstWrong.micro_skill,
    });
  }
  if (slowest) {
    signals.push({
      type: "time",
      title: "停留最久的一题",
      text: `第 ${slowest.seq} 题你用了 ${(slowest.elapsed_ms / 1000).toFixed(1)} 秒，回看 ${slowest.review_count} 次${
        slowest.is_correct ? "，最终还是做对了" : "，仍然选错"}。说明你在这里犹豫过，报告会结合追问一起看。`,
    });
  }
  if (invalid.length) {
    signals.push({
      type: "invalid",
      title: "有题没计入分析",
      text: `${invalid.length} 题作答不到 3 秒：可以看解析，但不会计入这次分析。`,
    });
  }

  send(res, 200, {
    ready: true,
    answered: rows.length,
    accuracy: validRows.length ? +(validRows.filter((r) => r.is_correct).length / validRows.length).toFixed(3) : null,
    signals,
  });
});

/* 交卷 */
route("POST", "/api/sessions/:id/submit", async (req, res, body, params) => {
  const session = db.get("SELECT * FROM sessions WHERE id=?", [params.id]);
  if (!session) return send(res, 404, { error: "会话不存在" });

  const answers = db.all(
    "SELECT r.*, i.topic_id, i.micro_skill, i.skill_group, i.tier FROM responses r JOIN items i ON i.id=r.item_id " +
    "WHERE r.session_id=? AND r.phase='mother' ORDER BY r.seq", [session.id]);

  const answered = answers.length;
  const half = Math.ceil(session.planned_count / 2);
  let status = "submitted";
  let invalidReason = null;
  if (answered < half) {
    status = "invalid";
    invalidReason = `计划 ${session.planned_count} 题，实际作答 ${answered} 题（不足一半），本次样本不计入正式档案`;
  }

  db.run("UPDATE sessions SET status=?, invalid_reason=?, submitted_at=?, answered_count=? WHERE id=?",
    [status, invalidReason, db.now(), answered, session.id]);
  db.audit(session.student_id, "session_submit", session.id, { answered, status });

  const review = answers.map((r) => {
    const item = fullItem(db.get("SELECT * FROM items WHERE id=?", [r.item_id]));
    return {
      response_id: r.id,
      seq: r.seq,
      item,
      selected: r.selected_label,
      is_correct: r.is_correct === 1,
      is_valid: r.is_valid === 1,
      invalid_reason: r.invalid_reason,
      elapsed_ms: r.elapsed_ms,
      first_view_ms: r.first_view_ms,
      review_count: r.review_count,
      answer_changes: r.answer_changes,
      self_check: selfCheckFor(item.micro_skill),
    };
  });

  // 高正确率下的单点失误也要强触发探针
  const validAnswers = review.filter((r) => r.is_valid);
  const accuracy = validAnswers.length ? validAnswers.filter((r) => r.is_correct).length / validAnswers.length : 0;
  const highAccuracy = accuracy >= 0.9;
  for (const r of review) {
    r.trigger_reason = highAccuracy && !r.is_correct ? "high_accuracy_slip" : "wrong_probe";
    r.probe_required = status !== "invalid" && !r.is_correct && r.is_valid;
  }

  send(res, 200, {
    session: db.get("SELECT * FROM sessions WHERE id=?", [session.id]),
    accuracy,
    high_accuracy: highAccuracy,
    review,
  });
});

/* 发起变体探针 */
route("POST", "/api/probes", async (req, res, body) => {
  const { session_id, mother_item_id, trigger_reason = "wrong_probe" } = body;
  const session = db.get("SELECT * FROM sessions WHERE id=?", [session_id]);
  if (!session) return send(res, 404, { error: "会话不存在" });
  const mother = db.get("SELECT * FROM items WHERE id=?", [mother_item_id]);
  if (!mother) return send(res, 404, { error: "母题不存在" });

  const existing = db.get("SELECT * FROM attributions WHERE session_id=? AND mother_item_id=?", [session_id, mother_item_id]);
  if (existing && existing.variant_item_id) {
    const v = db.get("SELECT * FROM items WHERE id=?", [existing.variant_item_id]);
    return send(res, 200, {
      attribution_id: existing.id,
      variant: v ? publicItem(v) : null,
      select: v ? engine.describeSelection(mother, v) : null,
      reused: true,
    });
  }

  const pick = engine.pickVariant(mother, session.student_id);
  if (!pick) {
    return send(res, 200, { unavailable: true, reason: "该考点族内已无未曝光的变体题，探针无法继续" });
  }

  const attrId = existing ? existing.id : db.uid("att");
  if (!existing) {
    db.run(`INSERT INTO attributions (id,session_id,student_id,mother_item_id,variant_item_id,behavior_branch,hypothesis,
            confidence,trigger_reason,locked,created_at) VALUES (?,?,?,?,?,?,?,?,?,0,?)`,
      [attrId, session_id, session.student_id, mother_item_id, pick.item.id, "pending", "pending", "initial", trigger_reason, db.now()]);
  } else {
    db.run("UPDATE attributions SET variant_item_id=? WHERE id=?", [pick.item.id, attrId]);
  }

  db.markExposed(session.student_id, pick.item.id, session_id);
  db.audit(session.student_id, "probe_issue", attrId, { mother: mother_item_id, variant: pick.item.id, score: pick.score });

  send(res, 200, {
    attribution_id: attrId,
    variant: publicItem(pick.item),
    select: engine.describeSelection(mother, pick.item),
  });
});

/* 变体作答 → 生成初步归因 */
route("POST", "/api/probes/:id/answer", async (req, res, body, params) => {
  const attribution = db.get("SELECT * FROM attributions WHERE id=?", [params.id]);
  if (!attribution) return send(res, 404, { error: "归因记录不存在" });
  const { selected, elapsed_ms = 0, first_view_ms = 0, review_count = 0, answer_changes = 0, events = [] } = body;

  const variant = db.get("SELECT * FROM items WHERE id=?", [attribution.variant_item_id]);
  const mother = db.get("SELECT * FROM items WHERE id=?", [attribution.mother_item_id]);
  const elapsed = Math.max(0, Math.round(elapsed_ms));
  const isCorrect = selected === variant.correct_label ? 1 : 0;
  const isVisibleSample = elapsed >= 3000;

  const seqRow = db.get("SELECT COALESCE(MAX(seq),0)+1 AS s FROM responses WHERE session_id=?", [attribution.session_id]);
  const responseId = db.uid("res");
  db.run(`INSERT INTO responses (id,session_id,student_id,item_id,phase,seq,selected_label,correct_label,is_correct,
          elapsed_ms,first_view_ms,review_count,answer_changes,is_valid,invalid_reason,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [responseId, attribution.session_id, attribution.student_id, variant.id, "variant", seqRow.s, selected || null,
      variant.correct_label, isCorrect, elapsed, Math.round(first_view_ms), review_count, answer_changes,
      isVisibleSample ? 1 : 0, isVisibleSample ? null : `作答 ${elapsed}ms < 3000ms，判为秒选`, db.now()]);
  for (const ev of events.slice(0, 60)) {
    db.run("INSERT INTO answer_events (id,response_id,type,payload,at_ms,created_at) VALUES (?,?,?,?,?,?)",
      [db.uid("evt"), responseId, ev.type, JSON.stringify(ev.payload || {}), Math.round(ev.at_ms || 0), db.now()]);
    }

  if (!isVisibleSample) {
    return send(res, 200, {
      invalid: true,
      reason: "变体作答不足 3 秒，视为秒选：本次不作归因证据，需要正常速度重做一道变体题。",
    });
  }

  const h = engine.initialHypothesis(mother, variant, isCorrect === 1);
  db.run(`UPDATE attributions SET behavior_branch=?, hypothesis=?, confidence='initial',
          variant_selected=?, variant_is_correct=?, variant_answered_at=? WHERE id=?`,
    [h.branch, h.hypothesis, selected || null, isCorrect, db.now(), attribution.id]);
  db.audit(attribution.student_id, "probe_answer", attribution.id, { correct: !!isCorrect, hypothesis: h.hypothesis });

  send(res, 200, {
    invalid: false,
    is_correct: !!isCorrect,
    correct_label: variant.correct_label,
    hypothesis: h.hypothesis,
    hypothesis_text: engine.HYPOTHESIS_TEXT[h.hypothesis],
    branch: h.branch,
    rationale: variant.rationale,
    official_note: variant.official_note,
    self_check: selfCheckFor(mother.micro_skill),
    attribution_id: attribution.id,
  });
});

/* 学生自述 */
route("POST", "/api/attributions/:id/self-check", async (req, res, body, params) => {
  const a = db.get("SELECT * FROM attributions WHERE id=?", [params.id]);
  if (!a) return send(res, 404, { error: "归因记录不存在" });
  const { choice, text = "" } = body;
  db.run("UPDATE attributions SET self_check_choice=?, self_check_text=?, self_check_at=? WHERE id=?",
    [choice || null, text, db.now(), a.id]);

  const updated = db.get("SELECT * FROM attributions WHERE id=?", [a.id]);
  const rec = engine.reconcile(updated.hypothesis, updated.self_check_choice);
  db.run("UPDATE attributions SET reconcile_status=?, reconcile_note=? WHERE id=?", [rec.status, rec.note, a.id]);
  finalizeIfReady(updated.id);

  send(res, 200, { ...rec, attribution: db.get("SELECT * FROM attributions WHERE id=?", [a.id]) });
});

/* 教师追问 */
route("POST", "/api/attributions/:id/teacher-note", async (req, res, body, params) => {
  const a = db.get("SELECT * FROM attributions WHERE id=?", [params.id]);
  if (!a) return send(res, 404, { error: "归因记录不存在" });
  const { note = "", final_label = null } = body;
  db.run("UPDATE attributions SET teacher_note=?, teacher_note_at=?, final_label=COALESCE(?, final_label) WHERE id=?",
    [note, db.now(), final_label, a.id]);
  const rec2 = engine.reconcile(a.hypothesis, a.self_check_choice);
  db.run("UPDATE attributions SET reconcile_status=?, reconcile_note=? WHERE id=?", [rec2.status, rec2.note, a.id]);
  finalizeIfReady(a.id);
  db.audit("teacher", "teacher_note", a.id, { note, final_label });
  send(res, 200, { attribution: db.get("SELECT * FROM attributions WHERE id=?", [a.id]) });
});

function finalizeIfReady(attrId) {
  const a = db.get("SELECT * FROM attributions WHERE id=?", [attrId]);
  if (!a || !a.self_check_choice || !a.teacher_note) {
    db.run("UPDATE attributions SET locked=0 WHERE id=?", [attrId]);
    return;
  }
  const rec = engine.reconcile(a.hypothesis, a.self_check_choice);
  const label = a.final_label || rec.final_label || engine.HYPOTHESIS_TEXT[a.hypothesis];
  db.run("UPDATE attributions SET locked=1, final_label=?, confidence='confirmed' WHERE id=?", [label, attrId]);
}

/* 恢复训练方案 */
route("POST", "/api/attributions/:id/recovery", async (req, res, body, params) => {
  const a = db.get("SELECT * FROM attributions WHERE id=?", [params.id]);
  if (!a) return send(res, 404, { error: "归因记录不存在" });
  const existing = db.get("SELECT * FROM recovery_plans WHERE attribution_id=?", [a.id]);
  if (existing) {
    return send(res, 200, {
      plan: {
        id: existing.id,
        path_type: existing.path_type,
        note: existing.note,
        steps: engine.hydratePlanSteps(existing.steps_json),
      },
    });
  }

  const path_ = engine.buildRecoveryPath(a, TAXONOMY.rule_cards);
  const planId = db.uid("plan");
  db.run("INSERT INTO recovery_plans (id,attribution_id,session_id,student_id,path_type,steps_json,note,created_at) VALUES (?,?,?,?,?,?,?,?)",
    [planId, a.id, a.session_id, a.student_id, path_.path_type, JSON.stringify(path_.steps), [path_.shortage, path_.note].filter(Boolean).join("；") || null, db.now()]);

  const steps = path_.steps.map((s) =>
    s.kind === "item" ? { ...s, item: publicItem(db.get("SELECT * FROM items WHERE id=?", [s.item_id])) } : s);
  send(res, 200, { plan: { id: planId, path_type: path_.path_type, steps, note: [path_.shortage, path_.note].filter(Boolean).join("；") || null } });
});

/* 报告 */
route("GET", "/api/reports/:id", async (req, res, body, params) => {
  const report = engine.buildReport(params.id);
  if (!report) return send(res, 404, { error: "会话不存在" });
  const attrDetail = report.attributions.map((a) => {
    const mother = fullItem(db.get("SELECT * FROM items WHERE id=?", [a.mother_item_id]));
    const variant = a.variant_item_id ? fullItem(db.get("SELECT * FROM items WHERE id=?", [a.variant_item_id])) : null;
    return {
      ...a,
      mother: { id: mother.id, micro_skill: mother.micro_skill, micro_skill_name: mother.micro_skill_name, stem: mother.stem },
      variant: variant ? { id: variant.id, micro_skill: variant.micro_skill, stem: variant.stem } : null,
      self_check_question: variant ? selfCheckFor(mother.micro_skill) : null,
    };
  });
  send(res, 200, { ...report, attributions: attrDetail });
});

/* 题库浏览 */
route("GET", "/api/bank", async (req, res) => {
  const topics = db.all("SELECT * FROM topics ORDER BY sort");
  const skills = db.all("SELECT * FROM micro_skills");
  const items = db.all("SELECT * FROM items ORDER BY skill_group, tier");
  const skillName = Object.fromEntries(skills.map((x) => [x.id, x.name]));
  send(res, 200, {
    topics,
    skills,
    // 公开接口不下发答案与解析：正确答案只在对答案、复核、报告、导出时按需返回
    // 只给索引级元数据：题干正文由 /api/items/:id 按需取，避免一次传输过大
    items: items.map((i) => ({
      id: i.id,
      micro_skill: i.micro_skill,
      topic_id: i.topic_id,
      tier: i.tier,
      lexical_load: i.lexical_load,
      syntactic_complexity: i.syntactic_complexity,
      micro_skill_name: skillName[i.micro_skill] || i.micro_skill,
    })),
    source_files: {
      question_pdf: "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-digital.pdf",
      answer_pdf: "https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-answers-digital.pdf",
    },
  });
});

/* 教师追问台 */
route("GET", "/api/teacher/queue", async (req, res) => {
  const rows = db.all(
    "SELECT a.*, s.name AS student_name, t.name AS topic_name, m.name AS skill_name " +
    "FROM attributions a JOIN students s ON s.id=a.student_id " +
    "JOIN items i ON i.id=a.mother_item_id JOIN topics t ON t.id=i.topic_id JOIN micro_skills m ON m.id=i.micro_skill " +
    "ORDER BY a.created_at DESC LIMIT 50");
  send(res, 200, { queue: rows });
});

/* 后台数据总览 */
route("GET", "/api/admin/summary", async (req, res) => {
  const counts = {};
  for (const t of ["students", "sessions", "responses", "answer_events", "exposures", "attributions", "recovery_plans", "items"])
    counts[t] = db.get(`SELECT COUNT(*) AS c FROM ${t}`).c;
  const recent = db.all(
    "SELECT s.id, s.name, ss.status, ss.answered_count, ss.planned_count, ss.started_at " +
    "FROM students s LEFT JOIN sessions ss ON ss.student_id=s.id ORDER BY ss.started_at DESC LIMIT 12");
  send(res, 200, { counts, recent, db_path: db.DB_PATH, taxonomy: TAXONOMY });
});

/* 导出 */
route("GET", "/api/admin/schema", async (req, res) => {
  const tables = db.all("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const out = tables.map((t) => ({
    name: t.name,
    ddl: t.sql,
    rows: db.get(`SELECT COUNT(*) AS c FROM ${t.name}`).c,
    columns: db.all(`PRAGMA table_info(${t.name})`).map((c) => ({ name: c.name, type: c.type, pk: c.pk })),
  }));
  send(res, 200, { db_path: db.DB_PATH, tables: out });
});

route("GET", "/api/export/json", async (req, res) => {
  const dump = {
    exported_at: db.now(),
    students: db.all("SELECT * FROM students"),
    sessions: db.all("SELECT * FROM sessions"),
    responses: db.all("SELECT * FROM responses"),
    answer_events: db.all("SELECT * FROM answer_events"),
    exposures: db.all("SELECT * FROM exposures"),
    attributions: db.all("SELECT * FROM attributions"),
    recovery_plans: db.all("SELECT * FROM recovery_plans"),
  };
  send(res, 200, dump, { "Content-Disposition": `attachment; filename="sat-diagnostic-${Date.now()}.json"` });
});

route("GET", "/api/export/csv", async (req, res) => {
  const rows = db.all(
    "SELECT r.id AS response_id, r.created_at, s.name AS student_name, r.session_id, r.phase, r.seq, r.item_id, " +
    "i.source_test, i.source_locator, i.topic_id, i.micro_skill, i.tier, r.selected_label, r.correct_label, " +
    "r.is_correct, r.elapsed_ms, r.first_view_ms, r.review_count, r.answer_changes, r.is_valid, r.invalid_reason, " +
    "a.id AS attribution_id, a.variant_item_id, a.variant_is_correct, a.behavior_branch, a.hypothesis, a.trigger_reason, " +
    "a.self_check_choice, a.self_check_text, a.reconcile_status, a.teacher_note, a.locked, a.final_label " +
    "FROM responses r JOIN students s ON s.id=r.student_id JOIN items i ON i.id=r.item_id " +
    "LEFT JOIN attributions a ON a.mother_item_id=r.item_id AND a.session_id=r.session_id " +
    "ORDER BY r.created_at");

  // 选项级轨迹压成一列：每次点击/划线都带相对时间，Excel 里可逐行回放
  const events = db.all("SELECT response_id, type, payload, at_ms FROM answer_events ORDER BY at_ms");
  const trace = {};
  for (const ev of events) {
    (trace[ev.response_id] ||= []).push(`${ev.type}@${ev.at_ms}ms ${ev.payload}`);
  }
  const withTrace = rows.map((r) => ({ ...r, events_trace: (trace[r.response_id] || []).join(" | ") }));

  const cols = ["created_at", "student_name", "session_id", "phase", "seq", "item_id", "source_test", "source_locator",
    "topic_id", "micro_skill", "tier", "selected_label", "correct_label", "is_correct", "elapsed_ms", "first_view_ms",
    "review_count", "answer_changes", "is_valid", "invalid_reason", "attribution_id", "variant_item_id",
    "variant_is_correct", "behavior_branch", "hypothesis", "trigger_reason", "self_check_choice", "self_check_text",
    "reconcile_status", "teacher_note", "locked", "final_label", "events_trace"];
  const csvEsc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v).replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const csv = "\uFEFF" + [cols.join(","), ...withTrace.map((r) => cols.map((c) => csvEsc(r[c])).join(","))].join("\n");
  send(res, 200, csv, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="sat-diagnostic-log-${Date.now()}.csv"`,
  });
});

/* 静态文件 */
function serveStatic(req, res, pathname) {
  let filePath = pathname === "/" ? "/index.html" : pathname;
  const full = path.join(PUBLIC_DIR, path.normalize(filePath).replace(/^(\.\.[/\\])+/, ""));
  if (!full.startsWith(PUBLIC_DIR)) return send(res, 403, { error: "forbidden" });
  fs.readFile(full, (err, data) => {
    if (err) return send(res, 404, { error: "not found" });
    const type = MIME[path.extname(full)] || "application/octet-stream";
    const head = { "Content-Type": type, "Cache-Control": "no-cache" };
    const gz = gzipMaybe(res, data.toString("utf8"), type);
    if (gz) {
      head["Content-Encoding"] = "gzip";
      head["Vary"] = "Accept-Encoding";
    }
    res.writeHead(200, head);
    res.end(gz || data);
  });
}

/* ---------- 启动 ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);

  if (!pathname.startsWith("/api/")) return serveStatic(req, res, pathname);

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = matchPath(r.pattern, pathname);
    if (m) {
      const body = req.method === "POST" ? await readBody(req) : {};
      try {
        return await r.handler(req, res, body, m);
      } catch (err) {
        console.error(err);
        return send(res, 500, { error: err.message });
      }
    }
  }
  send(res, 404, { error: `no route for ${pathname}` });
});

function matchPath(pattern, pathname) {
  const p = pattern.split("/").filter(Boolean);
  const a = pathname.split("/").filter(Boolean);
  if (p.length !== a.length) return null;
  const params = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) params[p[i].slice(1)] = a[i];
    else if (p[i] !== a[i]) return null;
  }
  return params;
}

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[sat-diagnostic] http://127.0.0.1:${PORT}  db=${db.DB_PATH}`);
});
