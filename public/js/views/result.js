/** result.js —— 交卷结果：先看全貌，再进入错题复核动线 */
import { esc, fmtSec, pct, badge } from "../ui.js";

export async function render(app) {
  const r = app.state.result;
  if (!r) {
    app.root.innerHTML = `
      <div class="empty">
        还没有本次测评的结果。<br/><br/>
        <a class="btn" href="#/">开始一次诊断</a>
        ${app.state.reportSessionId ? `<a class="btn" href="#/report">查看上一次报告</a>` : ""}
      </div>`;
    return;
  }

  const s = r.session;
  const invalidSession = s.status === "invalid";
  const valid = invalidSession ? [] : r.review.filter((x) => x.is_valid);
  const correct = valid.filter((x) => x.is_correct).length;
  const invalidCount = r.review.length - valid.length;
  const wrongValid = r.review.filter((x) => x.is_valid && !x.is_correct);
  // 复核动线只走「错题 + 无效样本」，做对的题不进队列
  const reviewList = invalidSession ? r.review : r.review.filter((x) => !x.is_valid || !x.is_correct);
  app.state.reviewList = reviewList;

  app.root.innerHTML = `
  <div class="page-head">
    <h1>${s.status === "invalid" ? "本次样本无效" : "交卷完成，先别急着看解析"}</h1>
    <p>${
      s.status === "invalid"
        ? esc(s.invalid_reason)
        : `有效作答 ${valid.length} 题，正确 ${correct} 题。下面每一道错题都会被要求做一次变体复核——这才是这次测评真正的产出。`
    }</p>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat">
      <div class="k">有效作答</div>
      <div class="v">${valid.length}<span style="font-size:14px;color:var(--muted)"> / ${r.review.length}</span></div>
      <div class="n">${invalidSession ? "提前交卷：作答不足一半" : invalidCount ? `${invalidCount} 题因秒选被判无效` : "无秒选样本"}</div>
    </div>
    <div class="stat">
      <div class="k">有效正确率</div>
      <div class="v">${invalidSession ? "—" : pct(r.accuracy)}</div>
      <div class="n">${invalidSession ? "样本无效，不做正确率统计" : r.high_accuracy ? "≥90%：单点失误同样强制触发探针" : "未达 90%，按常规触发探针"}</div>
    </div>
    <div class="stat">
      <div class="k">${invalidSession ? "可查看解析" : "待复核错题"}</div>
      <div class="v">${wrongValid.length}</div>
      <div class="n">${invalidSession ? "样本无效：只看解析，不触发变体" : "每题配一道同考点降级变体"}</div>
    </div>
  </div>

  <section class="card">
    <div class="card-head">
      <h3>逐题记录</h3>
      <span class="sub">单题 &lt;3 秒判为秒选：可看解析，但不写入档案、不触发变体</span>
    </div>
    ${r.review
      .map(
        (x, idx) => `
      <div class="list-row">
        <span class="idx">${String(x.seq).padStart(2, "0")}</span>
        <div class="mid">
          <strong>${esc(x.item.micro_skill_name)}</strong>
          <span>${esc(x.item.source.test)} · ${esc(x.item.source.locator)} · 用时 ${fmtSec(x.elapsed_ms)}s${
          x.review_count ? ` · 回看 ${x.review_count} 次` : ""
        }</span>
        </div>
        ${x.is_valid ? (x.is_correct ? badge("ok", "正确") : badge("bad", "错")) : badge("invalid", "无效样本")}
      </div>`
      )
      .join("")}
    <div class="qfoot" style="margin-top:20px">
      <span class="hintline">${invalidSession ? "本次样本无效，只能查看解析；不写入正式档案，也不触发变体。" : wrongValid.length ? "复核时不允许跳题，按顺序一条条走完。" : "本次没有需要复核的错题。"}</span>
      ${
        wrongValid.length
          ? `<button class="btn primary" id="startReview">${invalidSession ? "查看题目解析（不触发变体）" : "进入错题复核 →"}</button>`
          : `<a class="btn" href="#/report">查看能力画像</a>`
      }
    </div>
  </section>`;

  app.root.querySelector("#startReview")?.addEventListener("click", () => {
    app.state.reviewIndex = 0;
    app.go("#/review");
  });
}
