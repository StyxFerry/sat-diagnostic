/** exam.js —— 机考界面：倒计时、选项排除划线、逐题计时、第 4 题早期反馈 */
import { esc, passageHtml, fmtSec, clock, tierLabel } from "../ui.js";

let appRef, stRef, tickTimer = null, visWired = false, keysWired = false;

function wireKeys() {
  if (keysWired) return;
  keysWired = true;
  document.addEventListener("keydown", (e) => {
    if (!location.hash.startsWith("#/exam")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const st = stRef;
    if (!st || st.submitted) return;
    const key = e.key.toUpperCase();
    if (["A", "B", "C", "D", "E"].includes(key)) {
      const opt = document.querySelector(`.opt[data-label="${key}"]`);
      if (opt) {
        e.preventDefault();
        opt.click();
      }
    } else if (e.key === "Enter") {
      const btn = document.querySelector("#nextBtn");
      if (btn) {
        e.preventDefault();
        btn.click();
      }
    } else if (e.key === "ArrowLeft") {
      document.querySelector("#prevBtn")?.click();
    }
  });
}

function wireVisibility() {
  if (visWired) return;
  visWired = true;
  document.addEventListener("visibilitychange", () => {
    const st = stRef;
    if (!st || st.submitted) return;
    const cur = st.items[st.index];
    if (!cur || !cur.enterAt) return;
    if (document.hidden) cur.pauseAt = performance.now();
    else if (cur.pauseAt) {
      cur.pausedMs = (cur.pausedMs || 0) + (performance.now() - cur.pauseAt);
      cur.pauseAt = null;
    }
  });
}

export async function render(app) {
  const st = app.state.exam;
  appRef = app;
  stRef = st;
  if (!st) {
    app.root.innerHTML = `<div class="empty">还没有开始诊断。<br/><br/><a class="btn primary" href="#/">返回首页开始</a></div>`;
    return;
  }
  wireVisibility();
  wireKeys();
  if (!st.items[st.index].enterAt) enterItem(st, st.index);
  draw(app);
  startTicking();
}

function startTicking() {
  clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    const st = stRef;
    if (!st || st.submitted) return;
    if (document.hidden) return;
    st.timerLeft -= 0.1;
    const t = document.querySelector("#timerVal");
    const box = document.querySelector("#timerBox");
    if (t) t.textContent = clock(Math.max(0, st.timerLeft));
    if (box) box.classList.toggle("warn", st.timerLeft < 120);
    if (st.timerLeft <= 0) {
      clearInterval(tickTimer);
      submitAll(appRef, true);
    }
  }, 100);
}

function accumulate(st) {
  const cur = st.items[st.index];
  if (cur.enterAt) {
    const now = performance.now();
    const paused = cur.pauseAt ? now - cur.pauseAt : 0;
    cur.accumMs = (cur.accumMs || 0) + (now - cur.enterAt - (cur.pausedMs || 0) - paused);
    cur.enterAt = null;
    cur.pausedMs = 0;
    cur.pauseAt = null;
  }
}

function enterItem(st, i) {
  accumulate(st);
  const cur = st.items[i];
  if ((cur.accumMs || 0) > 0) cur.reviewCount += 1;
  cur.enterAt = performance.now();
  cur.pausedMs = 0;
  st.index = i;
}

function elapsedOf(cur) {
  if (!cur.enterAt) return Math.round(cur.accumMs || 0);
  const now = performance.now();
  const paused = cur.pauseAt ? now - cur.pauseAt : 0;
  return Math.round((cur.accumMs || 0) + (now - cur.enterAt - (cur.pausedMs || 0) - paused));
}

function draw(app) {
  const st = app.state.exam;
  const cur = st.items[st.index];
  const item = cur.item;
  const answered = st.items.filter((x) => x.selected).length;
  const progress = Math.round(((st.index + 1) / st.items.length) * 100);

  app.root.innerHTML = `
  <div class="toolbar">
    <div class="timer" id="timerBox">
      <span class="t" id="timerVal">${clock(st.timerLeft)}</span>
      <span class="l">剩余时间</span>
    </div>
    <div class="progress-wrap">
      <div class="progress"><i style="width:${progress}%"></i></div>
      <div class="progress-label">第 ${st.index + 1} / ${st.items.length} 题 · 已作答 ${answered} 题${
        cur.accumMs ? ` · 本题回看 ${cur.reviewCount} 次` : ""
      }</div>
    </div>
    <div style="display:flex;gap:8px">
      <button class="btn sm" id="prevBtn" ${st.index === 0 ? "disabled" : ""}>上一题</button>
      ${st.index === st.items.length - 1 ? "" : '<button class="btn sm" id="submitEarly">先结束</button>'}
      <button class="btn sm primary" id="nextBtn">${st.index === st.items.length - 1 ? "完成诊断" : "下一题"}</button>
    </div>
  </div>

  <div class="flow-rail compact" aria-label="诊断进度">
    <span class="rail-step ${st.index < 4 ? "now" : "done"}"><span class="rail-no">01</span><span class="rail-name">第 1–4 题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${st.snapshot ? "done" : st.index >= 4 ? "now" : "todo"}"><span class="rail-no">02</span><span class="rail-name">第 4 题线索</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${st.index >= 4 && !st.submitted ? "now" : "todo"}"><span class="rail-no">03</span><span class="rail-name">第 5–10 题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step todo"><span class="rail-no">04</span><span class="rail-name">结果</span></span>
  </div>

  ${st.index < 4 && !st.snapshot ? `<div class="exam-note"><span><b>这不是模考。</b>答错不会中断，也不会扣分。</span><span class="mono">第 4 题后 · 先给你一条线索</span></div>` : ""}

  <div class="qcard">
    <div class="qmeta">
      <span class="pill blue">${esc(item.micro_skill_name)}</span>
      <span class="pill">${esc(item.topic_name || item.official_skill)}</span>
      <span class="pill">官方真题</span>
    </div>
    ${passageHtml(item.passage)}
    <div class="stem">${esc(item.stem)}</div>
    <div class="options" id="options">
      ${item.options
        .map(
          (o) => `
        <div class="opt ${cur.selected === o.label ? "sel" : ""} ${cur.strikes.includes(o.label) ? "struck" : ""}" data-label="${o.label}">
          <span class="lab">${o.label}</span>
          <span class="txt">${esc(o.text)}</span>
          <button class="strike-btn" data-strike="${o.label}" title="划线排除（不计入作答）">✕</button>
        </div>`
        )
        .join("")}
    </div>
    <div class="qfoot">
      <span class="hintline">点选项作答；<span class="kbd">✕</span> 可以先划掉排除；键盘 <span class="kbd">A</span>–<span class="kbd">D</span> 选择，<span class="kbd">Enter</span> 下一题。单题不足 3 秒，这道题不会计入分析。</span>
      <span class="hintline" id="liveTime">本题用时 ${fmtSec(elapsedOf(cur))}s</span>
    </div>
  </div>

  ${renderSnapshot(st)}`;

  bind(app, st);
  updateLiveTime(st);
}

function renderSnapshot(st) {
  if (!st.snapshot || !st.snapshot.ready) return "";
  const sigs = st.snapshot.signals || [];
  if (!sigs.length) return "";
  return `
  <div class="feedback" aria-live="polite">
    <h4>第 ${st.snapshot.answered} 题后 · 先给你一条线索</h4>
    ${sigs
      .map(
        (s) => `<div class="sig"><strong style="font-size:13px">${esc(s.title)}</strong><p>${esc(s.text)}</p></div>`
      )
      .join("")}
    <p style="margin-top:6px;color:var(--muted);font-size:12px">这不是结论。做完后，我们会用追问题继续确认。</p>
  </div>`;
}

function updateLiveTime(st) {
  const el = document.querySelector("#liveTime");
  if (!el) return;
  clearInterval(updateLiveTime._t);
  updateLiveTime._t = setInterval(() => {
    const cur = stRef?.items?.[stRef.index];
    if (cur) el.textContent = `本题用时 ${fmtSec(elapsedOf(cur))}s`;
  }, 300);
}

function bind(app, st) {
  const cur = st.items[st.index];

  document.querySelectorAll(".opt").forEach((node) => {
    node.addEventListener("click", (e) => {
      if (e.target.dataset.strike) return;
      const label = node.dataset.label;
      if (cur.firstViewMs === null) cur.firstViewMs = elapsedOf(cur);
      if (cur.selected && cur.selected !== label) cur.answerChanges += 1;
      cur.selected = label;
      cur.committed = false;
      cur.events.push({ type: "select", payload: { label }, at_ms: elapsedOf(cur) });
      draw(app);
    });
  });

  document.querySelectorAll("[data-strike]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const label = btn.dataset.strike;
      if (cur.strikes.includes(label)) {
        cur.strikes = cur.strikes.filter((x) => x !== label);
        cur.events.push({ type: "strike_undo", payload: { label }, at_ms: elapsedOf(cur) });
      } else {
        cur.strikes.push(label);
        cur.events.push({ type: "strike", payload: { label }, at_ms: elapsedOf(cur) });
      }
      draw(app);
    });
  });

  document.querySelector("#prevBtn")?.addEventListener("click", () => {
    commit(app, st, st.index);
    enterItem(st, Math.max(0, st.index - 1));
    draw(app);
  });

  document.querySelector("#submitEarly")?.addEventListener("click", (e) => {
    if (e.currentTarget.dataset.armed) return submitAll(app);
    e.currentTarget.dataset.armed = "1";
    e.currentTarget.textContent = "确认结束？";
    app.toast("再点一次确认结束；作答不到一半，这次结果不会进入报告");
  });

  document.querySelector("#nextBtn")?.addEventListener("click", () => {
    if (!cur.selected) return app.toast("先选一个答案，或者留空后直接下一题；交卷时按未作答处理");
    commit(app, st, st.index);
    if (st.index === st.items.length - 1) return submitAll(app);
    enterItem(st, st.index + 1);
    draw(app);
  });
}

async function commit(app, st, i) {
  const cur = st.items[i];
  if (!cur.selected) return;
  const elapsed = elapsedOf(cur);
  try {
    await app.api.post("/api/responses", {
      session_id: app.state.session.id,
      item_id: cur.item.id,
      phase: "mother",
      seq: i + 1,
      selected: cur.selected,
      elapsed_ms: elapsed,
      first_view_ms: cur.firstViewMs || 0,
      review_count: cur.reviewCount,
      answer_changes: cur.answerChanges,
      events: cur.events,
    });
    cur.committed = true;
    cur.elapsedMs = elapsed;
    cur.events = [];
    if (i + 1 >= 4 && st.snapshotAt < 4) {
      st.snapshotAt = 4;
      const snap = await app.api.get(`/api/snapshot/${app.state.session.id}`);
      st.snapshot = snap;
      if (snap.ready) draw(app);
    }
  } catch (err) {
    app.toast(err.message);
  }
}

async function submitAll(app, auto = false) {
  const st = app.state.exam;
  if (st.submitted) return;
  st.submitted = true;
  clearInterval(tickTimer);
  const cur = st.items[st.index];
  if (cur.selected) await commit(app, st, st.index);
  try {
    const result = await app.api.post(`/api/sessions/${app.state.session.id}/submit`, {});
    app.state.result = result;
    app.state.reviewIndex = 0;
    app.go("#/result");
  } catch (err) {
    st.submitted = false;
    startTicking();
    app.toast(err.message);
  }
}

export function _stop() {
  clearInterval(tickTimer);
  clearInterval(updateLiveTime._t);
}
