/** home_v1.js —— 版本二：第一版视觉、当前匿名流程 */
export async function render(app) {
  app.root.innerHTML = `
  <section class="hero">
    <div class="hero-main">
      <span class="eyebrow"><i></i> 10 道官方真题 · 约 13 分钟</span>
      <h1>读句子，<br/><span class="hl">卡在哪一步。</span></h1>
      <p>看看你卡在词、句子，还是规则。答错才追问，做完拿到卡点报告和练法。</p>

      <form class="inline-form" id="startForm">
        <button class="btn primary start-btn" type="submit">开始诊断 · 10 道题 →</button>
      </form>
      <div class="hintline start-note">不写姓名或学号</div>

      <div class="pill-row">
        <span class="pill blue">10 道官方真题</span>
        <span class="pill">10 个母题考点族</span>
        <span class="pill">单题 &lt;3 秒不计入</span>
        <span class="pill">原题不再重做</span>
      </div>
    </div>

    <div class="hero-side">
      <div class="stat">
        <div class="k">诊断链条</div>
        <div class="v chain">10 道母题 → 同考点变体<br/>→ 说清卡点 → 教师确认</div>
        <div class="n">单向动线，不跳出去看解析</div>
      </div>
      <div class="stat">
        <div class="k">第一条有效反馈</div>
        <div class="v">第 4 题</div>
        <div class="n">答完 4 题先看到第一处卡点信号，不用等全部做完</div>
      </div>
      <div class="stat">
        <div class="k">题库真实性</div>
        <div class="v">0 编造</div>
        <div class="n">题干、选项、答案来自 College Board 官方题</div>
      </div>
    </div>
  </section>

  <section class="card method-card">
    <div class="card-head">
      <h3>这套诊断为什么不是「刷题」</h3>
      <span class="sub">10 道母题 · 5 道阶梯题</span>
    </div>
    <div class="grid c3 method-grid">
      <div class="method-point">
        <h4>1. 先测后规划</h4>
        <p>没有测评数据，不先给学习计划。报告里的每条建议都挂在一道真实作答上。</p>
      </div>
      <div class="method-point">
        <h4>2. 变体隔离卡点</h4>
        <p>只换同考点、更低词汇与句法负荷的题；看是词、句子，还是规则没掌握。</p>
      </div>
      <div class="method-point">
        <h4>3. 不靠单方面定性</h4>
        <p>学生说当时怎么想，老师再追问确认；两边齐了，才写最终卡点。</p>
      </div>
    </div>
    <div class="split-note">题目来自 College Board 官方 SAT Practice Test #5–#10；这组只说明这 10 道题，不推断整体水平。</div>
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
