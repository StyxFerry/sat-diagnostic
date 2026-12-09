/** teacher.js —— 教师追问台：把学生说法与教师观察写成最终卡点 */
import { esc, badge, pathBucket } from "../ui.js";

const SELF_MAP = { A: "有几个词不确定", B: "句子没拆开", C: "规则还没掌握", D: "句间关系读偏" };

export async function render(app) {
  const data = await app.api.get("/api/teacher/queue");
  const rows = data.queue || [];
  const locked = rows.filter((r) => r.locked).length;
  const waiting = rows.filter((r) => r.self_check_choice && !r.teacher_note).length;
  const conflicts = rows.filter((r) => r.reconcile_status === "conflict" && !r.teacher_note).length;

  app.root.innerHTML = `
  <div class="page-head">
    <h1>教师追问台</h1>
    <p>这里只处理待确认的线索。学生说法 + 你的追问都齐了，才会确认卡点。</p>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat"><div class="k">等你判断</div><div class="v">${rows.length - locked}</div><div class="n">其中 ${waiting} 条已收到学生说法，等你一句话</div></div>
    <div class="stat"><div class="k">线索有冲突</div><div class="v">${conflicts}</div><div class="n">学生说法和作答线索不一致，需要你追问</div></div>
    <div class="stat"><div class="k">已确认</div><div class="v">${locked}</div><div class="n">学生说法 + 你的追问都齐了</div></div>
  </div>

  ${
    rows.length
      ? rows
          .map((a) => {
            const b = pathBucket(a.hypothesis);
            const who = String(a.student_name || "").startsWith("匿名")
              ? `匿名同学 · ${String(a.session_id || a.id || "").slice(-4)}`
              : a.student_name || "匿名同学";
            return `
    <section class="card" style="margin-bottom:14px">
      <div class="card-head">
        <h3>${esc(who)} · ${esc(a.skill_name)}</h3>
        <div style="display:flex;gap:8px">${a.locked ? badge("ok", "已确认") : badge("warn", "等你判断")} ${badge(
              "blue",
              a.trigger_reason === "high_accuracy_slip" ? "少数错题也回看" : "常规追问"
            )}</div>
      </div>
      <div class="evidence">
        <span>原题 <b>${esc(a.mother_item_id)}</b>（${esc(a.topic_name)}）</span>
        <span>追问：${esc(a.variant_item_id || "无")} → ${a.variant_is_correct === 1 ? "做对" : a.variant_is_correct === 0 ? "做错" : "未作答"}</span>
        <span>初步线索：<b>${esc(b.name)}</b></span>
      </div>
      <div class="mini-flow" aria-label="单题证据链">
        <span class="done">原题答错</span><i>→</i>
        <span class="${a.variant_is_correct === 1 || a.variant_is_correct === 0 ? "done" : "now"}">追问${a.variant_is_correct === 1 ? "做对" : a.variant_is_correct === 0 ? "仍错" : "待作答"}</span><i>→</i>
        <span class="${a.self_check_choice ? "done" : "now"}">学生说法</span><i>→</i>
        <span class="${a.locked ? "done" : a.teacher_note ? "now" : "todo"}">老师确认</span>
      </div>
      <div class="evidence">
        <span>学生说法：${a.self_check_choice ? esc(SELF_MAP[a.self_check_choice] || a.self_check_choice) : "（未填写）"}</span>
        <span>线索一致性：${esc({ consistent: "一致", conflict: "冲突（需你判断）", pending: "待学生说法" }[a.reconcile_status] || "待学生说法")}${
          a.reconcile_note ? ` · ${esc(a.reconcile_note)}` : ""
        }</span>
      </div>
      <div style="margin-top:12px">
        <textarea class="input" data-note="${esc(a.id)}" rows="2" placeholder="写下你的追问结论，例如「能拆句子，但把 however 当成因果」">${esc(
              a.teacher_note || ""
            )}</textarea>
        <div style="display:flex;gap:10px;margin-top:10px;align-items:center;flex-wrap:wrap">
          <select class="input" data-label="${esc(a.id)}" style="max-width:220px">
            <option value="">按线索一致性自动判断</option>
            <option value="词汇卡壳">判断：词义或词性卡住</option>
            <option value="句法断层">判断：长句拆不开</option>
            <option value="核心规则不会">判断：规则还没掌握</option>
            <option value="逻辑关系误判">判断：句间关系读偏</option>
          </select>
          <button class="btn sm primary" data-save="${esc(a.id)}">保存并确认</button>
          <span class="hintline" data-msg="${esc(a.id)}">${a.locked ? `已确认：${esc(a.final_label || "")}` : ""}</span>
        </div>
      </div>
    </section>`;
          })
          .join("")
      : `<div class="empty">还没有卡点记录。学生做完诊断后，在结果页对错题做完追问，这里才会出现待确认的线索。</div>`
  }`;

  app.root.querySelectorAll("[data-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.save;
      const note = app.root.querySelector(`[data-note="${id}"]`).value.trim();
      const final_label = app.root.querySelector(`[data-label="${id}"]`).value || null;
      if (!note) return app.toast("先写一句追问结论，不能只点确认");
      btn.disabled = true;
      try {
        const res = await app.api.post(`/api/attributions/${id}/teacher-note`, { note, final_label });
        const a = res.attribution;
        app.toast(a.locked ? "已确认卡点" : "已保存，但学生还缺说法，暂时不能确认");
        render(app);
      } catch (err) {
        app.toast(err.message);
        btn.disabled = false;
      }
    });
  });
}
