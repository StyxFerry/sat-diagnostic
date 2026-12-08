/** app.js —— 路由与全局状态（视图在 views/ 下，按需替换即可） */
import { api } from "./api.js";
import { toast } from "./ui.js";
import * as homeView from "./views/home.js";
import * as examView from "./views/exam.js";
import * as resultView from "./views/result.js";
import * as reviewView from "./views/review.js";
import * as reportView from "./views/report.js";
import * as teacherView from "./views/teacher.js";
import * as adminView from "./views/admin.js";

export const app = {
  root: document.getElementById("app"),
  api,
  toast,
  state: {
    session: null,
    items: [],
    exam: null,
    result: null,
    report: null,
    reportSessionId: localStorage.getItem("last_session") || null,
    reviewIndex: 0,
  },
  go(hash) {
    if (location.hash === hash) route();
    else location.hash = hash;
  },
};

const routes = [
  ["#/", homeView],
  ["#/exam", examView],
  ["#/result", resultView],
  ["#/review", reviewView],
  ["#/report", reportView],
  ["#/teacher", teacherView],
  ["#/admin", adminView],
];

const TITLES = {
  "#/": "home",
  "#/report": "report",
  "#/teacher": "teacher",
  "#/admin": "admin",
};

async function route() {
  const full = location.hash || "#/";
  const path = full.split("?")[0];
  const query = new URLSearchParams(full.split("?")[1] || "");
  const entry = routes.find(([p]) => p === path) || routes[0];
  const navKey = TITLES[path] || "";
  document.querySelectorAll(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.nav === navKey));

  app.root.innerHTML = '<div class="loading">载入中…</div>';
  try {
    await entry[1].render(app, { query });
  } catch (err) {
    console.error(err);
    app.root.innerHTML = `<div class="empty">出错了：${err.message}</div>`;
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

window.addEventListener("hashchange", route);
window.addEventListener("DOMContentLoaded", route);
