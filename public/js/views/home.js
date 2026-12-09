/** home.js —— 首页：不填姓名，直接进入一次 10 题诊断 */
export async function render(app) {
  app.root.innerHTML = `
  <section class="hero">
    <div class="hero-copy">
      <span class="eyebrow"><i></i> 10 道 College Board 官方真题 · 一次阅读诊断</span>
      <h1>不做套卷，<br/>先找到你 <span class="hl">丢分的那一步</span>。</h1>
      <p class="lede">先做 10 道 College Board 官方真题。答错时不会先甩给你一大段解析，而是马上换一道更简单的同考点题：如果这道你读懂了，可能只是词或句子卡住；如果还错，才说明规则还没掌握。做完你会拿到一张卡点报告和下一步练法。</p>

      <form class="start-row" id="startForm">
        <button class="btn primary start-btn" type="submit">开始诊断 · 10 道题 <span aria-hidden="true">→</span></button>
        <span class="start-note">约 13 分钟 · 不用填写姓名或学号</span>
      </form>
      <div class="hero-meta">
        <span>从 80 道官方真题中抽 10 道</span>
        <span>做过的题不会重复出现</span>
        <span>答错会追问，不会直接结束</span>
      </div>
    </div>

    <aside class="flow" aria-label="诊断流程图">
      <div class="flow-head">
        <span class="label">THE DIAGNOSTIC FLOW</span>
        <span class="flow-count">13 MIN / 10 ITEMS</span>
      </div>

      <div class="flow-map">
        <div class="flow-start"><span>START</span><b>现在</b></div>

        <div class="flow-node">
          <span class="flow-no">01</span>
          <div class="flow-copy">
            <h3>先做 10 道真题</h3>
            <p>每题都可以改答；第 4 题后先给你一条线索。</p>
            <div class="flow-chips"><span>约 13 分钟</span><span>每答一题都在推进</span></div>
          </div>
        </div>

        <div class="flow-link" aria-hidden="true"></div>

        <div class="flow-decision">
          <span class="flow-diamond" aria-hidden="true">◇</span>
          <b>这道题答对了吗？</b>
        </div>

        <div class="flow-fork" role="group" aria-label="答对与答错两条分支">
          <div class="flow-branch flow-branch-good">
            <span class="flow-branch-tag">YES / 答对</span>
            <b>继续下一题</b>
            <small>不打断，也不追问</small>
          </div>
          <div class="flow-branch flow-branch-bad">
            <span class="flow-branch-tag">NO / 答错</span>
            <b>换一道更简单的同考点题</b>
            <small>不结束，也不先甩解析</small>
          </div>
        </div>

        <div class="flow-merge"><span aria-hidden="true">↓</span><b>两条路径在这里汇合</b></div>

        <div class="flow-node">
          <span class="flow-no">02</span>
          <div class="flow-copy">
            <h3>看追问的结果</h3>
            <p>同考点、但词汇更简单、句子更短。追问之后，才看这道题把你带到哪一步。</p>
            <div class="flow-clues">
              <div class="flow-clue">
                <span class="flow-clue-mark">A</span>
                <div><b>追问做对</b><small>可能卡在词或句子，而不是规则本身</small></div>
              </div>
              <div class="flow-clue">
                <span class="flow-clue-mark">B</span>
                <div><b>追问仍错</b><small>可能规则还没掌握，需要先补这一处</small></div>
              </div>
            </div>
            <span class="flow-fine">这两条都只是线索，不是结论。</span>
          </div>
        </div>

        <div class="flow-link" aria-hidden="true"></div>

        <div class="flow-node">
          <span class="flow-no">03</span>
          <div class="flow-copy">
            <h3>你来说，老师再确认</h3>
            <p>你说说当时怎么想的，老师再追问一次。两边都有，才会把卡点写成最终结论。</p>
            <div class="flow-gate"><span>学生说法</span><i>+</i><span>老师确认</span><i>=</span><b>最终卡点</b></div>
          </div>
        </div>

        <div class="flow-link" aria-hidden="true"></div>

        <div class="flow-node flow-node-final">
          <span class="flow-no">04</span>
          <div class="flow-copy">
            <h3>拿到报告和下一步练法</h3>
            <p>哪类题要先补、先做哪几道，报告里会直接列出来。</p>
            <span class="flow-end">REPORT / 下一步</span>
          </div>
        </div>
      </div>

      <div class="flow-foot">
        <span>做对不追问；整套只错一处，也会追问一次。</span>
        <span>没有错题，不硬造结论。</span>
      </div>
    </aside>
  </section>

  <section class="feature-grid">
    <article class="feature">
      <span class="fno">01 / PRINCIPLE</span>
      <h3>先看清问题，再决定练什么</h3>
      <p>没有做题数据时，我们不会给你排学习计划。每条建议都要对应你真实做过的一道题。</p>
    </article>
    <article class="feature">
      <span class="fno">02 / METHOD</span>
      <h3>换一道简单题，分清「读不懂」和「不会」</h3>
      <p>同一个考点，只把词换简单、句子拆短。追问做对，可能只是阅读卡住；追问还错，才说明规则没建立。</p>
    </article>
    <article class="feature">
      <span class="fno">03 / EVIDENCE</span>
      <h3>不替你做结论</h3>
      <p>对错只是线索。你说出当时的想法，老师再确认，才会把卡点写成结论——避免把「猜对」当成「会」。</p>
    </article>
  </section>

  <section class="source-note">
    <p><strong>题目来源</strong>　题目来自 College Board 官方 SAT Practice Test #5–#10 的 Reading &amp; Writing 模块；题干、选项和答案都是官方原文，没有自编题。做过的题不会再次出现。</p>
    <details class="source-details">
      <summary>题目与方法说明</summary>
      <p>已录入 80 道官方真题，可追溯到具体 Test / Module / Question 与官方解析页。每道诊断原题都配 5 道没做过的阶梯训练题：2 道过渡 + 3 道原难度；同考点族不足时，从同一主题下的其他微技能补位，并在方案里标注。单题作答不足 3 秒不计入分析。这些只是初步线索，需要你的说法 + 老师确认，才会成为结论。</p>
    </details>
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
