/** report.js —— 双层能力画像（属性层 / 归因层分开呈现）+ 阶梯式恢复训练 */
import { esc, fmtSec, pct, badge, pathBucket, tierLabel } from "../ui.js";

const plans = {};
const openPlans = new Set();

export async function render(app) {
  const sid =
    (app.state.session && app.state.session.id) ||
    app.state.reportSessionId ||
    localStorage.getItem("last_session");
  if (!sid) {
    app.root.innerHTML = `<div class="empty">还没有任何测评数据。<br/>零数据状态下不会生成学习计划。<br/><br/><a class="btn primary" href="#/">先做一次 10 题诊断</a></div>`;
    return;
  }
  app.state.reportSessionId = sid;

  let report, bank;
  try {
    [report, bank] = await Promise.all([app.api.get(`/api/reports/${sid}`), app.api.get("/api/bank")]);
  } catch (err) {
    app.root.innerHTML = `<div class="empty">${esc(err.message)}<br/><br/><a class="btn" href="#/teacher">去教师追问台</a></div>`;
    return;
  }

  const skillMap = {};
  (bank.skills || []).forEach((s) => (skillMap[s.id] = s));
  const topicMap = {};
  (bank.topics || []).forEach((t) => (topicMap[t.id] = t));

  const s = report.summary;
  const attrs = report.attributions || [];
  attrs.forEach((a) => {
    if (a.plan) plans[a.id] = a.plan;
  });
  const locked = attrs.filter((a) => a.locked);
  const pending = attrs.filter((a) => !a.locked);
  const buckets = {};
  attrs.forEach((a) => {
    const b = pathBucket(a.locked ? a.final_label || a.hypothesis : a.hypothesis);
    buckets[b.key] = (buckets[b.key] || 0) + 1;
  });

  const layer1Rows = (report.layer1 || []).slice().sort((x, y) => {
    const tx = topicMap[x.topic_id]?.sort ?? 99;
    const ty = topicMap[y.topic_id]?.sort ?? 99;
    return tx - ty || String(x.micro_skill).localeCompare(String(y.micro_skill));
  });

  app.root.innerHTML = `
  <div class="page-head">
    <h1>${esc(report.student.name)} 的能力画像</h1>
    <p>${esc(fmtDate(report.started_at))} 开测 · 有效作答 ${s.valid}/${s.total} 题 · 平均 ${s.avg_seconds ?? "—"} 秒/题${
      s.status === "invalid" ? ` · <span style="color:var(--accent)">样本无效：${esc(s.invalid_reason || "")}</span>` : ""
    }</p>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat"><div class="k">有效正确率</div><div class="v">${pct(s.accuracy)}</div><div class="n">${s.correct} / ${s.valid} 题</div></div>
    <div class="stat"><div class="k">已锁定归因</div><div class="v">${locked.length}<span style="font-size:14px;color:var(--muted)"> / ${attrs.length}</span></div><div class="n">需学生自述 + 教师追问双签</div></div>
    <div class="stat"><div class="k">无效样本</div><div class="v">${s.invalid}</div><div class="n">秒选不入档、不参与归因</div></div>
  </div>

  ${s.status === "invalid"
      ? `<div class="card" style="margin-bottom:18px;border-color:var(--line);background:transparent"><strong style="color:var(--accent)">本次样本无效</strong><p style="font-size:13.5px;color:var(--ink-2);margin:6px 0 0">${esc(
          s.invalid_reason || "作答不足一半"
        )}。无效样本不生成学习计划，也不写入正式历史档案——这是防止「提前交卷」污染诊断。</p></div>`
      : ""}

  <section class="card layer-1">
    <div class="card-head">
      <h3>第一层 · 题目属性层</h3>
      <span class="sub">按 Topic / SubTopic 统计正确率与平均用时</span>
    </div>
    ${layer1Rows.length
      ? `<div class="tbl-scroll"><table class="table table-fixed">
      <thead><tr><th style="width:112px">主题</th><th>微技能（SubTopic）</th><th style="width:100px">做对 / 作答</th><th style="width:150px">正确率</th><th style="width:78px">平均用时</th></tr></thead>
      <tbody>
      ${layer1Rows
        .map((row) => {
          const t = topicMap[row.topic_id];
          const sk = skillMap[row.micro_skill];
          return `<tr>
            <td><span class="badge blue">${esc(row.topic_id)}</span> ${esc(t ? t.name : row.topic_id)}</td>
            <td>${esc(sk ? sk.name : row.micro_skill)}<span class="sub" style="display:block;color:var(--muted);font-size:11.5px">${esc(
            row.micro_skill
          )}</span></td>
            <td>${row.correct} / ${row.attempts}</td>
            <td><div class="bar-inline"><div class="bar-track"><i class="b1" style="width:${Math.round(row.accuracy * 100)}%"></i></div><span>${pct(
            row.accuracy
          )}</span></div></td>
            <td>${row.avg_seconds}s</td>
          </tr>`;
        })
        .join("")}
      </tbody></table></div>
      <div class="split-note">这一层只说「这批题做成什么样」，不做能力概率推断。样本量小（每题 1–2 次作答）时，百分比只作相对参考。</div>`
      : `<div class="empty">没有有效作答记录。</div>`}
  </section>

  <section class="card layer-2" style="margin-top:18px">
    <div class="card-head">
      <h3>第二层 · 病理归因层</h3>
      <span class="sub">只统计探针结论的分布，不与正确率合成</span>
    </div>
    ${attrs.length
      ? `<div class="bar-list">
        ${["lexical", "syntax", "mixed", "core_rule", "logic"]
          .filter((k) => buckets[k])
          .map((k) => {
            const meta = pathBucket(k);
            const n = buckets[k];
            return `<div class="bar-row"><span class="bl" style="width:170px">${esc(meta.name)}</span>
              <div class="bar-track"><i class="b2" style="width:${Math.round((n / attrs.length) * 100)}%"></i></div>
              <span>${n} 处 · ${Math.round((n / attrs.length) * 100)}%</span>
              <span class="hintline" style="width:auto;color:var(--muted)">${esc(meta.note)}</span></div>`;
          })
          .join("")}
      </div>
      <div class="split-note">归因层不是分数，是「卡点类型」。系统只提供初步证据：${pending.length} 处仍在等教师追问或学生自述，未锁定前不作为结论。</div>`
      : `<div class="empty">本次没有触发探针（没有错题，或错题均为无效样本）。</div>`}
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head">
      <h3>归因明细与阶梯恢复训练</h3>
      <span class="sub">核心规则不会 → 先看规则卡片；词汇/句法卡壳 → 先降维再回原难度</span>
    </div>
    ${attrs.length ? attrs.map((a) => attrRow(a, plans)).join("") : `<div class="empty">暂无归因记录。</div>`}
  </section>

  <div class="qfoot" style="margin-top:22px">
    <span class="hintline">导出为全量明细，包含每一题的选项轨迹、耗时、曝光与归因日志。</span>
    <div style="display:flex;gap:8px">
      <a class="btn" href="/api/export/csv?session_id=${encodeURIComponent(sid)}">导出 CSV</a>
      <a class="btn" href="/api/export/json?session_id=${encodeURIComponent(sid)}">导出 JSON</a>
      <a class="btn" href="#/teacher">教师追问台 →</a>
    </div>
  </div>`;

  app.root.querySelectorAll("[data-plan]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.plan;
      if (plans[id]) {
        if (openPlans.has(id)) openPlans.delete(id);
        else openPlans.add(id);
        render(app);
        return;
      }
      btn.disabled = true;
      try {
        const res = await app.api.post(`/api/attributions/${id}/recovery`, {});
        plans[id] = res.plan;
        openPlans.add(id);
        render(app);
      } catch (err) {
        app.toast(err.message);
        btn.disabled = false;
      }
    });
  });
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(
    d.getHours()
  ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const SELF_TEXT = { A: "词汇不认识", B: "句子没拆开", C: "规则本身不会", D: "逻辑关系读反" };

function attrRow(a, plans) {
  const b = pathBucket(a.locked ? a.final_label || a.hypothesis : a.hypothesis);
  const plan = plans[a.id];
  const open = openPlans.has(a.id);
  const planItems = plan ? plan.steps.filter((x) => x.kind === "item") : [];
  const planBrief = plan
    ? plan.path_type === "core_rule"
      ? `规则拆解卡 + ${planItems.length} 道同考点新题`
      : `${planItems.length} 道阶梯训练（${planItems.filter((x) => x.stage === "过渡").length} 过渡 + ${
          planItems.filter((x) => x.stage === "原难度").length
        } 原难度）`
    : "";
  const status = a.locked
    ? badge("ok", "已锁定")
    : a.teacher_note
    ? badge("warn", "待学生自述")
    : badge("invalid", "待教师追问");

  return `
  <div class="attrbox ${a.locked ? "locked" : "pending"}" style="margin-bottom:14px">
    <div class="attr-head">
      <div class="attr-title">
        <strong>${esc(b.name)}</strong>
        <span class="sub">${esc(a.mother ? a.mother.micro_skill_name : "")} · 母题 ${esc(a.mother_item_id)}</span>
      </div>
      <div class="attr-actions">${status}
        <button class="btn sm ${plan ? "" : "primary"}" data-plan="${esc(a.id)}">${plan ? (open ? "收起方案" : "查看方案") : "生成恢复训练"}</button>
      </div>
    </div>
    <div class="evidence">
      <span>行为证据：母题错 → 变体${a.variant_is_correct === 1 ? "对" : a.variant_is_correct === 0 ? "错" : "未作答"}</span>
      <span>自述：${a.self_check_choice ? esc(SELF_TEXT[a.self_check_choice] || a.self_check_choice) : "—"}</span>
      <span>教师：${a.teacher_note ? esc(a.teacher_note) : "—"}</span>
    </div>
    ${plan && !open ? `<div class="plan-brief">已生成：${planBrief} · 点「查看方案」展开</div>` : ""}
    ${!a.locked ? `<div class="lock">未锁定：${esc(a.reconcile_note || "需学生自述与教师追问齐备")}</div>` : ""}
    ${open && plan ? renderPlan(plan) : ""}
  </div>`;
}

function renderPlan(plan) {
  const steps = plan.steps || [];
  const cards = steps.filter((s) => s.kind === "rule_card");
  const items = steps.filter((s) => s.kind === "item");
  return `
  <div class="plan">
    <div class="plan-title">${plan.path_type === "core_rule" ? "路径 A · 规则拆解 → 同考点新题" : "路径 B · 降维过渡 → 原难度平行新题"}</div>
    ${plan.note ? `<p style="color:var(--accent);font-size:12.5px;margin:0 0 10px">${esc(plan.note)}</p>` : ""}
    ${cards
      .map(
        (c) => `<div class="rule-card"><strong>${esc(c.title)}</strong><p>${esc(c.text)}</p></div>`
      )
      .join("")}
    ${items
      .map(
        (it, i) => `<div class="list-row" style="padding:9px 0">
        <span class="idx">${i + 1}</span>
        <div class="mid"><strong>${esc(it.item ? it.item.micro_skill_name : "")}</strong>
          <span>${esc(it.item ? `${it.item.source.test} · ${it.item.source.locator}` : "")}${
          it.stage ? ` · ${esc(it.stage)}` : ""
        }</span></div>
        <span class="badge blue">词汇 ${it.item ? it.item.lexical_load : "?"} · 句法 ${it.item ? it.item.syntactic_complexity : "?"}</span>
      </div>`
      )
      .join("")}
    <div class="split-note" style="margin-top:10px">训练题按「未曝光」过滤，已做过的原题不会再次出现。本原型只出方案，不做训练作答落库。</div>
  </div>`;
}
