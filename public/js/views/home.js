/** home.js —— 首页：唯一入口，输入姓名即可开始诊断 */
import { esc } from "../ui.js";

export async function render(app) {
  app.root.innerHTML = `
  <section class="hero">
    <div class="hero-copy">
      <span class="eyebrow"><i></i> College Board · Official Practice Tests 5–10</span>
      <h1>不做套卷，<br/>先找到你 <span class="hl">丢分的那一步</span>。</h1>
      <p class="lede">10 道官方母题摸底。答错不急着给解析，而是立刻换一道<b>同考点、更低负荷</b>的真题追问：降级题做对，卡的是词汇或长难句；降级题仍错，才是规则本身没建立。</p>

      <form class="start-form" id="startForm">
        <input class="input" id="nameInput" placeholder="输入姓名或学号，建立诊断档案" autocomplete="off" aria-label="姓名或学号" />
        <button class="btn primary" type="submit">开始 10 题诊断 <span aria-hidden="true">→</span></button>
      </form>
      <div class="hero-meta">
        <span>80 道官方真题</span>
        <span>10 个母题考点族</span>
        <span>单题 &lt;3 秒自动拦截</span>
        <span>已做原题不再出现</span>
      </div>
    </div>

    <aside class="console" aria-label="诊断流程预览">
      <div class="console-head">
        <span class="label">Diagnostic Console</span>
        <span class="live">Live</span>
      </div>

      <div class="diag-steps">
        <div class="diag-step done">
          <span class="diag-no">01</span>
          <div class="diag-body"><strong>母题作答</strong><small>10 道 · 记录选项轨迹与单题耗时</small></div>
          <span class="diag-tag">REC</span>
        </div>
        <div class="diag-step live">
          <span class="diag-no">02</span>
          <div class="diag-body"><strong>降级变体追问</strong><small>同考点 · 自动降低词汇 / 句法负荷</small></div>
          <span class="diag-tag">AUTO</span>
        </div>
        <div class="diag-step">
          <span class="diag-no">03</span>
          <div class="diag-body"><strong>行为初判</strong><small>词汇卡壳 / 句法断层 / 核心规则不会</small></div>
          <span class="diag-tag">SIGNAL</span>
        </div>
        <div class="diag-step">
          <span class="diag-no">04</span>
          <div class="diag-body"><strong>双签锁定</strong><small>学生自述 + 教师追问，缺一不算结论</small></div>
          <span class="diag-tag">LOCK</span>
        </div>
      </div>

      <div class="console-metrics">
        <div class="cmetric"><div class="k">Mother items</div><div class="v">10</div><div class="n">覆盖 6 / 8 主题</div></div>
        <div class="cmetric"><div class="k">Official</div><div class="v">80</div><div class="n">题干 · 选项 · 答案</div></div>
        <div class="cmetric"><div class="k">Fabricated</div><div class="v">0</div><div class="n">零自编题</div></div>
      </div>

      <div class="console-foot">
        <span>第一条有效反馈 · <b>第 4 题完成后</b></span>
        <span class="dotpulse">● 无需交卷</span>
      </div>
    </aside>
  </section>

  <section class="feature-grid">
    <article class="feature">
      <span class="fno">01 / PRINCIPLE</span>
      <h3>先诊断，后规划</h3>
      <p>没有任何测评数据时，系统不会生成学习计划。报告里的每一条建议，都必须挂在一道真实作答上。</p>
    </article>
    <article class="feature">
      <span class="fno">02 / METHOD</span>
      <h3>用变体剥离病因</h3>
      <p>同一考点、同一条逻辑结构，只降低词汇与句法负荷。做对说明规则会、只是读不动；仍错说明规则没建立。</p>
    </article>
    <article class="feature">
      <span class="fno">03 / EVIDENCE</span>
      <h3>行为只算初步证据</h3>
      <p>系统不靠对错单方面定性。学生自述与教师追问两者齐备，才写入最终归因——避免把「猜对」当成「掌握」。</p>
    </article>
  </section>

  <section class="source-note">
    <div>
      <strong>题库与训练完整性。</strong>
      题干、选项、答案全部来自 College Board 官方 SAT Practice Test #5–#10 Reading &amp; Writing 模块，可追溯到具体 Test / Module / Question 与官方解析页。
      已录入 80 道真题；每道母题都配 5 道未曝光的阶梯训练题（2 道降维过渡 + 3 道原难度平行），同考点族不足时从同一主题下的其他微技能补位，并明确标注，绝不重复学生已做过的原题。
    </div>
  </section>`;

  const form = app.root.querySelector("#startForm");
  const input = app.root.querySelector("#nameInput");
  input.focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return app.toast("请先填写姓名或学号");
    const btn = form.querySelector("button");
    btn.disabled = true;
    btn.textContent = "正在装载题目…";
    try {
      const data = await app.api.post("/api/session/start", { name });
      app.state.session = { id: data.session_id, student: data.student, planned: data.planned_count };
      app.state.items = data.items;
      localStorage.setItem("last_session", data.session_id);
      app.state.exam = examInit(data);
      app.go("#/exam");
    } catch (err) {
      app.toast(err.message);
      btn.disabled = false;
      btn.textContent = "开始 10 题诊断 →";
    }
  });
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
