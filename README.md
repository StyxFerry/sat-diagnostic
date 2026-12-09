# SAT 语法诊断 · Thinktown 小范围测试版

一个脱离 LMS 的独立沙盒原型：不做套卷，用「10 道官方母题 + 动态降级变体」把学生的错题拆成可解释的卡点类型，并要求学生自述与教师追问双签后才锁定归因。

---

## 在线访问（GitHub Pages 静态演示版）

- 永久链接：<https://styxferry.github.io/sat-diagnostic/>
- 仓库：<https://github.com/StyxFerry/sat-diagnostic>
- 这一版是**纯浏览器实现**：页面与全部逻辑自包含，数据写在访问者本机的 `localStorage`（键名 `sat_diagnostic_demo_v1`），不依赖任何后端。
- 因此：换设备 / 换浏览器 / 清缓存后数据不共享；题库答案会随页面下发到前端（只适合演示，不适合真实考试场景）。
- 数据后台仍可一键导出 CSV / JSON 备份；导出由浏览器直接生成文件，不发请求。
- 完整服务端版（Node + `node:sqlite`，答案只在服务端、支持多设备共享）在本仓库 `server/`，按下文「本地运行」启动。

> GitHub Pages 只能托管静态文件，无法运行 Node 与 SQLite，所以线上版与本地版的数据层不同，但**页面、视图、诊断逻辑是同一份源码**（仅 `public/js/demo/api.js` 替换了 `public/js/api.js`）。

---

## 一、先看结论：这个原型验证什么

| 要验证的假设 | 原型里的对应机制 |
| --- | --- |
| 分层诊断比整套模考更能定位断点 | 只做 10 道母题，错题立刻进入变体探针，不做整套计时卷 |
| 变体追问能剥离「读不懂」与「不会规则」 | 同考点、同逻辑结构、只降词汇与句法负荷；母题错 + 变体对 → 负荷问题；变体仍错 → 规则问题 |
| 行为数据不能单独定性 | 系统只给「初步证据」，学生自述（4 选 1）+ 教师追问（自由文本）齐备才 `locked=1` |
| 刷题会污染诊断 | 曝光表按 (student_id, item_id) 记录 `is_exposed`，出题、变体、恢复训练全部过滤已做过的原题 |
| 秒选会造假分 | 单题 < 3000ms 判无效：可看解析，但不入档、不触发变体、不进报告 |

---

## 二、数据表设计（SQLite，11 张表，服务端真实落库）

数据库文件：`data/app.db`（WAL 模式）。所有写入都走服务端 API，前端不持有答案。

### 1. 题库与分类法

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `topics` | 诊断派生层的 8 个主题 | `id`(T1–T8)、`name`、`official_domain`、`official_skill`、`sort` |
| `micro_skills` | 32 个微技能（SubTopic） | `id`(1.1–8.2)、`topic_id`、`name`、`active` |
| `items` | 80 道官方真题 | `id`(PT10-M1-Q20…)、`skill_group`(SG1–SG10)、`micro_skill`、`topic_id`、`tier`(mother/easy/parallel)、`passage`、`stem`、`options_json`、`correct_label`（正确选项标签）、`lexical_load`(1–5)、`syntactic_complexity`(1–5)、`rationale`、`distractor_notes_json`、`official_note`、`source_test`、`source_locator`、`source_pdf`、`answer_pdf` |

> 每个题目都携带 `source_test / source_locator / source_pdf / answer_pdf` 四个溯源字段，后台可直接点回 College Board 官方 PDF。

### 2. 作答与轨迹

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `students` | 学生档案 | `id`、`name`、`created_at` |
| `sessions` | 一次测评会话 | `id`、`student_id`、`planned_count`、`started_at`、`submitted_at`、`status`(active/submitted/invalid)、`invalid_reason`、`answered_count` |
| `responses` | 一次作答（母题/变体） | `id`、`session_id`、`item_id`、`phase`(mother/variant)、`seq`、`selected_label`、`correct_label`、`is_correct`、`elapsed_ms`、`first_view_ms`、`review_count`、`answer_changes`、`is_valid`、`invalid_reason` |
| `answer_events` | 选项级轨迹（每次点击/划线一行） | `response_id`、`type`(select/strike/strike_undo)、`payload`、`at_ms` |

`elapsed_ms` = 进入该题到交卷的净时长（切走浏览器标签自动扣掉 `pausedMs`）；`first_view_ms` = 第一次点选项的时间；`review_count` = 从别的题回到本题的次数；`answer_changes` = 改选次数。

### 3. 诊断与曝光

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `exposures` | 题目曝光表（防原题重做） | 主键 `(student_id, item_id)`、`is_exposed`、`times_seen`、`first_seen_at`、`last_seen_at`、`last_session_id` |
| `attributions` | 归因记录（一行一道错题） | `mother_item_id`、`variant_item_id`、`behavior_branch`、`hypothesis`、`variant_is_correct`、`trigger_reason`(wrong_probe/high_accuracy_slip)、`self_check_choice`、`self_check_text`、`reconcile_status`、`reconcile_note`、`teacher_note`、`final_label`、`locked` |
| `recovery_plans` | 阶梯恢复训练方案 | `attribution_id`、`path_type`(core_rule/lexical_syntax)、`steps_json`、`note` |
| `audit_log` | 审计日志 | `actor`、`action`、`target`、`payload`、`created_at` |

**归因锁定的唯一入口**：`self_check_choice` 与 `teacher_note` 两者齐备 → `finalizeIfReady()` 计算一致性 → `locked=1`。任何一边缺失，`locked` 强制为 0。

### 4. 关键约束（写死在代码里的规则）

1. 出题只从 `tier='mother'` 里取；若该生已曝光，用同考点未曝光的平行题替补并在 `notes` 里明示替换了哪道题。
2. 变体只从同 `micro_skill`（没有才放宽到同 `skill_group`）且 `is_exposed=0` 的题里选。
3. `elapsed < 3000ms` → `is_valid=0`，不建归因、不弹变体。
4. `answered_count < planned_count/2` → 会话 `status='invalid'`，报告页显示无效，不生成恢复训练。
5. 正确率 ≥ 90% 时，任何一处失误的 `trigger_reason='high_accuracy_slip'`，仍强制探针。

---

## 三、页面结构（原生 ES Module，一个视图一个文件）

```
public/
├── index.html              构建产物（单文件，公网访问用这个）
├── dev.html                开发入口（直接加载 /js/app.js，改完刷新即可）
├── shell.html              index.html 的模板（含 <!--CSS--> / <!--JS--> 占位）
├── css/app.css             设计系统（颜色、卡片、选项、报告条、表格）
└── js/
    ├── app.js              路由表 + 全局 state + 导航高亮
    ├── api.js              fetch 封装
    ├── ui.js               esc / passageHtml / toast / badge / pathBucket
    └── views/
        ├── home.js         首页：匿名开始 → 10 题诊断（唯一入口）
        ├── exam.js         机考：倒计时、划线排除、逐题计时、第 4 题早期反馈
        ├── result.js       交卷结果：有效/无效、逐题记录、进入复核
        ├── review.js       复核动线：错因 → 自动弹变体 → 归因 → 学生自述
        ├── report.js       报告：人话结论 + 这组题表现 + 卡点线索 + 下一步练法
        ├── teacher.js      教师追问台：写结论 → 双签锁定
        └── admin.js        数据后台：落库计数、表结构、导出
```

路由：`#/` → `#/exam` → `#/result` → `#/review` → `#/report`；`#/teacher`、`#/admin` 仍保留，但不从学生页脚或主导航露出。

**改界面组件的方式**：
- 改单个视图：只动 `public/js/views/xxx.js`，本地用 `/dev.html` 立即生效。
- 改样式：只动 `public/css/app.css`（颜色集中在 `:root`）。
- 改完跑 `python3 scripts/build_single.py` 重新生成单文件 `index.html`（公网隧道带宽小，单文件只需 1 个请求 + gzip）。

---

## 四、诊断引擎规则

### 1. 变体选题（信息增益，非随机）

```
score = 0.45 * 考点一致度 + 0.30 * 负荷降幅 + 0.15 * 题型偏好 + 0.10 * 未曝光加成
```

- 考点一致度：同 `micro_skill` = 1，仅同 `skill_group` = 0.7
- 负荷降幅：`(母题词汇+句法) - (变体词汇+句法)`，归一到 0–1
- 题型偏好：easy=1 / parallel=0.6 / mother=0.2
- 前端会把「为什么推这道题」的分数明细展示出来，避免黑箱

### 2. 归因判定

| 行为证据 | 初步归因 |
| --- | --- |
| 母题错 + 变体对，母题词汇≥4 且句法<4 | 词汇负荷 |
| 母题错 + 变体对，母题句法≥4 且词汇<4 | 句法解析 |
| 母题错 + 变体对，两项都高 | 词汇负荷 / 长难句（未分离） |
| 母题错 + 变体仍错 | 核心语法规则 / 逻辑推理盲区 |

自述选项 A/B/C/D 分别映射词汇/句法/核心规则/逻辑。行为「是否核心」与自述「是否核心」一致 → `consistent` 并按自述细化标签；不一致 → `conflict`，`final_label=null`，必须教师裁定。

### 3. 恢复训练

- 核心规则不会：规则拆解卡片（`data/taxonomy.json` 的 `rule_cards`）+ 3 道同考点未曝光新题
- 词汇/句法卡壳：2 道「负荷低于母题」的未曝光题 → 3 道原难度未曝光题
- 优先在同一 `skill_group` 内取未曝光题；若同族不足 5 道，从同一主题下的其他微技能补位，方案 `note` 会明确标注补位数量，绝不重复原题
- 80 道题库已覆盖 10 道母题的全部恢复训练路径；首次测评时每道母题均可生成完整方案（2+3 或规则卡+3），题库余量不足时如实返回 shortage 文案

---

## 五、题库真实性（重要，请先读这一段）

1. **所有题干、选项、正确答案、官方解析均来自 College Board 官方 SAT Practice Test #5–#10 纸质版 PDF**，未改写、未编造。
   - 题干：`https://satsuite.collegeboard.org/media/pdf/sat-practice-test-{n}-digital.pdf`
   - 答案与解析：`...-{n}-answers-digital.pdf`
2. 抽取链路：`scripts/extract_questions.py`（双栏阅读顺序 + 题号/选项切分）→ `scripts/extract_keys.py`（按 "Choice X is the best answer" 顺序映射 + 干扰项错因）→ `scripts/build_bank.py`（人工标注考点族/难度/中文教学说明，45 题基线）→ `scripts/expand_bank.py`（从同一批 PDF 增补官方题至 80 题）→ `scripts/fill_notes.py`（用官方 `distractors` 补齐逐项中文错因）→ `data/bank.json`（80 题）。
   - 已剔除抽取异常的 PT5-M2-Q24（PDF 文本乱序）与 PT6-M2-Q20（passage 为空），宁可少题也不污染数据。
3. **关于「官方 8 主题 + 32 技能」**：College Board 官方 Reading & Writing 只有 **4 个 domain 与约 11 个 skill**，不存在官方 8×32 分类。本项目的做法是：
   - 静态层保留官方 `official_domain` / `official_skill`（权威、可回溯）
   - 另建 8 主题 × 32 微技能作为**诊断派生层**（用于细分卡点，不冒充官方标签）
4. **母题池覆盖 6/8 主题、10/32 微技能；题库 80 题**。T5（代词与限定词）、T6（修饰语与平行结构）在本批真题中可用样本仅 2–3 道，不足以设母题，未强行凑数；对应微技能 `active=0`。


---

## 六、运行与部署

### 本机运行

```bash
cd sat-diagnostic
node -e "require('./server/index.js')"     # http://127.0.0.1:8787
```

要求 Node ≥ 22.5（使用内置 `node:sqlite`，启动时的 ExperimentalWarning 可忽略）。零第三方依赖。

- 访问 `http://127.0.0.1:8787/`：单文件构建版
- 访问 `http://127.0.0.1:8787/dev.html`：模块化源码版（改组件时用）

### 公网访问

静态版发布在 GitHub Pages；服务端版可用本地 8787 或部署到自己的 Node 环境。反向隧道脚本只用于开发联调：

```bash
./scripts/tunnel.sh
```

### 换成真正的云数据库

`server/db.js` 是唯一的数据访问层，只暴露 `run / get / all / now / uid / seedTaxonomy / seedItems / markExposed / isExposed / audit`。把它替换成 Postgres/Supabase 客户端（同样的函数签名），`server/engine.js` 与 `server/index.js` 不用改。表结构见本文第二节，字段一一对应。

---

## 七、API 一览（20+ 路由）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/session/start` | 建学生 + 会话，返回 10 道未曝光母题（含替补说明） |
| POST | `/api/responses` | 落一次作答（同 session+item+phase 幂等 upsert） |
| GET | `/api/snapshot/:sid` | 第 4 题后的早期反馈（卡点信号、最慢题、无效样本） |
| POST | `/api/sessions/:id/submit` | 交卷判分，返回逐题复核数据与 `probe_required` |
| POST | `/api/probes` | 建归因记录 + 按信息增益选变体（返回打分明细） |
| POST | `/api/probes/:id/answer` | 变体作答 → 初步归因（<3s 直接判无效） |
| POST | `/api/attributions/:id/self-check` | 学生自述 + 一致性判定 |
| POST | `/api/attributions/:id/teacher-note` | 教师追问，双签齐备则锁定 |
| POST | `/api/attributions/:id/recovery` | 生成并持久化恢复训练方案 |
| GET | `/api/reports/:sid` | 双层报告（layer1 属性 / layer2 归因） |
| GET | `/api/teacher/queue` | 教师追问队列 |
| GET | `/api/admin/summary`、`/api/admin/schema` | 落库计数、数据库结构实时读取 |
| GET | `/api/export/csv`、`/api/export/json` | 全量作答 + 轨迹 + 归因导出 |

`/api/bank` 与 `/api/items/:id` 不下发正确答案；答案只在提交后、复核、报告、导出时返回。

---

## 八、本原型明确没做的事

- 没有自适应选题（母题固定 10 道，不是 CAT）
- 恢复训练只出方案，不做训练作答落库（Day 2 范围）
- 报告不做「掌握概率」估计（样本量不足，任何百分比都只描述这批题的表现）
- 积分/连击只用于投入度反馈，不参与能力判断（当前版本未展示积分，避免误读）
