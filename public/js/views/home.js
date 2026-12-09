/** home.js —— 首页：不填姓名，直接进入一次 10 题诊断 */
export async function render(app) {
  app.root.innerHTML = `
  <section class="hero hero-wide">
    <div class="hero-copy">
      <span class="eyebrow"><i></i> 10 道官方真题 · 约 13 分钟</span>
      <h1>读句子，<br/><span class="hl">卡在哪一步。</span></h1>
      <p class="lede">看看你卡在词、句子，还是规则。答错才追问，做完拿到卡点报告和练法。</p>

      <form class="start-row" id="startForm">
        <button class="btn primary start-btn" type="submit">开始诊断 · 10 道题 <span aria-hidden="true">→</span></button>
        <span class="start-note">不写姓名或学号</span>
      </form>
      <div class="hero-meta">
        <span>10 道真题</span>
        <span>答错才追问</span>
      </div>
    </div>
  </section>

  <section class="journey" aria-label="诊断路径">
    <div class="journey-head">
      <h2>诊断路径</h2>
    </div>

    <ol class="journey-track">
      <li class="journey-step">
        <span class="journey-no">01</span>
        <h3>做 10 道题</h3>
        <p>第 4 题后，先给一条线索。</p>
      </li>

      <li class="journey-step">
        <span class="journey-no">02</span>
        <h3>答错，才追问</h3>
        <p>换一道同考点、更简单的题。</p>
        <div class="journey-branches">
          <span class="good"><b>答对</b> → 下一题</span>
          <span class="bad"><b>答错</b> → 追问</span>
        </div>
      </li>

      <li class="journey-step">
        <span class="journey-no">03</span>
        <h3>和老师确认</h3>
        <p>你说当时怎么想，老师再确认。</p>
      </li>

      <li class="journey-step">
        <span class="journey-no">04</span>
        <h3>看报告和练法</h3>
        <p>只写这 10 道题，下一步练什么。</p>
      </li>
    </ol>
  </section>`;

  const form = app.root.querySelector("#startForm");
  const btn = form.querySelector("button");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    btn.disabled = true;
    btn.textContent = "正在准备题目…";
    try {
      const data = await app.api.post("/api/session/start", { anonymous_id: anonymousId() });
      app.state.session = { id: data.session_id, student: data.student, planned: data.planned_count };
      app.state.items = data.items;
      localStorage.setItem("last_session", data.session_id);
      app.state.exam = examInit(data);
      app.go("#/exam");
    } catch (err) {
      app.toast(err.message);
      btn.disabled = false;
      btn.innerHTML = '开始诊断 · 10 道题 <span aria-hidden="true">→</span>';
    }
  });
}

function anonymousId() {
  const key = "sat_anonymous_student";
  let id = localStorage.getItem(key);
  if (!id) {
    const rand = globalThis.crypto?.randomUUID
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 18)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    id = `stu_anon_${rand}`;
    localStorage.setItem(key, id);
  }
  return id;
}

function examInit(data) {
  return {
    index: 0,
    timerLeft: data.planned_count * 78,
    timerRunning: false,
    items: data.items.map((item) => ({
      item,
      selected: null,
      strikes: [],
      firstViewMs: null,
      answerChanges: 0,
      reviewCount: 0,
      committed: false,
      elapsedMs: 0,
      enterAt: null,
      pausedMs: 0,
      pauseAt: null,
      events: [],
    })),
    snapshot: null,
    snapshotAt: -1,
    submitted: false,
    notes: data.notes || [],
  };
}
