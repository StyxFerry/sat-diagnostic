/** admin.js —— 数据后台：落库计数、曝光表、数据库结构、全量导出 */
import { esc, pct } from "../ui.js";

const DEMO = typeof window !== "undefined" && !!window.__SAT_DEMO__;

function fmt(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(
        d.getHours()
      ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export async function render(app) {
  const [summary, schema] = await Promise.all([
    app.api.get("/api/admin/summary"),
    app.api.get("/api/admin/schema"),
  ]);

  const c = summary.counts;
  const tax = summary.taxonomy || {};
  const activeSkills = (tax.topics || []).reduce((n, t) => n + (t.skills || []).filter((s) => s.active).length, 0);
  const totalSkills = (tax.topics || []).reduce((n, t) => n + (t.skills || []).length, 0);

  app.root.innerHTML = `
  <div class="page-head">
    <h1>数据后台（内部）</h1>
    ${DEMO
      ? `<p>这些数字来自真实作答记录。所有作答、选项轨迹、耗时与卡点都存在当前浏览器里，实时可查、可导出；换设备或清缓存会重置。</p>`
      : `<p>这些数字来自真实作答记录。所有作答、选项轨迹、耗时与卡点都在服务端 SQLite 里，实时可查、可导出。</p>`}
  </div>

  <div class="grid c4" style="margin-bottom:18px">
    ${[
      ["学生档案", c.students],
      ["诊断记录", c.sessions],
      ["作答记录", c.responses],
      ["选项轨迹", c.answer_events],
      ["题目曝光", c.exposures],
      ["卡点记录", c.attributions],
      ["练法方案", c.recovery_plans],
      ["题库条目", c.items],
    ]
      .map(
        ([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="n">${
          k === "题库条目" ? `${c.items} 道官方真题（全部可溯源）` : DEMO ? "本机浏览器存储" : "已真实落库"
        }</div></div>`
      )
      .join("")}
  </div>

  <section class="card">
    <div class="card-head">
      <h3>导出</h3>
      <span class="sub">全量作答 + 选项轨迹 + 归因日志（含 BOM，Excel 直接打开）</span>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <a class="btn primary" href="/api/export/csv">导出全部作答与归因日志 CSV</a>
      <a class="btn" href="/api/export/json">导出 JSON</a>
    </div>
    ${DEMO
      ? `<div class="split-note">存储位置：<code>${esc(summary.db_path)}</code>（浏览器 localStorage，非 SQLite）。CSV 每行是一次作答，右侧拼接该题对应的归因字段（行为分支 / 假设 / 自述 / 教师结论 / 是否锁定）。</div>`
      : `<div class="split-note">数据库文件：<code>${esc(summary.db_path)}</code>（WAL 模式）。CSV 每行是一次作答，右侧拼接该题对应的归因字段（行为分支 / 假设 / 自述 / 教师结论 / 是否锁定）。</div>`}
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head">
      <h3>题库与标签体系</h3>
      <span class="sub">静态层对齐官方，动态层为诊断派生</span>
    </div>
    <div class="grid c3">
      <div><div class="k" style="color:var(--muted);font-size:12px">官方 Reading &amp; Writing 领域</div><div style="font-size:22px;font-weight:600;margin-top:4px">4</div><div class="n">Information and Ideas / Craft and Structure / Expression of Ideas / Standard English Conventions</div></div>
      <div><div class="k" style="color:var(--muted);font-size:12px">诊断派生主题 / 微技能</div><div style="font-size:22px;font-weight:600;margin-top:4px">8 / ${totalSkills}</div><div class="n">其中 ${activeSkills} 个微技能有真题样本</div></div>
      <div><div class="k" style="color:var(--muted);font-size:12px">母题池覆盖</div><div style="font-size:22px;font-weight:600;margin-top:4px">6 / 8</div><div class="n">10 个考点族有母题；T5/T6 样本不足未设母题</div></div>
    </div>
    <div class="split-note">注意：College Board 官方 R&amp;W 只有 4 个 domain，并不存在官方「8 主题 32 技能」。这里的 8×32 是本原型为诊断拆分出的<b>派生层</b>，每题同时保留 official_domain / official_skill 字段，可随时回到官方口径。</div>
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head">
      <h3>数据库表结构（实时读取）</h3>
      <span class="sub">${esc(schema.db_path)}</span>
    </div>
    <div class="tbl-scroll">
      <table class="table">
        <thead><tr><th style="width:170px">表名</th><th style="width:80px">行数</th><th>字段</th></tr></thead>
        <tbody>
        ${schema.tables
          .map(
            (t) => `<tr>
          <td><strong>${esc(t.name)}</strong></td>
          <td>${t.rows}</td>
          <td style="color:var(--muted);font-size:12.5px;line-height:1.7">${t.columns
              .map((col) => `${esc(col.name)}<span style="color:var(--faint)"> ${esc(col.type || "")}</span>`)
              .join(" · ")}</td>
        </tr>`
          )
          .join("")}
        </tbody>
      </table>
    </div>
  </section>

  <section class="card" style="margin-top:18px">
    <div class="card-head"><h3>最近的诊断记录</h3><span class="sub">含未完成与没计入分析的记录</span></div>
    ${
      summary.recent && summary.recent.length
        ? `<table class="table"><thead><tr><th>档案</th><th>状态</th><th>作答</th><th>开始时间</th><th></th></tr></thead><tbody>
      ${summary.recent
        .map(
          (r) => `<tr><td>${esc(r.name || "匿名同学")}<span class="sub" style="display:block;color:var(--muted);font-size:10px">${esc(String(r.id || "").slice(-6))}</span></td><td>${
            r.status === "invalid" ? '<span class="badge invalid">未完成</span>' : r.status === "submitted" ? '<span class="badge ok">已完成</span>' : '<span class="badge blue">进行中</span>'
          }</td><td>${r.answered_count ?? 0} / ${r.planned_count ?? 10}</td><td>${esc(fmt(r.started_at))}</td>
          <td>${r.id ? `<a href="#/report" data-sid="${esc(r.id)}" class="btn sm">看报告</a>` : ""}</td></tr>`
        )
        .join("")}
      </tbody></table>`
        : `<div class="empty">还没有诊断记录。</div>`
    }
  </section>`;

  app.root.querySelectorAll("[data-sid]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      app.state.reportSessionId = btn.dataset.sid;
      app.state.session = null;
      app.go("#/report");
    });
  });
}
