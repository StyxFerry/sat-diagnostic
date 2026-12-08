/** teacher.js —— 教师追问台：把学生自述与教师观察写成最终归因 */
import { esc, badge, pathBucket } from "../ui.js";

const SELF_MAP = { A: "词汇不认识", B: "句子没拆开", C: "规则本身不会", D: "逻辑关系读反" };

export async function render(app) {
  const data = await app.api.get("/api/teacher/queue");
  const rows = data.queue || [];
  const locked = rows.filter((r) => r.locked).length;
  const waiting = rows.filter((r) => r.self_check_choice && !r.teacher_note).length;

  app.root.innerHTML = `
  <div class="page-head">
    <h1>教师追问台</h1>
    <p>系统只交「初步证据 + 学生自述」，最终归因由你签字。学生自述与你的追问两者齐备才会锁定。</p>
  </div>

  <div class="grid c3" style="margin-bottom:18px">
    <div class="stat"><div class="k">待处理</div><div class="v">${rows.length - locked}</div><div class="n">其中 ${waiting} 条已收到学生自述，等你一句话</div></div>
    <div class="stat"><div class="k">已锁定</div><div class="v">${locked}</div><div class="n">双证据齐备</div></div>
    <div class="stat"><div class="k">队列容量</div><div class="v">50</div><div class="n">最近 50 条归因记录</div></div>
  </div>

  ${
    rows.length
      ? rows
          .map((a) => {
            const b = pathBucket(a.hypothesis);
            return `
    <section class="card" style="margin-bottom:14px">
      <div class="card-head">
        <h3>${esc(a.student_name)} · ${esc(a.skill_name)}</h3>
        <div style="display:flex;gap:8px">${a.locked ? badge("ok", "已锁定") : badge("warn", "待裁定")} ${badge(
              "blue",
              a.trigger_reason === "high_accuracy_slip" ? "高准确率单点失误" : "常规错题"
            )}</div>
      </div>
      <div class="evidence">
        <span>母题 <b>${esc(a.mother_item_id)}</b>（${esc(a.topic_name)}）</span>
        <span>变体：${esc(a.variant_item_id || "无")} → ${a.variant_is_correct === 1 ? "做对" : a.variant_is_correct === 0 ? "做错" : "未作答"}</span>
        <span>行为初判：<b>${esc(b.name)}</b></span>
      </div>
      <div class="evidence">
        <span>学生自述：${a.self_check_choice ? esc(SELF_MAP[a.self_check_choice] || a.self_check_choice) : "（未填写）"}</span>
        <span>一致性：${esc({ consistent: "一致", conflict: "冲突（需你裁定）", pending: "待自述" }[a.reconcile_status] || "待自述")}${
          a.reconcile_note ? ` · ${esc(a.reconcile_note)}` : ""
        }</span>
      </div>
      <div style="margin-top:12px">
        <textarea class="input" data-note="${esc(a.id)}" rows="2" placeholder="写下你的追问结论，例如「能拆句子但把 however 当成因果」">${esc(
              a.teacher_note || ""
            )}</textarea>
        <div style="display:flex;gap:10px;margin-top:10px;align-items:center;flex-wrap:wrap">
          <select class="input" data-label="${esc(a.id)}" style="max-width:220px">
            <option value="">按一致性自动判定</option>
            <option value="词汇卡壳">裁定：词汇卡壳</option>
            <option value="句法断层">裁定：句法断层</option>
            <option value="核心规则不会">裁定：核心规则不会</option>
            <option value="逻辑关系误判">裁定：逻辑关系误判</option>
          </select>
          <button class="btn sm primary" data-save="${esc(a.id)}">保存并尝试锁定</button>
          <span class="hintline" data-msg="${esc(a.id)}">${a.locked ? `已锁定：${esc(a.final_label || "")}` : ""}</span>
        </div>
      </div>
    </section>`;
          })
          .join("")
      : `<div class="empty">还没有归因记录。先让学生做一次诊断，错题会自动进入这里。</div>`
  }`;

  app.root.querySelectorAll("[data-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.save;
      const note = app.root.querySelector(`[data-note="${id}"]`).value.trim();
      const final_label = app.root.querySelector(`[data-label="${id}"]`).value || null;
      if (!note) return app.toast("先写一句追问结论，不能只签字");
      btn.disabled = true;
      try {
        const res = await app.api.post(`/api/attributions/${id}/teacher-note`, { note, final_label });
        const a = res.attribution;
        app.toast(a.locked ? "已锁定最终归因" : "已保存，但学生还缺自述，暂不锁定");
        render(app);
      } catch (err) {
        app.toast(err.message);
        btn.disabled = false;
      }
    });
  });
}
