/** result.js —— 做完之后：先看全貌，再进入「看错因 + 追问」动线 */
import { esc, fmtSec, badge } from "../ui.js";

export async function render(app) {
  const r = app.state.result;
  if (!r) {
    app.root.innerHTML = `
      <div class="empty">
        还没有这次诊断的结果。<br/><br/>
        <a class="btn" href="#/">开始一次诊断</a>
        ${app.state.reportSessionId ? `<a class="btn" href="#/report">查看上次诊断</a>` : ""}
      </div>`;
    return;
  }

  const s = r.session;
  const invalidSession = s.status === "invalid";
  const valid = invalidSession ? [] : r.review.filter((x) => x.is_valid);
  const correct = valid.filter((x) => x.is_correct).length;
  const invalidCount = r.review.length - valid.length;
  const wrongValid = r.review.filter((x) => x.is_valid && !x.is_correct);
  // 看错因动线只走「错题 + 没计入的题」，做对的题不进入队列
  const reviewList = invalidSession ? r.review : r.review.filter((x) => !x.is_valid || !x.is_correct);
  app.state.reviewList = reviewList;

  app.root.innerHTML = `
  <div class="page-head">
    <h1>${invalidSession ? "这次结果还不完整" : "做完了。先看看这 10 道题错在哪一步"}</h1>
    <p>${
      invalidSession
        ? `作答不到一半，暂时不能形成可靠判断。你仍然可以看解析，但这次结果不会进入报告。`
        : `10 道题里，你做对了 ${correct} 道。接下来，每道错题都会让你再做一道更简单的同考点题——这份报告真正有用的部分在这里。`
    }</p>
  </div>

  <div class="flow-rail" aria-label="诊断流程">
    <span class="rail-step done"><span class="rail-no">01</span><span class="rail-name">10 道题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step now"><span class="rail-no">02</span><span class="rail-name">看这组题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${wrongValid.length ? "todo" : "done"}"><span class="rail-no">03</span><span class="rail-name">逐题追问</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${wrongValid.length ? "todo" : "now"}"><span class="rail-no">04</span><span class="rail-name">报告 + 练法</span></span>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat">
      <div class="k">计入分析</div>
      <div class="v">${valid.length}<span style="font-size:14px;color:var(--muted)"> / ${r.review.length}</span></div>
      <div class="n">${invalidSession ? "这次计入分析不足一半" : invalidCount ? `${invalidCount} 题作答不到 3 秒` : "没有作答过短的题"}</div>
    </div>
    <div class="stat">
      <div class="k">这组题做对</div>
      <div class="v">${invalidSession ? "—" : `${correct}<span style="font-size:14px;color:var(--muted)"> / ${valid.length}</span>`}</div>
      <div class="n">${invalidSession ? "这次不做正确率统计" : "只描述这 10 道题，不是 SAT 分数"}</div>
    </div>
    <div class="stat">
      <div class="k">${invalidSession ? "可看解析" : "需要再看一遍"}</div>
      <div class="v">${wrongValid.length}</div>
      <div class="n">${invalidSession ? "这次不追问，只看解析" : "每题配一道更简单的同考点题"}</div>
    </div>
  </div>

  <section class="card">
    <div class="card-head">
      <h3>这 10 道题</h3>
      <span class="sub">作答不到 3 秒的题，不算进这次分析</span>
    </div>
    ${r.review
      .map(
        (x, idx) => `
      <div class="list-row">
        <span class="idx">${String(x.seq).padStart(2, "0")}</span>
        <div class="mid">
          <strong>${esc(x.item.micro_skill_name)}</strong>
          <span>官方真题 · ${esc(x.item.source.test)} ${esc(x.item.source.locator)} · 用时 ${fmtSec(x.elapsed_ms)}s${
          x.review_count ? ` · 回看 ${x.review_count} 次` : ""
        }</span>
        </div>
        ${x.is_valid ? (x.is_correct ? badge("ok", "做对") : badge("bad", "做错")) : badge("invalid", "没计入")}
      </div>`
      )
      .join("")}
    <div class="qfoot" style="margin-top:20px">
      <span class="hintline">${
        invalidSession
          ? "这次结果不完整，可以看解析，但不进入报告。"
          : wrongValid.length
          ? "看错因时会按顺序进行，不跳题。"
          : "这次没有需要再看一遍的题。"
      }</span>
      ${
        wrongValid.length
          ? `<button class="btn primary" id="startReview">${
              invalidSession ? "查看题目解析（不做追问）" : "开始看错因 →"
            }</button>`
          : `<a class="btn" href="#/report">查看我的报告</a>`
      }
    </div>
  </section>`;

  app.root.querySelector("#startReview")?.addEventListener("click", () => {
    app.state.reviewIndex = 0;
    app.go("#/review");
  });
}
