/** home.js —— 首页：唯一入口，输入姓名即可开始诊断 */
import { esc } from "../ui.js";

export async function render(app) {
  app.root.innerHTML = `
  <section class="hero">
    <div class="hero-main">
      <h1>不做套卷，<br/>先查清你到底卡在哪一步。</h1>
      <p>10 道官方母题摸底，答错立刻用一道<b>同考点、更低负荷</b>的真题追问：如果降级题做对了，卡的是词汇或长难句；降级题仍错，卡的是规则本身。结论只算初步证据，必须配合你的自述和老师的追问才锁定。</p>
      <form class="inline-form" id="startForm">
        <input class="input" id="nameInput" placeholder="输入姓名或学号，用于建立你的诊断档案" autocomplete="off" />
        <button class="btn primary" type="submit">开始 10 题诊断 →</button>
      </form>
      <div class="pill-row">
        <span class="pill blue">45 道 College Board 官方真题</span>
        <span class="pill">10 个母题考点族</span>
        <span class="pill">单题 &lt;3 秒自动拦截</span>
        <span class="pill">原题不再重做</span>
      </div>
    </div>
    <div class="hero-side">
      <div class="stat">
        <div class="k">诊断链条</div>
        <div class="v" style="font-size:17px;font-family:inherit;font-weight:500;line-height:1.6">母题 → 降级变体 →<br/>行为归因 → 自述复核 → 教师锁定</div>
        <div class="n">单向线性动线，不跳出去看解析</div>
      </div>
      <div class="stat">
        <div class="k">第一条有效反馈</div>
        <div class="v">第 4 题</div>
        <div class="n">答完 4 题即可看到第一处卡点信号，不用等全部做完</div>
      </div>
      <div class="stat">
        <div class="k">题库真实性</div>
        <div class="v">0 编造</div>
        <div class="n">题干、选项、答案全部来自官方练习册 PDF</div>
      </div>
    </div>
  </section>

  <section class="card">
    <div class="card-head">
      <h3>这套原型为什么不是「刷题」</h3>
      <span class="sub">ECD 病因剥离</span>
    </div>
    <div class="grid c3">
      <div>
        <strong>1. 先测后规划</strong>
        <p style="color:#71767f;font-size:13.5px;margin:6px 0 0">没有任何测评数据时，系统不会生成学习计划。报告里的每一条建议都挂在一道真实作答上。</p>
      </div>
      <div>
        <strong>2. 用变体剥离病因</strong>
        <p style="color:#71767f;font-size:13.5px;margin:6px 0 0">同一考点、同一条逻辑结构，只降低词汇与句法负荷。做对了说明规则会、只是读不动；仍错说明规则没建立。</p>
      </div>
      <div>
        <strong>3. 不靠行为单方面定性</strong>
        <p style="color:#71767f;font-size:13.5px;margin:6px 0 0">系统只给「初步证据」，学生自述与教师追问两者齐备，才写入最终归因。</p>
      </div>
    </div>
    <div class="split-note">题库来源：College Board 官方 SAT Practice Test #5–#10 纸质版（Reading &amp; Writing 模块）。每题在数据后台可追溯到具体 Test / Module / Question 与官方解析页。</div>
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
