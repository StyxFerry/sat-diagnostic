/** home.js —— 首页：不填姓名，直接进入一次 10 题诊断 */
export async function render(app) {
  app.root.innerHTML = `
  <section class="hero hero-wide">
    <div class="hero-copy">
      <span class="eyebrow"><i></i> 10 道 College Board 官方真题 · 约 13 分钟</span>
      <h1>先看清你读句子时，<br/><span class="hl">卡在哪一步。</span></h1>
      <p class="lede">用 10 道官方真题，看看你读句子时到底卡在哪里——是词没认出来、结构没拆开，还是规则没掌握。答错才会换一道更简单的同考点题；你说说当时的想法，老师再确认。做完会拿到一份卡点报告和下一步练法。</p>

      <form class="start-row" id="startForm">
        <button class="btn primary start-btn" type="submit">开始诊断 · 10 道题 <span aria-hidden="true">→</span></button>
        <span class="start-note">约 13 分钟 · 不用填写姓名或学号</span>
      </form>
      <div class="hero-meta">
        <span>10 道官方真题</span>
        <span>答错才追问</span>
        <span>不写姓名或学号</span>
      </div>
    </div>
  </section>

  <section class="journey" aria-label="诊断路径">
    <div class="journey-head">
      <div>
        <span class="label">THE DIAGNOSTIC PATH</span>
        <h2>一次诊断，四步走</h2>
      </div>
      <span class="journey-meta">约 13 分钟 · 10 道题</span>
    </div>

    <ol class="journey-track">
      <li class="journey-step">
        <span class="journey-no">01</span>
        <h3>做 10 道官方题</h3>
        <p>按自己的节奏作答。第 4 题做完，先给你一条线索，不用等到最后。</p>
        <span class="journey-note">做对：继续下一题</span>
      </li>

      <li class="journey-step">
        <span class="journey-no">02</span>
        <h3>只有答错，才追问</h3>
        <p>答错后换一道同考点、词汇更简单的题；不先给解析，也不打断整套作答。</p>
        <div class="journey-branches">
          <span class="good"><b>答对</b> 继续下一题</span>
          <span class="bad"><b>答错</b> 同考点追问</span>
        </div>
        <span class="journey-note">答对不进入第 3 步；做完 10 道题直接看报告。</span>
      </li>

      <li class="journey-step">
        <span class="journey-no">03</span>
        <h3>你和老师，确认卡点</h3>
        <p>追问做对或仍错，都只是线索。你说说当时怎么想，老师再追问一次；两边对上，才写成卡点。</p>
        <span class="journey-note">只处理追问过的错题</span>
      </li>

      <li class="journey-step">
        <span class="journey-no">04</span>
        <h3>拿到报告和练法</h3>
        <p>报告只写这 10 道题：哪些值得再看，下一步先补哪一步、先练哪几道。</p>
        <span class="journey-note">只写这 10 道题，不推断整体水平</span>
      </li>
    </ol>

    <p class="journey-foot">做对不追问；没有错题，也不硬造结论。</p>
  </section>

  <section class="takeaways" aria-label="做完你会拿到">
    <div class="takeaway">
      <span class="t-no">01 / REPORT</span>
      <h3>一张卡点报告</h3>
      <p>只写这 10 道题里值得再看的地方；哪一处只是线索，报告里会分开说。</p>
    </div>
    <div class="takeaway">
      <span class="t-no">02 / NEXT</span>
      <h3>一条练习顺序</h3>
      <p>先补哪一步、先练哪几道，不用自己猜；练法会按你这组题的线索排。</p>
    </div>
    <div class="takeaway">
      <span class="t-no">03 / CONFIRM</span>
      <h3>一个可以确认的卡点</h3>
      <p>你的说法 + 老师确认，两边都齐了，才会把卡点写成最终结论。</p>
    </div>
  </section>

  <section class="source-note">
    <p><strong>题目来源</strong>　题目来自 College Board 官方 SAT Practice Test #5–#10 的 Reading &amp; Writing 模块；题干、选项和答案都是官方原文，没有自编题。做过的题不会再次出现。</p>
    <details class="source-details">
      <summary>题目与方法说明</summary>
      <p>本次从 80 道官方真题中抽 10 道。每道诊断原题配 5 道没做过的阶梯训练题：2 道过渡 + 3 道原难度；同考点题不够时，会从同一主题下的其他考点补位，并在方案里标注。单题作答不足 3 秒不计入分析。这些只是初步线索，需要你的说法 + 老师确认，才会成为结论。</p>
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
