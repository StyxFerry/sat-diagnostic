/** ui.js —— 通用渲染工具：转义、题干标记、标签、提示 */

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** 把题干里的 <<BLANK>> / <<U>>…<</U>> / • 笔记列表渲染成 HTML */
export function passageHtml(text) {
  if (!text) return "";
  const mark = (s) =>
    s
      .replace(/&lt;&lt;BLANK&gt;&gt;/g, '<span class="blank" aria-label="blank"></span>')
      .replace(/&lt;&lt;U&gt;&gt;/g, "<u>")
      .replace(/&lt;&lt;\/U&gt;&gt;/g, "</u>");

  if (text.includes("•")) {
    const idx = text.indexOf("•");
    const intro = text.slice(0, idx).trim();
    const items = text.slice(idx).split("•").map((x) => x.trim()).filter(Boolean);
    return `<div class="passage">${mark(esc(intro))}<ul class="notes">${items
      .map((i) => `<li>${mark(esc(i))}</li>`)
      .join("")}</ul></div>`;
  }
  return `<div class="passage">${mark(esc(text))}</div>`;
}

export function meter(score, label, color = "blue") {
  const dots = Array.from({ length: 5 }, (_, i) => i + 1);
  return `<span class="meter" title="${esc(label)}">${dots
    .map((d) => `<i class="${d <= score ? "on " + color : ""}"></i>`)
    .join("")}</span>`;
}

export const fmtSec = (ms) => (ms / 1000).toFixed(1);
export const pct = (v) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);
export const clock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

let toastEl;
export function toast(msg) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "toast";
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => toastEl.classList.remove("show"), 2400);
}

export const tierLabel = (t) => ({ mother: "母题", easy: "降维变体", parallel: "平行新题" }[t] || t);
export const studentBucketName = (key) => ({
  core_rule: "规则还没掌握",
  logic: "句间关系读偏",
  mixed: "词和句子都有点卡",
  lexical: "词义或词性卡住",
  syntax: "长句拆不开",
  other: "还没形成明确线索",
}[key] || "还没形成明确线索");
export const badge = (kind, text) => `<span class="badge ${kind}">${esc(text)}</span>`;

/** 把归因标签（可能是英文键，也可能是中文最终标签）统一归到 4 个病理桶 */
export function pathBucket(label) {
  const s = String(label || "");
  const raw = { core_rule: "core_rule", logic: "logic", lexical: "lexical", syntax: "syntax", lexical_or_syntax: "mixed" }[s];
  if (raw === "core_rule") return { key: "core_rule", name: "核心规则不会", note: "规则本身没建立，降级也救不了" };
  if (raw === "logic") return { key: "logic", name: "逻辑关系误判", note: "句间关系读反或读不出" };
  if (raw === "mixed") return { key: "mixed", name: "词汇 + 句法（未分离）", note: "两项负荷同时超标" };
  if (raw === "lexical") return { key: "lexical", name: "词汇卡壳", note: "词义/词性不认识导致读偏" };
  if (raw === "syntax") return { key: "syntax", name: "句法断层", note: "长句结构拆不开" };
  if (s.includes("核心规则")) return { key: "core_rule", name: "核心规则不会", note: "规则本身没建立，降级也救不了" };
  if (s.includes("逻辑")) return { key: "logic", name: "逻辑关系误判", note: "句间关系读反或读不出" };
  if (s.includes("词汇") && s.includes("长难句")) return { key: "mixed", name: "词汇 + 句法（未分离）", note: "两项负荷同时超标" };
  if (s.includes("词汇") || s === "lexical") return { key: "lexical", name: "词汇卡壳", note: "词义/词性不认识导致读偏" };
  if (s.includes("句法") || s === "syntax") return { key: "syntax", name: "句法断层", note: "长句结构拆不开" };
  return { key: "other", name: s || "未归因", note: "" };
}
