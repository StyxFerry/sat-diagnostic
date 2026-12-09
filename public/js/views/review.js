/** review.js —— 错题复核动线：错因 → 降级变体探针 → 行为归因 → 学生自述 → 待教师锁定 */
import { esc, passageHtml, fmtSec, badge, tierLabel } from "../ui.js";

const store = {};

export async function render(app) {
  const r = app.state.result;
  if (!r) {
    app.root.innerHTML = `<div class="empty">没有可复核的记录。<br/><br/><a class="btn" href="#/">开始一次诊断</a></div>`;
    return;
  }
  const list = app.state.reviewList || r.review.filter((y) => !y.is_valid || !y.is_correct);
  const idx = app.state.reviewIndex || 0;
  const x = list[idx];
  if (!x) {
    app.root.innerHTML = `<div class="empty">复核已结束。<br/><br/><a class="btn primary" href="#/report">查看能力画像 →</a></div>`;
    return;
  }

  const key = x.response_id;
  if (!store[key]) store[key] = { probe: null, probeResult: null, selfChoice: null, selfText: "", loading: false };
  const local = store[key];

  // 自动弹出降级变体（错且有效才触发）
  if (x.probe_required && !local.probe && !local.loading) {
    local.loading = true;
    app.root.innerHTML = shell(app, r, idx, x, local, `<div class="loading">正在按信息增益挑选降级变体题…</div>`, list.length);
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
  const nextLabel = idx === total - 1 ? "完成复核，看报告 →" : "下一题 →";

  return `
  <div class="page-head" style="margin-bottom:18px">
    <h1 style="font-size:24px">错题复核 · 第 ${idx + 1} / ${total} 题</h1>
    <p>${x.probe_required ? "这一条动线不跳出去：看完错因，立刻做一道同考点、更低负荷的真题，再回到你自己的卡点。" : "本题不触发变体：只显示错因与解析，不写入正式档案。"}</p>
  </div>

  <div class="toolbar" style="top:calc(var(--topbar-h) + 8px)">
    <div class="progress-wrap" style="max-width:520px">
      <div class="progress"><i style="width:${Math.round(((idx + 1) / total) * 100)}%"></i></div>
      <div class="progress-label">${esc(x.item.micro_skill_name)} · ${tierLabel("mother")} · ${esc(x.item.source.locator)}</div>
    </div>
    <div style="display:flex;gap:8px">${prevBtn}
      <button class="btn sm primary" id="nextR">${nextLabel}</button>
    </div>
  </div>

  ${override || `
  <div class="qcard">
    <div class="qmeta">
      <span class="pill blue">${esc(x.item.micro_skill_name)}</span>
      <span class="pill">${esc([x.item.official_domain, x.item.official_skill].filter(Boolean).join(" / ") || x.item.topic_name || "Reading & Writing")}</span>
      ${x.is_correct ? badge("ok", "答对") : badge("bad", "答错")}
      ${!x.is_valid ? badge("invalid", "无效样本") : ""}
      ${x.trigger_reason === "high_accuracy_slip" ? badge("warn", "高正确率单点失误·强制探针") : ""}
    </div>
    ${passageHtml(x.item.passage)}
    <div class="stem">${esc(x.item.stem)}</div>
    <div class="options">
      ${x.item.options
        .map((o) => {
          const cls =
            o.label === x.item.correct_label ? "correct" : o.label === x.selected ? "wrong" : "";
          return `<div class="opt ${cls}">
            <span class="lab">${o.label}</span>
            <span class="txt">${esc(o.text)}${o.label === x.selected ? ' <em style="font-style:normal;font-size:12px;color:var(--accent)">← 你选的</em>' : ""}</span>
          </div>`;
        })
        .join("")}
    </div>
    <div class="qfoot">
      <span class="hintline">用时 ${fmtSec(x.elapsed_ms)}s · 首次作答反应 ${fmtSec(x.first_view_ms)}s · 改答 ${x.answer_changes} 次 · 回看 ${x.review_count} 次</span>
    </div>

    <div class="explain">
      <h4>为什么正确答案是 ${x.item.correct_label}</h4>
      <div class="row"><span class="lab" style="color:var(--ink)">✓</span><span>${esc(x.item.rationale)}</span></div>
      ${
        Object.keys(x.item.distractor_notes || {}).length
          ? `<h4 style="margin-top:14px">逐项干扰项错因</h4>` +
            Object.entries(x.item.distractor_notes)
              .sort()
              .map(
                ([lab, note]) => `<div class="row"><span class="lab" style="color:var(--accent)">${lab}</span><span>${esc(note)}</span></div>`
              )
              .join("")
          : ""
      }
      <div class="row" style="color:var(--muted);font-size:12px"><span class="lab">i</span><span>官方解析原文存档：${esc(
        (x.item.official_note || "").slice(0, 180)
      )}…</span></div>
    </div>
  </div>

  ${!x.is_valid ? invalidBlock(x) : ""}
  ${x.is_correct ? correctBlock(x) : ""}
  ${x.is_valid && !x.is_correct ? probeBlock(x, local) : ""}
  `}
  `;
}

function invalidBlock(x) {
  return `
  <div class="card" style="margin-top:18px;background:transparent">
    <div class="card-head"><h3>本题被判为无效样本</h3>${badge("invalid", "不写入档案")}</div>
    <p style="color:var(--ink-2);font-size:13.5px;margin:0">${esc(x.invalid_reason || "作答时间过短")}。你可以查看解析，但这道题不会计入正式历史档案，也不会触发变体追问——秒选不能作为诊断证据。</p>
  </div>`;
}

function correctBlock(x) {
  return `
  <div class="card" style="margin-top:18px;background:transparent">
    <div class="card-head"><h3>这道题做对了</h3>${badge("ok", "无需探针")}</div>
    <p style="color:var(--ink-2);font-size:13.5px;margin:0">做对不触发变体追问。但如果本次正确率 ≥90%，任何一处失误都会被强制探针——避免「高分掩盖单点盲区」。</p>
  </div>`;
}

function probeBlock(x, local) {
  const p = local.probe;
  if (!p) return "";
  if (p.unavailable) {
    return `<div class="card" style="margin-top:18px"><h3>变体探针不可用</h3><p style="color:var(--muted);font-size:13.5px">${esc(
      p.reason || "该考点族已无未曝光的变体题"
    )}</p></div>`;
  }

  const v = p.variant;
  const sel = p.select;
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
      <h3>降级变体 · 同考点、更低负荷</h3>
      <span class="sub">${esc(v.source.test)} · ${esc(v.source.locator)}</span>
    </div>
    <div class="qmeta">
      <span class="pill blue">${esc(v.micro_skill_name)}</span>
      <span class="pill">词汇负荷 ${v.lexical_load}/5（母题 ${sel.mother_lex}/5）</span>
      <span class="pill">句法复杂度 ${v.syntactic_complexity}/5（母题 ${sel.mother_syn}/5）</span>
      <span class="pill amber">信息增益 ${sel.score}</span>
    </div>
    <div style="font-size:12.5px;color:var(--muted);background:transparent;border-left:2px solid var(--accent);border-radius:0;padding:10px 0 10px 12px;margin-bottom:16px">
      为什么推这道题：考点一致度 ${Math.round(sel.rule_match * 100)}% · 词汇降幅 ${sel.lexical_drop} · 句法降幅 ${sel.syntax_drop} · 未曝光加成 · 综合得分 ${sel.score}（按信息增益排序，不是随机选题）
    </div>
    ${passageHtml(v.passage)}
    <div class="stem">${esc(v.stem)}</div>
    <div class="options" id="probeOptions">${options}</div>
    ${
      answered
        ? `
      <div class="attrbox ${answered.hypothesis === "core_rule" ? "conflict" : ""}" style="margin-top:16px;border-left-color:${
            answered.hypothesis === "core_rule" ? "var(--accent)" : "var(--accent)"
          }">
        <h4>初步归因（仅行为证据）</h4>
        <p>母题错 + 变体${answered.is_correct ? "对" : "仍错"} → <strong>${esc(answered.hypothesis_text)}</strong></p>
        <p style="font-size:13px;color:var(--ink-2)">${esc(answered.rationale)}</p>
        <div class="lock">⚠ 这只是初步证据，系统不单独下结论。需要你的自述 + 老师追问，两者齐备才锁定最终归因。</div>
      </div>`
        : `<div style="margin-top:14px;font-size:12.5px;color:var(--muted)">直接作答即可，不需要先看解析。作答时间同样会被记录。</div>`
    }
    ${selfCheckBlock(x, local, answered)}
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
    <div style="margin-top:12px;display:flex;gap:10px;align-items:center">
      <button class="btn sm primary" id="saveSelf" ${local.selfChoice ? "" : "disabled"}>提交我的自述</button>
      <span class="hintline">${local.selfStatus || "自述会直接进入教师追问台"}</span>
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
            app.toast(ans.reason);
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
    if (!local.attributionId) return app.toast("这题没有生成归因记录，自述暂时无处归档");
    try {
      const res = await app.api.post(`/api/attributions/${local.attributionId}/self-check`, {
        choice: local.selfChoice,
        text: "",
      });
      local.selfStatus = res.status === "conflict" ? "与行为证据不一致，已标记为需教师裁定" : "已记录，等待教师追问后锁定";
      app.toast("自述已提交到教师追问台");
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
