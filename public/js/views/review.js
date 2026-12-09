/** review.js —— 看错因：先做同考点追问，再看原题解析，最后写下自己的说法 */
import { esc, passageHtml, badge } from "../ui.js";

const store = {};

export async function render(app) {
  const r = app.state.result;
  if (!r) {
    app.root.innerHTML = `<div class="empty">还没有可以看卡点的记录。<br/><br/><a class="btn" href="#/">开始一次诊断</a></div>`;
    return;
  }
  const list = app.state.reviewList || r.review.filter((y) => !y.is_valid || !y.is_correct);
  const idx = app.state.reviewIndex || 0;
  const x = list[idx];
  if (!x) {
    app.root.innerHTML = `<div class="empty">这部分看完了。<br/><br/><a class="btn primary" href="#/report">查看我的报告 →</a></div>`;
    return;
  }

  const key = x.response_id;
  if (!store[key]) store[key] = { probe: null, probeResult: null, selfChoice: null, selfText: "", loading: false };
  const local = store[key];

  // 只对「有效且答错」的题自动出追问；先出题，不先展开解析。
  if (x.probe_required && !local.probe && !local.loading) {
    local.loading = true;
    app.root.innerHTML = shell(app, r, idx, x, local, `<div class="loading">正在找一道更简单的同考点题…</div>`, list.length);
    try {
      const probe = await app.api.post("/api/probes", {
        session_id: r.session.id,
        mother_item_id: x.item.id,
        trigger_reason: x.trigger_reason,
      });
      local.probe = probe;
      local.attributionId = probe.attribution_id || null;
    } catch (err) {
      local.probe = { unavailable: true, reason: err.message };
    }
    local.loading = false;
    return render(app);
  }

  app.root.innerHTML = shell(app, r, idx, x, local, null, list.length);
  bind(app, r, idx, x, local);
}

function shell(app, r, idx, x, local, override, total) {
  const prevBtn = `<button class="btn sm" id="prevR" ${idx === 0 ? "disabled" : ""}>← 上一题</button>`;
  const nextLabel = idx === total - 1 ? "看报告 →" : "下一题 →";
  const answered = local.probeResult;
  const unavailable = local.probe && local.probe.unavailable;
  const nextReady = !x.probe_required || !!answered || !!unavailable;
  const revealExplain = !x.probe_required || !!answered || !!unavailable;

  return `
  <div class="page-head" style="margin-bottom:18px">
    <h1 style="font-size:24px">看看卡点 · ${idx + 1}/${total}</h1>
    <p>${
      x.probe_required
        ? "先做同考点简单题，再看解析。"
        : x.is_valid
        ? "这道做对了，不用追问。"
        : "作答太短，可以直接看解析。"
    }</p>
  </div>

  <div class="toolbar" style="top:calc(var(--topbar-h) + 8px)">
    <div class="progress-wrap" style="max-width:520px">
      <div class="progress"><i style="width:${Math.round(((idx + 1) / total) * 100)}%"></i></div>
      <div class="progress-label">${esc(x.item.micro_skill_name)} · 原题</div>
    </div>
    <div style="display:flex;gap:8px">${prevBtn}
      <button class="btn sm primary" id="nextR" ${nextReady ? "" : "disabled"}>${nextReady ? nextLabel : "先做完追问"}</button>
    </div>
  </div>

  ${x.probe_required && !unavailable && !override ? reviewFlow(answered, local.selfStatus) : ""}

  ${override || `
  <div class="qcard">
    <div class="qmeta">
      <span class="pill blue">${esc(x.item.micro_skill_name)}</span>
      <span class="pill">${esc(x.item.topic_name || "Reading & Writing")}</span>
      ${x.is_valid ? (x.is_correct ? badge("ok", "答对") : badge("bad", "答错")) : badge("invalid", "没计入")}
      ${x.trigger_reason === "high_accuracy_slip" ? badge("warn", "也值得回看") : ""}
    </div>
    ${passageHtml(x.item.passage)}
    <div class="stem">${esc(x.item.stem)}</div>
    <div class="options">
      ${x.item.options
        .map((o) => {
          let cls = "";
          if (revealExplain) {
            if (o.label === x.item.correct_label) cls = "correct";
            else if (o.label === x.selected) cls = "wrong";
          } else if (o.label === x.selected) {
            cls = "sel";
          }
          return `<div class="opt ${cls}">
            <span class="lab">${o.label}</span>
            <span class="txt">${esc(o.text)}${o.label === x.selected ? ' <em style="font-style:normal;font-size:12px;color:var(--accent)">← 你选的</em>' : ""}</span>
          </div>`;
        })
        .join("")}
    </div>

  </div>

  ${!x.is_valid ? invalidBlock(x) : ""}
  ${x.is_correct ? correctBlock(x) : ""}
  ${x.is_valid && !x.is_correct ? probeBlock(x, local) : ""}
  ${
    x.probe_required && !revealExplain
      ? `<div class="explain-locked">做完追问，再看解析。</div>`
      : revealExplain
      ? explainBlock(x)
      : ""
  }
  ${x.probe_required && answered ? selfCheckBlock(x, local, answered) : ""}
  `}
  `;
}

function reviewFlow(answered, selfSaved) {
  const steps = [
    ["01", "原题", "done"],
    ["02", "追问", answered ? "done" : "now"],
    ["03", "线索", answered ? "done" : "todo"],
    ["04", "解析", answered ? "done" : "todo"],
    ["05", "说法", selfSaved ? "done" : answered ? "now" : "todo"],
    ["06", "确认", selfSaved ? "now" : "todo"],
  ];
  return `
  <div class="flow-rail review-rail" aria-label="本题复核流程">
    ${steps
      .map(
        ([no, name, state], i) => `
      <span class="rail-step ${state}"><span class="rail-no">${no}</span><span class="rail-name">${name}</span></span>
      ${i < steps.length - 1 ? '<i class="rail-arrow" aria-hidden="true">→</i>' : ""}`
      )
      .join("")}
  </div>`;
}

function explainBlock(x) {
  return `
  <div class="explain">
    <h4>解析</h4>
    <div class="row"><span class="lab" style="color:var(--ink)">✓</span><span>${esc(x.item.rationale)}</span></div>
  </div>`;
}

function invalidBlock(x) {
  return `
  <div class="card" style="margin-top:18px;background:transparent">
    <div class="card-head"><h3>没计入分析</h3>${badge("invalid", "没计入")}</div>
  </div>`;
}

function correctBlock() {
  return `
  <div class="card" style="margin-top:18px;background:transparent">
    <div class="card-head"><h3>做对了</h3>${badge("ok", "不追问")}</div>
  </div>`;
}

function probeBlock(x, local) {
  const p = local.probe;
  if (!p) return "";
  if (p.unavailable) {
    return `<div class="card" style="margin-top:18px"><h3>没有可用的新题</h3><p style="color:var(--muted);font-size:13.5px">先看解析。</p></div>`;
  }

  const v = p.variant;
  const answered = local.probeResult;
  const options = v.options
    .map((o) => {
      let cls = "";
      if (answered) {
        if (o.label === answered.correct_label) cls = "correct";
        else if (o.label === answered.selected) cls = "wrong";
      } else if (local.probeChoice === o.label) cls = "sel";
      return `<div class="opt ${cls}" data-plabel="${o.label}">
        <span class="lab">${o.label}</span><span class="txt">${esc(o.text)}</span>
      </div>`;
    })
    .join("");

  return `
  <div class="card" style="margin-top:18px;border-color:var(--line);background:transparent">
    <div class="card-head">
      <h3>换一道简单题</h3>
      <span class="sub">同考点、更简单</span>
    </div>
    <div class="qmeta">
      <span class="pill blue">${esc(v.micro_skill_name)}</span>
      <span class="pill">${esc(v.topic_name || "Reading & Writing")}</span>
    </div>
    ${passageHtml(v.passage)}
    <div class="stem">${esc(v.stem)}</div>
    <div class="options" id="probeOptions">${options}</div>
    ${
      answered
        ? `
      <div class="attrbox" style="margin-top:16px;border-left-color:var(--accent)">
        <h4>线索</h4>
        <p>${answered.is_correct
          ? "简单题做对了，可能卡在词或句子。"
          : "简单题也没做对，可能规则还没掌握。"}</p>
        <div class="lock">你和老师确认后才成立。</div>
      </div>`
        : ""
    }
  </div>`;
}

function selfCheckBlock(x, local, answered) {
  if (!answered) return "";
  const sc = answered.self_check;
  return `
  <div class="selfcheck">
    <h4>${esc(sc.prompt)}</h4>
    <div class="chk">
      ${sc.options
        .map(
          (o) => `<label><input type="radio" name="self" value="${o.value}" ${
            local.selfChoice === o.value ? "checked" : ""
          } /><span>${esc(o.label)}<small>${esc(o.hint)}</small></span></label>`
        )
        .join("")}
    </div>
    <div style="margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <button class="btn sm primary" id="saveSelf" ${local.selfChoice ? "" : "disabled"}>保存</button>
      <span class="hintline">${local.selfStatus || "老师会看到"}</span>
    </div>
  </div>`;
}

function bind(app, r, idx, x, local) {
  const p = local.probe;
  if (p && !p.unavailable) {
    document.querySelectorAll("[data-plabel]").forEach((node) => {
      node.addEventListener("click", async () => {
        if (local.probeResult) return;
        const label = node.dataset.plabel;
        local.probeChoice = label;
        const start = local.probeStart || performance.now();
        const elapsed = Math.round(performance.now() - start);
        try {
          const ans = await app.api.post(`/api/probes/${local.attributionId}/answer`, {
            selected: label,
            elapsed_ms: elapsed,
            first_view_ms: elapsed,
            review_count: 0,
            answer_changes: 0,
            events: [{ type: "select", payload: { label }, at_ms: elapsed }],
          });
          if (ans.invalid) {
            app.toast("这道题作答太短，不能作为线索；请正常速度重做一次。");
            local.probeChoice = null;
            local.probeStart = performance.now();
            render(app);
            return;
          }
          local.probeResult = { ...ans, selected: label };
          if (local.attributionId) app.state.lastAttribution = local.attributionId;
          render(app);
        } catch (err) {
          app.toast(err.message);
        }
      });
    });
    if (!local.probeStart) local.probeStart = performance.now();
  }

  document.querySelectorAll('input[name="self"]').forEach((el) => {
    el.addEventListener("change", () => {
      local.selfChoice = el.value;
      const btn = document.querySelector("#saveSelf");
      if (btn) btn.disabled = false;
    });
  });

  document.querySelector("#saveSelf")?.addEventListener("click", async () => {
    if (!local.attributionId) return app.toast("这题没有生成卡点记录，说法暂时无处保存");
    try {
      const res = await app.api.post(`/api/attributions/${local.attributionId}/self-check`, {
        choice: local.selfChoice,
        text: "",
      });
      local.selfStatus = res.status === "conflict" ? "说法和线索不一致，等老师确认" : "已保存，等老师确认";
      app.toast("已保存，等老师确认");
      render(app);
    } catch (err) {
      app.toast(err.message);
    }
  });

  document.querySelector("#prevR")?.addEventListener("click", () => {
    app.state.reviewIndex = Math.max(0, idx - 1);
    app.go("#/review");
  });
  document.querySelector("#nextR")?.addEventListener("click", () => {
    if (idx === (app.state.reviewList || r.review).length - 1) return app.go("#/report");
    app.state.reviewIndex = idx + 1;
    app.go("#/review");
  });
}
