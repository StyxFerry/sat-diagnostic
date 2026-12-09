/** result.js —— 做完之后：先看全貌，再进入「看错因 + 追问」动线 */
import { esc, badge } from "../ui.js";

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
    <h1>${invalidSession ? "这次没做完" : wrongValid.length ? "做完了。看看哪里值得再看。" : "做完了。10 道都做对。"}</h1>
    <p>${
      invalidSession
        ? `作答不到一半；可以看解析，下次完整做。`
        : wrongValid.length
        ? `10 道题，做对 ${correct} 道；${wrongValid.length} 道值得再看。每道错题会先追问一道同考点简单题。`
        : `没有需要再看的题。`
    }</p>
  </div>

  <div class="flow-rail" aria-label="诊断流程">
    <span class="rail-step done"><span class="rail-no">01</span><span class="rail-name">10 题</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step now"><span class="rail-no">02</span><span class="rail-name">结果</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${wrongValid.length ? "todo" : "done"}"><span class="rail-no">03</span><span class="rail-name">追问</span></span>
    <i class="rail-arrow" aria-hidden="true">→</i>
    <span class="rail-step ${wrongValid.length ? "todo" : "now"}"><span class="rail-no">04</span><span class="rail-name">报告</span></span>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat">
      <div class="k">有效作答</div>
      <div class="v">${valid.length}<span style="font-size:14px;color:var(--muted)"> / ${r.review.length}</span></div>
      <div class="n">${invalidSession ? "不足一半" : invalidCount ? `${invalidCount} 题过短` : "全部有效"}</div>
    </div>
    <div class="stat">
      <div class="k">做对</div>
      <div class="v">${invalidSession ? "—" : `${correct}<span style="font-size:14px;color:var(--muted)"> / ${valid.length}</span>`}</div>
      <div class="n">${invalidSession ? "不统计" : "这 10 道题"}</div>
    </div>
    <div class="stat">
      <div class="k">${invalidSession ? "可看解析" : "值得再看"}</div>
      <div class="v">${wrongValid.length}</div>
      <div class="n">${invalidSession ? "只看解析" : "会配同考点题"}</div>
    </div>
  </div>

  <section class="card">
    <div class="card-head">
      <h3>这 10 道题</h3>
      <span class="sub">不到 3 秒不计入</span>
    </div>
    ${r.review
      .map(
        (x, idx) => `
      <div class="list-row">
        <span class="idx">${String(x.seq).padStart(2, "0")}</span>
        <div class="mid">
          <strong>${esc(x.item.micro_skill_name)}</strong>
        </div>
        ${x.is_valid ? (x.is_correct ? badge("ok", "做对") : badge("bad", "做错")) : badge("invalid", "没计入")}
      </div>`
      )
      .join("")}
    <div class="qfoot" style="margin-top:20px">
      <span class="hintline">${invalidSession ? "这次不完整，可看解析。" : wrongValid.length ? "按顺序看。" : ""}</span>
      ${
        wrongValid.length
          ? `<button class="btn primary" id="startReview">${invalidSession ? "看解析" : "逐题看卡点"}</button>`
          : `<a class="btn" href="#/report">查看报告</a>`
      }
    </div>
  </section>`;

  app.root.querySelector("#startReview")?.addEventListener("click", () => {
    app.state.reviewIndex = 0;
    app.go("#/review");
  });
}
