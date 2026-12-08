/**
 * db.js —— SQLite 数据层
 * 说明：使用 Node 内置 node:sqlite（无需编译依赖）。数据库文件落在 data/app.db。
 * 换成 Postgres / Supabase 时，只需替换本文件的 query/run 实现，上层 API 不用改。
 */
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "app.db");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  official_domain TEXT NOT NULL,
  official_skill TEXT NOT NULL,
  sort INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS micro_skills (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL REFERENCES topics(id),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  skill_group TEXT NOT NULL,
  micro_skill TEXT NOT NULL REFERENCES micro_skills(id),
  topic_id TEXT NOT NULL REFERENCES topics(id),
  tier TEXT NOT NULL,              -- mother / easy / parallel
  difficulty TEXT NOT NULL,
  passage TEXT NOT NULL,
  stem TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_label TEXT NOT NULL,
  lexical_load INTEGER NOT NULL,
  syntactic_complexity INTEGER NOT NULL,
  word_count INTEGER NOT NULL,
  rationale TEXT NOT NULL,
  distractor_notes_json TEXT NOT NULL,
  official_note TEXT,
  source_test TEXT NOT NULL,
  source_locator TEXT NOT NULL,
  source_pdf TEXT NOT NULL,
  answer_pdf TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES students(id),
  planned_count INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  submitted_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',   -- active / submitted / invalid
  invalid_reason TEXT,
  answered_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS responses (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  student_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id),
  phase TEXT NOT NULL,             -- mother / variant / recovery_easy / recovery_parallel
  seq INTEGER NOT NULL,
  selected_label TEXT,
  correct_label TEXT NOT NULL,
  is_correct INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL,
  first_view_ms INTEGER NOT NULL,
  review_count INTEGER NOT NULL DEFAULT 0,
  answer_changes INTEGER NOT NULL DEFAULT 0,
  is_valid INTEGER NOT NULL DEFAULT 1,
  invalid_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS answer_events (
  id TEXT PRIMARY KEY,
  response_id TEXT NOT NULL REFERENCES responses(id),
  type TEXT NOT NULL,              -- select / switch / strike / strike_undo / flag / view / leave
  payload TEXT,
  at_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exposures (
  student_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  times_seen INTEGER NOT NULL DEFAULT 1,
  last_session_id TEXT,
  is_exposed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (student_id, item_id)
);

CREATE TABLE IF NOT EXISTS attributions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  student_id TEXT NOT NULL,
  mother_item_id TEXT NOT NULL,
  variant_item_id TEXT,
  behavior_branch TEXT NOT NULL,   -- mother_wrong_variant_right / mother_wrong_variant_wrong
  hypothesis TEXT NOT NULL,        -- lexical / syntax / core_rule / mixed
  confidence TEXT NOT NULL DEFAULT 'initial',
  trigger_reason TEXT NOT NULL,    -- wrong_probe / high_accuracy_slip
  self_check_choice TEXT,
  self_check_text TEXT,
  self_check_at TEXT,
  variant_selected TEXT,
  variant_is_correct INTEGER,
  variant_answered_at TEXT,
  reconcile_status TEXT,
  reconcile_note TEXT,
  teacher_note TEXT,
  teacher_note_at TEXT,
  final_label TEXT,
  locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recovery_plans (
  id TEXT PRIMARY KEY,
  attribution_id TEXT NOT NULL REFERENCES attributions(id),
  session_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  path_type TEXT NOT NULL,         -- lexical_syntax / core_rule
  steps_json TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  payload TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_responses_student ON responses(student_id);
CREATE INDEX IF NOT EXISTS idx_responses_session ON responses(session_id);
CREATE INDEX IF NOT EXISTS idx_attr_student ON attributions(student_id);
CREATE INDEX IF NOT EXISTS idx_exposure_lookup ON exposures(student_id, item_id);
`;

db.exec(SCHEMA);

/* 轻量迁移：已存在的库缺列时自动补，避免升级丢数据 */
const MIGRATIONS = [
  ["attributions", "variant_selected", "TEXT"],
  ["attributions", "variant_is_correct", "INTEGER"],
  ["attributions", "variant_answered_at", "TEXT"],
  ["attributions", "reconcile_status", "TEXT"],
  ["attributions", "reconcile_note", "TEXT"],
];
for (const [table, col, type] of MIGRATIONS) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}

/* ---------------- 通用 helpers ---------------- */
const now = () => new Date().toISOString();
const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function run(sql, params = []) {
  return db.prepare(sql).run(...params);
}
function get(sql, params = []) {
  return db.prepare(sql).get(...params);
}
function all(sql, params = []) {
  return db.prepare(sql).all(...params);
}

/* ---------------- 题库与分类法初始化 ---------------- */
function seedTaxonomy(taxonomy) {
  // 用 upsert 而不是先清空：已有作答记录通过外键引用这些行，清空会破坏历史档案
  for (const t of taxonomy.topics) {
    run(`INSERT INTO topics (id,name,official_domain,official_skill,sort) VALUES (?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, official_domain=excluded.official_domain,
         official_skill=excluded.official_skill, sort=excluded.sort`,
      [t.id, t.name, t.official_domain, t.official_skill, t.order]);
    for (const s of t.skills) {
      run(`INSERT INTO micro_skills (id,topic_id,name,active) VALUES (?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET topic_id=excluded.topic_id, name=excluded.name, active=excluded.active`,
        [s.id, t.id, s.name, s.active ? 1 : 0]);
    }
  }
}

function seedItems(items) {
  for (const it of items) {
    run(`INSERT INTO items (id,skill_group,micro_skill,topic_id,tier,difficulty,passage,stem,options_json,
        correct_label,lexical_load,syntactic_complexity,word_count,rationale,distractor_notes_json,official_note,
        source_test,source_locator,source_pdf,answer_pdf)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET skill_group=excluded.skill_group, micro_skill=excluded.micro_skill,
        topic_id=excluded.topic_id, tier=excluded.tier, difficulty=excluded.difficulty, passage=excluded.passage,
        stem=excluded.stem, options_json=excluded.options_json, correct_label=excluded.correct_label,
        lexical_load=excluded.lexical_load, syntactic_complexity=excluded.syntactic_complexity,
        word_count=excluded.word_count, rationale=excluded.rationale,
        distractor_notes_json=excluded.distractor_notes_json, official_note=excluded.official_note,
        source_test=excluded.source_test, source_locator=excluded.source_locator,
        source_pdf=excluded.source_pdf, answer_pdf=excluded.answer_pdf`,
      [it.id, it.skill_group, it.micro_skill, it.topic_id, it.tier, it.difficulty, it.passage, it.stem,
       JSON.stringify(it.options), it.correct, it.lexical_load, it.syntactic_complexity, it.word_count,
       it.rationale, JSON.stringify(it.distractor_notes || {}), it.official_note || "",
       it.source.test, it.source.locator, it.source.pdf, it.source.answer_pdf]);
  }
}

/* ---------------- 曝光表 ---------------- */
function markExposed(studentId, itemId, sessionId) {
  const exist = get("SELECT * FROM exposures WHERE student_id=? AND item_id=?", [studentId, itemId]);
  if (exist) {
    run("UPDATE exposures SET last_seen_at=?, times_seen=times_seen+1, last_session_id=?, is_exposed=1 WHERE student_id=? AND item_id=?",
      [now(), sessionId, studentId, itemId]);
  } else {
    run("INSERT INTO exposures (student_id,item_id,first_seen_at,last_seen_at,times_seen,last_session_id,is_exposed) VALUES (?,?,?,?,1,?,1)",
      [studentId, itemId, now(), now(), sessionId]);
  }
}
function isExposed(studentId, itemId) {
  const row = get("SELECT is_exposed FROM exposures WHERE student_id=? AND item_id=?", [studentId, itemId]);
  return !!row && row.is_exposed === 1;
}

function audit(actor, action, target, payload) {
  run("INSERT INTO audit_log (id,actor,action,target,payload,created_at) VALUES (?,?,?,?,?,?)",
    [uid("log"), actor, action, target || "", JSON.stringify(payload || {}), now()]);
}

module.exports = { db, run, get, all, now, uid, seedTaxonomy, seedItems, markExposed, isExposed, audit, DB_PATH };
