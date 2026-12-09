/** report.js —— 诊断报告：先说人话，再看这组题的表现与卡点线索，最后给下一步 */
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

  const layer1Rows = (report.layer1 || []).slice().sort((x, y) => {
    const tx = topicMap[x.topic_id]?.sort ?? 99;
    const ty = topicMap[y.topic_id]?.sort ?? 99;
    return tx - ty || String(x.micro_skill).localeCompare(String(y.micro_skill));
  });

  const anonymous = !report.student || !report.student.name || String(report.student.name).startsWith("匿名");
  const heading = anonymous ? "你的诊断报告" : `${report.student.name} 的诊断报告`;
  const topNames = bucketNames.slice(0, 2).join("、");
  const wrongTotal = s.status === "invalid" ? 0 : Math.max(0, s.valid - s.correct);
  const unreviewed = Math.max(0, wrongTotal - attrs.length);
  const flow2 = unreviewed > 0 ? "now" : "done";
  const flow3 = unreviewed > 0 ? "todo" : attrs.length ? (locked.length < attrs.length ? "now" : "done") : "todo";
  const flow4 = unreviewed > 0 ? "todo" : attrs.length && locked.length === attrs.length ? "now" : "todo";
  const summaryText = buildSummaryText(s, locked, pending, topNames, attrs, unreviewed);
  const parentText = buildParentText(s, topNames, attrs, unreviewed);

  app.root.innerHTML = `
  <div class="page-head">
    <h1>${esc(heading)}</h1>
    <p>${esc(fmtDate(report.started_at))} 开始 · 计入分析 ${s.valid}/${s.total} 题${
      s.avg_seconds !== null && s.avg_seconds !== undefined ? ` · 平均用时 ${s.avg_seconds} 秒` : ""
    }${
      s.status === "invalid" ? ` · <span style="color:var(--accent)">这次结果不完整</span>` : ""
    }</p>
  </div>

  <section class="report-lead" aria-label="这次诊断说明了什么">
    <div>
      <span class="report-kicker">WHAT THIS MEANS / 这次诊断说明了什么</span>
      <p class="report-summary">${summaryHtml(summaryText)}</p>
      <p class="report-boundary">这不是 SAT 分数，也不是能力标签。它只说明这 10 道题的情况；题量很少，先看方向，不用来给你下结论。</p>
    </div>
    <aside class="report-parent">
      <span class="label">IF YOU READ IT TOGETHER / 可以一起看</span>
      <p>${esc(parentText)}</p>
      <p class="question">可以问孩子：这道题你当时是先卡在词，还是没看出两句之间的关系？</p>
    </aside>
  </section>

  <div class="flow-rail" aria-label="诊断证据链">
    <span class="rail-step done"><span class="rail-no">01</span><span class="rail-name">10 道题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow2}"><span class="rail-no">02</span><span class="rail-name">错题追问</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow3}"><span class="rail-no">03</span><span class="rail-name">你 + 老师确认</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${flow4}"><span class="rail-no">04</span><span class="rail-name">下一步练法</span></span>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat"><div class="k">这次做对</div><div class="v">${s.correct}<span style="font-size:14px;color:var(--muted)"> / ${s.valid}</span></div><div class="n">只描述这 10 道题，不是 SAT 分数</div></div>
    <div class="stat"><div class="k">已确认的卡点</div><div class="v">${locked.length}</div><div class="n">共记录 ${attrs.length} 条线索；你 + 老师都确认后，才写成结论</div></div>
    <div class="stat"><div class="k">没计入分析的题</div><div class="v">${s.invalid}</div><div class="n">作答不到 3 秒的题</div></div>
  </div>

  ${s.status === "invalid"
      ? `<div class="card" style="margin-bottom:18px;border-color:var(--line);background:transparent"><strong style="color:var(--accent)">这次结果还不完整</strong><p class="text-block">${esc(
          s.invalid_reason || "作答不到一半"
        )}。这次结果不会进入报告；你仍然可以看每题解析，下次完整做一遍再来看卡点。</p></div>`
      : ""}

  <section class="card layer-1 report-table">
    <div class="card-head">
      <h3>这组题的表现</h3>
      <span class="sub">按题型和具体考点，看做对了多少、用了多久</span>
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
      <div class="split-note">这里只说明这 10 道题的情况，不是 SAT 分数预测。题量少，比例只用来找方向，不用来给你下结论。</div>`
      : `<div class="empty">没有计入分析的作答记录。</div>`}
  </section>

  <section class="card layer-2" style="margin-top:18px">
    <div class="card-head">
      <h3>错题更像卡在哪一步</h3>
      <span class="sub">只看追问结果，不和这 10 道题的做对比例混在一起</span>
    </div>
    ${attrs.length
      ? `<div class="bar-list">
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
      <div class="split-note">这些不是分数，也不是给你贴标签，只是说明错题更可能卡在哪一步。${pending.length} 处还需要你和老师确认，确认前不作为最终结论。</div>`
      : `<div class="empty">${unreviewed ? `还有 ${unreviewed} 道错题没做追问，先补齐再看线索。` : "这次没有出现需要追问的错题。没有线索就不硬造结论。"}</div>`}
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head">
      <h3>下一步怎么练</h3>
      <span class="sub">不同卡点，给不同的练法</span>
    </div>
    ${attrs.length ? attrs.map((a) => attrRow(a, plans)).join("") : `<div class="empty">${unreviewed ? `还有 ${unreviewed} 道错题没做追问，补齐后才会给出练法。` : "没有需要练的卡点。"}</div>`}
  </section>

  <div class="qfoot" style="margin-top:22px">
    <span class="hintline">老师确认后，这份报告才会成为最终结论。</span>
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

function buildSummaryText(s, locked, pending, topNames, attrs, unreviewed) {
  if (s.status === "invalid") {
    return "这次作答不到一半，先不把它当结论。你可以看每题解析，下次完整做一遍，再来找卡点。";
  }
  if (!attrs.length && s.valid === s.correct) {
    return `这 10 道题里，你做对了 ${s.correct} 道。没有出现需要追问的错题，所以这次不硬造结论；报告只说明这组题的表现。`;
  }
  if (unreviewed > 0) {
    return `这 10 道题里，你做对了 ${s.correct} 道。还有 ${unreviewed} 道错题没做追问；现在只看到 ${attrs.length} 处线索，先补齐再看结论。`;
  }
  const confirm = locked.length
    ? `其中 ${locked.length} 处已经你和老师确认${pending.length ? `，还有 ${pending.length} 处待确认` : "，其余也已完成确认"}。`
    : `目前都还只是线索${pending.length ? `，还有 ${pending.length} 处等你和老师确认` : "，尚未完成确认"}。`;
  return `这 10 道题里，你做对了 ${s.correct} 道；错题线索集中在${topNames}。${confirm}`;
}

function buildParentText(s, topNames, attrs, unreviewed) {
  if (s.status === "invalid") {
    return "这次作答不到一半，先不把它当结论。可以看解析，下次完整做一遍，再一起看卡点。";
  }
  if (!attrs.length && s.valid === s.correct) {
    return "这 10 道题没有出现需要追问的错题。可以把它当作一次稳定性检查，不要用它推断 SAT 分数。";
  }
  if (unreviewed > 0) {
    return `还有 ${unreviewed} 道错题没做追问，现在只看得到一部分线索。先补齐，再一起判断孩子卡在哪一步，别急着下结论。`;
  }
  return `如果只看这 10 道题，孩子更像是${topNames}卡住，不适合用来判断整体语法水平。先按下面的练法，从最靠前的一处卡点开始。`;
}

function summaryHtml(text) {
  // 只把“不是/不”这类边界词保留为普通文本；不额外制造新的判断。
  return esc(text);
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
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(
    d.getHours()
  ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const SELF_TEXT = { A: "有几个词不确定", B: "句子没拆开", C: "规则本来就不熟", D: "句间关系读偏" };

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
    : a.teacher_note
    ? badge("warn", "等你说说看")
    : badge("invalid", "等老师确认");

  return `
  <div class="attrbox ${a.locked ? "locked" : "pending"}" style="margin-bottom:14px">
    <div class="attr-head">
      <div class="attr-title">
        <strong>${esc(studentBucketName(b.key))}</strong>
        <span class="sub">${esc(a.mother ? a.mother.micro_skill_name : "")} · 原题</span>
      </div>
      <div class="attr-actions">${status}
        <button class="btn sm ${plan ? "" : "primary"}" data-plan="${esc(a.id)}">${plan ? (open ? "收起练法" : "查看练法") : "看看怎么练"}</button>
      </div>
    </div>
    <div class="evidence">
      <span>线索：原题答错 → 追问${a.variant_is_correct === 1 ? "做对" : a.variant_is_correct === 0 ? "仍错" : "未作答"}</span>
      <span>你的说法：${a.self_check_choice ? esc(SELF_TEXT[a.self_check_choice] || a.self_check_choice) : "—"}</span>
      <span>老师确认：${a.teacher_note ? esc(a.teacher_note) : "—"}</span>
    </div>
    ${plan && !open ? `<div class="plan-brief">已准备：${planBrief} · 点「查看练法」展开</div>` : ""}
    ${!a.locked ? `<div class="lock">${a.reconcile_status === "conflict" ? "你的说法和作答线索不一致，等老师确认。" : "还需要你的说法 + 老师确认，才会写成最终结论。"}</div>` : ""}
    ${open && plan ? renderPlan(plan) : ""}
  </div>`;
}

function renderPlan(plan) {
  const steps = plan.steps || [];
  const cards = steps.filter((s) => s.kind === "rule_card");
  const items = steps.filter((s) => s.kind === "item");
  return `
  <div class="plan">
    <div class="plan-title">${plan.path_type === "core_rule" ? "练法 A · 先把规则补上，再做同类题" : "练法 B · 先用简单题过渡，再回到原难度"}</div>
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
          <span>官方真题 · ${esc(it.item ? `${it.item.source.test} · ${it.item.source.locator}` : "")}${
          it.stage ? ` · ${esc(it.stage)}` : " · 同类题"
        }</span></div>
      </div>`
      )
      .join("")}
    <div class="split-note" style="margin-top:10px">这些题你之前没做过。当前版本先把练法列出来，训练作答还未开放。</div>
  </div>`;
}
