/** report.js —— 诊断报告：先说这 10 道题的情况，再看线索与下一步 */
import { esc, badge, pathBucket, studentBucketName } from "../ui.js";

const plans = {};
const openPlans = new Set();

export async function render(app) {
  const sid =
    (app.state.session && app.state.session.id) ||
    app.state.reportSessionId ||
    localStorage.getItem("last_session");
  if (!sid) {
    app.root.innerHTML = `<div class="empty">还没有做过诊断。<br/>先做 10 道题，才会有你的报告。<br/><br/><a class="btn primary" href="#/">开始诊断</a></div>`;
    return;
  }
  app.state.reportSessionId = sid;

  let report, bank;
  try {
    [report, bank] = await Promise.all([app.api.get(`/api/reports/${sid}`), app.api.get("/api/bank")]);
  } catch (err) {
    app.root.innerHTML = `<div class="empty">${esc(err.message)}<br/><br/><a class="btn" href="#/">回首页</a></div>`;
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
  const bucketKeys = Object.keys(buckets).sort((a, b) => buckets[b] - buckets[a]);
  const bucketNames = bucketKeys.map((k) => studentBucketName(k));
  const topNames = bucketNames.slice(0, 2).join("、");
  const wrongTotal = s.status === "invalid" ? 0 : Math.max(0, s.valid - s.correct);
  const unreviewed = Math.max(0, wrongTotal - attrs.length);
  const hasClues = attrs.length > 0;
  const flow2 = unreviewed > 0 ? "now" : "done";
  const flow3 = unreviewed > 0 ? "todo" : !attrs.length ? "done" : locked.length < attrs.length ? "now" : "done";
  const flow4 = unreviewed > 0 ? "todo" : !attrs.length || locked.length === attrs.length ? "done" : "now";
  const summaryText = buildSummaryText(s, locked, pending, topNames, attrs, unreviewed, wrongTotal);
  const parentText = buildParentText(s, topNames, attrs, unreviewed, wrongTotal);
  const parentQuestion = buildParentQuestion(attrs, unreviewed, wrongTotal);

  const layer1Rows = (report.layer1 || []).slice().sort((x, y) => {
    const tx = topicMap[x.topic_id]?.sort ?? 99;
    const ty = topicMap[y.topic_id]?.sort ?? 99;
    return tx - ty || String(x.micro_skill).localeCompare(String(y.micro_skill));
  });

  const anonymous = !report.student || !report.student.name || String(report.student.name).startsWith("匿名");
  const heading = anonymous ? "你的卡点报告" : `${report.student.name} 的卡点报告`;

  app.root.innerHTML = `
  <div class="page-head">
    <h1>${esc(heading)}</h1>
    <p>${esc(fmtDate(report.started_at))} · ${s.total} 道题${
      s.invalid ? ` · ${s.invalid} 题过短，未计入` : ""
    }${
      s.status === "invalid" ? ` · <span style="color:var(--accent)">不完整</span>` : ""
    }</p>
  </div>

  <section class="report-lead" aria-label="这次说明什么">
    <div>
      <p class="report-summary">${esc(summaryText)}</p>
      <p class="report-boundary">只说明这 10 道题，不推断整体水平。</p>
    </div>
    <aside class="report-parent">
      <span class="label">给家长</span>
      <p>${esc(parentText)}</p>
      <p class="question">${esc(parentQuestion)}</p>
    </aside>
  </section>

  <div class="flow-rail" aria-label="诊断证据链">
    <span class="rail-step done"><span class="rail-no">01</span><span class="rail-name">10 题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow2}"><span class="rail-no">02</span><span class="rail-name">追问</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow3}"><span class="rail-no">03</span><span class="rail-name">确认</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow4}"><span class="rail-no">04</span><span class="rail-name">报告</span></span>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat"><div class="k">值得再看</div><div class="v">${wrongTotal}</div><div class="n">做错的题</div></div>
    <div class="stat"><div class="k">已有线索</div><div class="v">${attrs.length}</div><div class="n">完成追问</div></div>
    <div class="stat"><div class="k">已确认卡点</div><div class="v">${locked.length}</div><div class="n">双签确认</div></div>
  </div>

  ${s.status === "invalid"
      ? `<div class="card" style="margin-bottom:18px;border-color:var(--line);background:transparent"><strong style="color:var(--accent)">这次不完整</strong><p class="text-block">${esc(
          s.invalid_reason || "作答不到一半"
        )}。可以看解析，下次完整做。</p></div>`
      : ""}

  ${unreviewed > 0 ? reportGate(app, unreviewed, attrs.length) : ""}

  <section class="card layer-1 report-table">
    <div class="card-head">
      <h3>这组题的表现</h3>
    </div>
    ${layer1Rows.length
      ? `<div class="tbl-scroll"><table class="table table-fixed">
      <thead><tr><th style="width:150px">题型</th><th>具体考点</th><th style="width:96px">做对 / 做了</th><th style="width:120px">这组题中的比例</th><th style="width:78px">平均用时</th></tr></thead>
      <tbody>
      ${layer1Rows
        .map((row) => {
          const t = topicMap[row.topic_id];
          const sk = skillMap[row.micro_skill];
          return `<tr>
            <td>${esc(t ? t.name : row.topic_id)}</td>
            <td>${esc(sk ? sk.name : row.micro_skill)}</td>
            <td>${row.correct} / ${row.attempts}</td>
            <td><div class="bar-inline" aria-label="这组题中做对 ${row.correct} / ${row.attempts}"><div class="bar-track"><i class="b1" style="width:${Math.round(row.accuracy * 100)}%"></i></div></div></td>
            <td>${row.avg_seconds}s</td>
          </tr>`;
        })
        .join("")}
      </tbody></table></div>
      <div class="split-note">只找方向，不判断整体水平。</div>`
      : `<div class="empty">暂无计入分析的作答。</div>`}
  </section>

  ${hasClues && unreviewed === 0 ? `
  <section class="card layer-2" style="margin-top:18px">
    <div class="card-head">
      <h3>错在哪一步</h3>
    </div>
    <div class="bar-list">
      ${bucketKeys
        .map((k) => {
          const n = buckets[k];
          return `<div class="bar-row"><span class="bl">${esc(studentBucketName(k))}</span>
            <div class="bar-track"><i class="b2" style="width:${Math.round((n / attrs.length) * 100)}%"></i></div>
            <span>${n} 处</span>
            <span class="hintline" style="width:auto;color:var(--muted)">${esc(bucketNote(k))}</span></div>`;
        })
        .join("")}
    </div>
    <div class="split-note">只是线索，不是标签。${
      pending.length ? `${pending.length} 处待确认。` : "都已确认。"
    }</div>
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head">
      <h3>下一步练什么</h3>
    </div>
    ${attrs.map((a) => attrRow(a, plans)).join("")}
  </section>` : unreviewed === 0 ? `
  <section class="card" style="margin-top:18px">
    <div class="card-head"><h3>没有需要追问的错题</h3></div>
    <p style="color:var(--ink-2);font-size:13.5px;margin:0">不硬造结论，下次可换一组题。</p>
  </section>` : ""}
  `;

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

function reportGate(app, unreviewed, clueCount) {
  return `
  <section class="report-gate" aria-label="报告还没收齐">
    <span class="report-kicker">还差一步</span>
    <div class="report-gate-row">
      <div>
        <h3>还差 ${unreviewed} 道追问</h3>
        <p>${clueCount ? `${clueCount} 处线索；` : ""}补完才写练法。</p>
      </div>
      ${app.state.result ? `<a class="btn sm primary" href="#/result">回结果页</a>` : ""}
    </div>
  </section>`;
}

function buildSummaryText(s, locked, pending, topNames, attrs, unreviewed, wrongTotal) {
  if (s.status === "invalid") {
    return "作答不到一半；先看解析，下次完整做。";
  }
  if (wrongTotal === 0) {
    return "10 道都做对，没有需要追问的错题。";
  }
  if (unreviewed > 0) {
    return `${wrongTotal} 道值得再看${attrs.length ? `；${attrs.length} 道有线索` : ""}。补齐 ${unreviewed} 道追问，再看结论。`;
  }
  const confirm = locked.length
    ? `${locked.length} 处已确认${pending.length ? `，${pending.length} 处待确认` : ""}。`
    : `${pending.length || attrs.length} 处待确认。`;
  return `${wrongTotal} 道值得再看；线索集中在${topNames || "少数几处"}。${confirm}`;
}

function buildParentText(s, topNames, attrs, unreviewed, wrongTotal) {
  if (s.status === "invalid") {
    return "这次没做完，先看解析。";
  }
  if (wrongTotal === 0) {
    return "没有需要追问的错题。";
  }
  if (unreviewed > 0) {
    return `还有 ${unreviewed} 道追问没做，先别下结论。`;
  }
  if (!attrs.length) {
    return "这次还没有可用线索。";
  }
  return `只看这 10 道题，更像卡在${topNames || "少数几处"}；先按报告顺序看。`;
}

function buildParentQuestion(attrs, unreviewed, wrongTotal) {
  if (unreviewed > 0) return "问孩子：当时是词不认识，还是句子没拆开？";
  if (wrongTotal === 0) return "问孩子：有哪道是靠排除或猜的？";
  if (attrs.length) return "问孩子：当时先卡在词，还是句间关系？";
  return "问孩子：哪道最犹豫？";
}

function bucketNote(key) {
  return {
    lexical: "词义或词性没认出来",
    syntax: "长句结构没拆开",
    mixed: "词和句子都有点卡",
    core_rule: "规则本身还没建立",
    logic: "句间关系读偏了",
    other: "线索还不够明确",
  }[key] || "线索还不够明确";
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const SELF_TEXT = { A: "词不确定", B: "句子没拆开", C: "规则没掌握", D: "句间关系读偏" };

function attrRow(a, plans) {
  const b = pathBucket(a.locked ? a.final_label || a.hypothesis : a.hypothesis);
  const plan = plans[a.id];
  const open = openPlans.has(a.id);
  const planItems = plan ? plan.steps.filter((x) => x.kind === "item") : [];
  const planBrief = plan
    ? plan.path_type === "core_rule"
      ? `规则卡 + ${planItems.length} 道同类题`
      : `${planItems.length} 道阶梯练习（${planItems.filter((x) => x.stage === "过渡").length} 过渡 + ${
          planItems.filter((x) => x.stage === "原难度").length
        } 原难度）`
    : "";
  const status = a.locked
    ? badge("ok", "已确认")
    : a.self_check_choice
    ? badge("warn", "等老师")
    : badge("invalid", "等你说");

  return `
  <div class="attrbox ${a.locked ? "locked" : "pending"}" style="margin-bottom:14px">
    <div class="attr-head">
      <div class="attr-title">
        <strong>${esc(studentBucketName(b.key))}</strong>
        <span class="sub">${esc(a.mother ? a.mother.micro_skill_name : "")} · 原题</span>
      </div>
      <div class="attr-actions">${status}
        <button class="btn sm ${plan ? "" : "primary"}" data-plan="${esc(a.id)}">${plan ? (open ? "收起" : "查看") : "看练法"}</button>
      </div>
    </div>
    <div class="evidence">
      <span>线索：原题错 → 追问${a.variant_is_correct === 1 ? "做对" : a.variant_is_correct === 0 ? "仍错" : "未作答"}</span>
      <span>说法：${a.self_check_choice ? esc(SELF_TEXT[a.self_check_choice] || a.self_check_choice) : "—"}</span>
      <span>老师：${a.teacher_note ? esc(a.teacher_note) : "—"}</span>
    </div>
    ${plan && !open ? `<div class="plan-brief">可展开看：${planBrief}</div>` : ""}
    ${!a.locked ? `<div class="lock">${a.reconcile_status === "conflict" ? "说法和线索不一致，等老师。" : "等你说法 + 老师确认。"}</div>` : ""}
    ${open && plan ? renderPlan(plan) : ""}
  </div>`;
}

function renderPlan(plan) {
  const steps = plan.steps || [];
  const cards = steps.filter((s) => s.kind === "rule_card");
  const items = steps.filter((s) => s.kind === "item");
  return `
  <div class="plan">
    <div class="plan-title">${plan.path_type === "core_rule" ? "规则没掌握：先补规则，再做同类题" : "词句卡住：先过渡，再回原难度"}</div>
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
          <span>官方真题${it.stage ? ` · ${esc(it.stage)}` : " · 同类题"}</span></div>
      </div>`
      )
      .join("")}
    <div class="split-note" style="margin-top:10px">这些题都没做过；练习暂未开放。</div>
  </div>`;
}
