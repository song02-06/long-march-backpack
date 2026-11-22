# 《轻装突围：翻越夹金山》现状说明：玩法与前端设计

> **用途**：作为交给其他 AI 做「分析 / 改进」的输入材料。
> **版本**：2026-11-19，依据 `long-march-backpack/src/` 实际代码整理。
> **重要提示**：工作区根目录的《轻装突围：翻越夹金山》.md 是**初版设计书，已过时**（单关、20 斤固定上限、点击拾取、由 AI 决定数值与评级）。当前实现已迭代为「五关闯关 + 连续远征 + 拖拽交互 + 前端裁定数值」。请以本文件与源码为准。

---

## 0. 怎么把这份材料交给分析用 AI

建议把本文件全文 + `long-march-backpack/src/` 源码一起提供，并在开头加一句任务指令，例如：

> 请基于以下项目现状说明与源码，从「玩法平衡与策略深度 / 交互体验 / 前端工程与可维护性 / 内容合规」四个维度做分析，指出问题、给出改进方案，并标注优先级、影响文件与验证方式。不要重写整个项目，优先给出可落地的最小改动。

建议随附的关键文件：`src/App.tsx`、`src/data/stages.ts`、`src/data/supplies.ts`、`src/utils/gridEngine.ts`、`src/services/aiDirector.ts`、`src/components/*.tsx`、`src/index.css`。

---

## 1. 一句话定位

面向「数字长征 / AI 编程」赛道的**策略背包收纳 + AI 动态叙事**互动网页：玩家在 5×5 背囊里取舍红军物资，AI（或本地规则引擎）据此生成三天雪山行军战报，通过「亲手舍弃物资」体会 1935 年 6 月翻越夹金山的艰难。纯前端、无后端、无外部素材依赖。

---

## 2. 玩法系统（当前实际实现）

### 2.1 核心循环

```
选关 → 整备背包（异形拼装 + 负重取舍）→ [可选] 请教 AI 行军向导（一句预警）
     → 点击「出发」→ 3 天战报演出（逐日打字机 + 数值条 + 评级印章）
     → 关卡目标判定（过关/未通关）→ 解锁下一关，队伍状态继承 → 回到整备
```

### 2.2 背包：空间与负重双约束

- **5×5 = 25 格**帆布网格，物资是 `0/1` 二维形状矩阵，可顺时针 90° 旋转（`rotateShape`）。
- 落位校验 `getPlacementReason`：越界 `bounds` / 重叠 `overlap` / 合法 `ok`；`buildOccupancy` 维护 5×5 占用矩阵。
- **负重上限按关卡动态计算**（见 2.5）；放入前校验 `总数 + 本件重量 > 上限` 则拒绝并弹 toast。
- 每种物资有 `maxCount` 数量上限，带足后货架卡片置灰、标「已带足」、禁止拖拽。
- `buildBackpackPayload` 做前置确定性预处理：物品清单、占用格数 `grid_used`、占用率、总重、是否超重、缺失关键类别，一并作为 JSON 载荷提交给 AI（避免模型算错数）。

### 2.3 物资表（`src/data/supplies.ts`）

| 物资 | 形状 | 格数 | 重量 | 上限 | 类别 |
|---|---|---|---|---|---|
| 炒面 / 青稞干粮 | `1×2` | 2 | 3 斤 | 3 | food |
| 棉大衣 / 破棉被 | `2×2` | 4 | 5 斤 | 2 | warmth |
| 干辣椒 / 生姜 | `1×1` | 1 | 0.5 斤 | 3 | warmth |
| 汉阳造步枪 | `1×3` | 3 | 4 斤 | 1 | weapon |
| 草鞋（两双） | `1×2` | 2 | 1 斤 | 2 | gear |
| 急救绷带 / 草药 | `1×1` | 1 | 1 斤 | 2 | medical |
| 半部电台 | L 型 `[[1,0],[1,0],[1,1]]` | 3 | 7 斤 | 1 | mission |
| 宣传快板 / 标语 | `1×1` | 1 | 0.5 斤 | 2 | morale |

每件带 `historicalNote` 真实史料（姜汤辣椒御寒、拼死护送电台、草鞋冻裂减员等），货架卡片 hover 展示。电台无生存增益、极重且异形，是 S 级评级的唯一钥匙，也是第 4/5 关硬性要求。

### 2.4 五关闯关（`src/data/stages.ts`）

| 关 | 名称 | 基础上限 | 目标 |
|---|---|---|---|
| 1 | 硗碛试装 | 21 斤 | 全员存活，三项数值均不为零 |
| 2 | 雪线夜营 | 20 斤 | 最终体温 ≥ 40 |
| 3 | 垭口风暴 | 19 斤 | 体力、士气均 ≥ 40 |
| 4 | 电台护送 | 18 斤 | 必须携带半部电台且全员存活 |
| 5 | 会师突围 | 18 斤 | 同时携带电台 + 步枪，三项数值均 ≥ 30 |

关卡目标由 `evaluateStage` **纯代码判定**（先判存活 → 再判必带物品 → 再判数值门槛），与 AI 给的评级相互独立。通关解锁下一关；可重玩任意已解锁关卡；有一键「重置远征」。

### 2.5 连续远征：状态继承与动态负重

- 三项数值：`体力 stamina / 体温 warmth / 士气 morale`，初始均为 100。
- 通关后把 `final_stats` 写入 `localStorage['longmarch-stage-stats'][下一关 id]`，下一关以该快照出发；因此**难度主要来自累积消耗**，代码刻意没有按关卡额外叠加惩罚，保证每关都有可行解。
- 实际负重上限 = `max(4, round(基础上限 × (0.75 + 0.25 × 当前体力/100) × 10) / 10)`。体力越低背得越少，形成负反馈。
- 持久化键：`longmarch-unlocked`（已解锁关数）、`longmarch-stage`（当前关）、`longmarch-stage-stats`（各关起始状态）；全部带 try/catch 兜底隐私模式。

### 2.6 数值结算（`src/services/aiDirector.ts` 的 `buildLocalReport`）

**本地确定性引擎，是唯一的数值权威**。基础三日消耗（体力 15 / 体温 17 / 士气 11），按携带物资线性减免：干粮、草鞋、绷带降体力消耗；棉衣、辣椒降体温消耗；快板、步枪、电台降士气消耗；电台额外 +2 体力消耗。缺失干粮/御寒/草鞋/医疗/电台分别追加惩罚，超重 +8 体力消耗。第 2 天消耗加重（体温 +8），第 3 天略缓。数值逐日累加并 clamp 到 `[0,100]`。

同时拼装三天叙事文本：固定地点骨架（硗碛进山 → 海拔 4100 米垭口 → 下山会师）+ 按携带物品选取的 `CARRIED_HOOKS` + 按缺失类别选取的 `MISSING_HOOKS`。

评级（代码强制，不采信模型）：任一最终数值为 0 → `C`；存活且携带电台 → `S`；存活且均值 ≥ 65 → `A`；其余 `B`。

### 2.7 AI 在玩法中的真实角色

`normalizeReport` 会**用本地引擎覆盖**模型返回的 `stat_changes / final_stats / survived / rank`；AI 只保留 `summary_title`、三天 `event_text`、`triggered_items / missing_penalty_items`、`historical_fact`，以及评级一致时的 `rank_reason`。即：**AI 负责叙事，前端负责规则**。这是为杜绝模型算术与评级幻觉而做的关键收权。

System Prompt 的硬约束：扮演 1935 年战地记录员、禁止网络用语、强制合法 JSON、三天地点顺序固定、每天必须点名至少一件携带物品或写出缺失代价、不得出现玩家没带的物品、第 1 关严禁提及「上一关」、第 2 关起必须体现累积疲惫。另有一条低延迟短 Prompt 生成「藏族老向导」30 字内参谋预警。

---

## 3. 交互设计与状态机

两套并存的拾取方式：

- **拖拽**（HTML5 Drag & Drop）：货架卡片 `draggable`，`onDragStart` 时把物品置为 `held`；网格格子 `onDragOver/onDragEnter` 实时更新悬停位置，`onDrop` 调用落位逻辑，`onDragEnd` 清空 `held`。
- **点击拾取**：点击货架卡片进入 `HOLDING`；点击网格空白处落位；点击背包内已有物品则原位拆下并重新进入 `HOLDING` 以便重排。

`HOLDING` 态下：鼠标划过网格实时计算 `getPlacementReason`，渲染**军绿（可放）/ 朱红（冲突）幽灵预览块**；`R` 键或鼠标右键旋转手持物；`Esc` 放回物资库。所有失败操作（越界 / 重叠 / 超重 / 超数量）都有 toast 提示 + 冲突音效。战报弹窗打开时全局锁定交互。

---

## 4. 前端设计

### 4.1 技术栈与工程结构

`Vite 6 + React 18 + TypeScript + Tailwind CSS v4（@tailwindcss/vite 插件）+ Framer Motion 11`；`tsc --noEmit && vite build` 构建。无路由、无状态管理库、无组件库、无图片/音频/字体文件。

```
src/
├── App.tsx                  全局状态、关卡编排、双栏布局（约 660 行，最核心）
├── index.css                复古配色变量、纸张/帆布纹理、印章字体、打字机光标、进度条过渡
├── types/game.ts            物资/网格/载荷/战报 TypeScript 协议
├── data/supplies.ts         8 种物资配置 + WEIGHT_LIMIT(20 默认) + GRID_SIZE(5)
├── data/stages.ts           5 关配置 + evaluateStage 判定
├── utils/gridEngine.ts      旋转、占用矩阵、碰撞、负重、payload 预处理
├── utils/soundEngine.ts     Web Audio 合成音效 + 风雪环境声
├── services/aiDirector.ts  参谋预警、Prompt 组装、JSON 清洗、本地兜底引擎、评级
└── components/
    ├── BackpackGrid.tsx     5×5 网格、幽灵预览、拖拽/点击/右键事件
    ├── SupplyShelf.tsx      物资货架、形状微缩预览、剩余数量、史料 hover 卡
    ├── SupplyIcon.tsx       8 个纯内联 SVG 图标
    ├── SnowCanvas.tsx       Canvas 雪花粒子背景（DPR 适配、resize 重建）
    └── ReportModal.tsx      三天战报演出、数值条、评级印章、过关横幅、史料栏
```

### 4.2 页面布局（`App.tsx`）

1. **雪山标题带**：深墨绿底 + 内联 SVG 层叠山脊与雪顶，标题「轻装突围：翻越夹金山」、副标「1935.6 · 硗碛 → 夹金山垭口 → 懋功」、旋转的「轻装突围」印章，右上角音效 / 风雪声开关。
2. **闯关进度面板**：当前关名与目标、基础上限与实际上限、进入本关时的三项数值、动态负重公式说明、已解锁关卡按钮序列（未解锁显示 × 且禁用）、「重置远征」。
3. **主区双栏**（`lg:grid-cols-[1.05fr_0.95fr]`）：
   - 左：5×5 背包网格 + 手持提示 + 负重/占用/最高任务三条进度条 + 朱红「出发 · 翻越夹金山」按钮。
   - 右：参谋预警卡（AI 在线 / 本地规则备用状态灯 + 一句话提醒 + 「请教 AI 行军向导」按钮）+ 物资货架。
4. **页脚**：史实依据、进度保存说明、AI 模式启用方式。
5. **战报弹窗**（覆盖层）：抬头标题与继承状态、三项数值条、逐日时间线、评级印章、过关/失败横幅与「进入下一关」、底部固定史料栏与推演来源。
6. **全局 Toast**：底部居中，2.6 秒自动消失。

### 4.3 视觉体系

复古牛皮纸军事风，全部 CSS 变量集中在 `:root`：

| 用途 | 色值 |
|---|---|
| 纸张底 / 深纸 | `#F4EFE6` / `#E8DFCD` |
| 帆布背包 / 深墨 | `#3E352F` / `#2F3A3C` |
| 朱砂红（主按钮、印章、警告） | `#B83B2A` |
| 军绿（合规、可放预览） | `#4A5D4E` |
| 墨色 / 弱化文字 | `#2F2A24` / `#7B7063` |

字体 `Noto Serif SC / 宋体` 系，印章用 `STKaiti/楷体`。`body` 用多层 radial-gradient + repeating-linear-gradient 做纸张噪点；`.paper-panel` 双层描边 + 内阴影；`.canvas-texture` 斜纹帆布 + 外圈木质边框；主按钮用 `clip-path` 锯齿撕布边。物资块用 `linear-gradient(145deg, color, accent)` + 内联 SVG 图标。

### 4.4 动效与音效

- Framer Motion：面板/弹窗弹性入场、toast、手持提示、印章「旋转缩放砸落」弹簧动效、过关横幅渐入。
- 战报演出：每 24ms 打 2 个字，一天打完停顿 1.2s，数值条 900ms 缓动过渡，支持「跳过演出」。`prefers-reduced-motion` 下全局关闭动画。
- Web Audio 纯合成 5 种音效（拾取 / 旋转 / 放置 / 冲突 / 盖章）+ 风雪环境声（低通噪声 + 0.08Hz LFO 起伏 + D3/A3 低音铺底），各带独立开关，首次交互时懒初始化 AudioContext。
- Canvas 雪花：粒子数按视口面积计算（上限 150），正弦漂移，DPR 上限 2。

### 4.5 响应式与无障碍

`max-w-[1280px]` 居中，`lg` 断点切双栏，货架 `sm` 切两列，网格 `aspect-square` 自适应。格子是 25 个带 `aria-label` 的 button，支持 `focus-visible` ring。键盘目前只覆盖 `R`（旋转）与 `Esc`（放回）。

---

## 5. AI / 服务架构与部署

- **开发环境**：`vite.config.ts` 用 `loadEnv` 读取 `.env.local` 的 `LLM_API_KEY`（无 `VITE_` 前缀，不进前端产物），自定义中间件提供 `/api/llm/status`，`server.proxy` 把 `/api/llm/chat/completions` 重写转发到 `LLM_BASE_URL`（默认 `https://api.deepseek.com`），并在 `proxyReq` 注入 `Authorization`。未配置密钥时该路径直接返回 503。
- **前端调用**：`getLlmStatus`（2.5s 超时探测，结果缓存）→ 未配置直接用本地引擎；`callLlm` 用 `AbortController` 12 秒超时、`temperature: 0.82`、战报请求启用 `response_format: json_object`；`cleanJson` 剥离 ```json 围栏并截取首尾花括号；`normalizeReport` 校验字段、clamp 数值、以本地引擎覆盖规则字段。任何异常一律静默降级本地引擎，功能闭环。
- **生产环境**：纯静态 `dist` 由 nginx 独立站点托管（8080 端口，与服务器既有 80 端口站点隔离）。`/api/llm/status` 由 nginx 直接返回 JSON，`/api/llm/chat/completions` 由 nginx 反代 DeepSeek 并 `proxy_set_header Authorization` 注入密钥（`limit_except POST` 拒绝 GET）。`deploy/deploy.py`（paramiko）负责上传 dist、替换配置占位符、`nginx -t` 校验、失败回滚软链、成功后 reload。
- 线上地址：`http://47.100.213.253:8080/`。

---

## 6. 关键数据流

```
placed[] (网格实例)
  ├→ buildOccupancy / placedWeight / countByItem → UI 进度条、货架余量、幽灵预览
  ├→ buildBackpackPayload(placed, effectiveWeightLimit) → 确定性 JSON 载荷
  │     ├→ getAdvisorAdvice  → 一句参谋预警（失败用 buildLocalAdvice）
  │     └→ generateReport    → buildLocalReport(payload, runStats) = 数值权威
  │                            └→ AI 叙事经 normalizeReport 覆盖规则字段 → SimulationReport
  └→ evaluateStage(stage, report, carriedIds) → StageResult（过关与否）
        └→ 过关：maxUnlocked++、stageStats[下一关] = final_stats（localStorage）
```

---

## 7. 已知限制与改进分析抓手

以下均为代码事实，建议作为交给分析 AI 的重点提问清单（不作结论）：

**玩法 / 平衡**
1. **评级与关卡目标脱钩**：`buildLocalReport` 中「存活 + 带电台」恒为 S，与当前关卡目标无关；第 1 关带电台即可拿 S，而第 5 关即使达成全部目标，只要没电台（本关必带，故实际会带）也是 S —— 评级几乎不区分关卡表现。
2. **空间约束被弱化**：8 种物资全部带满理论占 31 格 > 25 格，但总重 36.5 斤远超 18~21 斤上限，重量总是先于格子触顶；已验证第 5 关可行解仅用约 12/25 格。「异形拼装」这一核心卖点在多数局面下不构成真实压力。
3. **数值模型是线性加减**：所有物资效果为固定减免值，缺少边际递减、组合协同、随机事件；策略空间接近"按性价比排序填装"，可能存在唯一最优解。
4. **失败无成本**：关卡失败可无限重试，且重试使用同一关起始快照，不消耗次数也不回退远征状态；连续远征的紧张感有限。
5. **状态继承的覆盖风险**：`stageStats[stage.id + 1]` 在每次通关时覆写；重玩已解锁的中间关卡会改写后续关卡的起始状态快照，可能出现跳关后状态与预期不一致。
6. **常量与注释不一致**：`supplies.ts` 的 `WEIGHT_LIMIT = 20` 仅作默认兜底，实际按关 21→18；`stages.ts` 注释写「收紧到 16 斤」但代码第 5 关是 18 斤（实际因动态公式可降到约 15.8 斤）。

**交互 / 一致性**
7. **AI 叙事与数值可能矛盾**：`event_text` 由模型自由生成，但 `stat_changes` 被本地引擎覆盖，模型可能写出「体力几近耗尽」而数值几乎未动。
8. **已放置物品不能原位旋转**：必须拆下重放；键盘操作仅 `R` / `Esc`，无完整键盘放置路径。
9. **触屏不支持 HTML5 拖拽**：移动端只能依赖点击拾取 + 点击落位；史料卡仅 `group-hover` 显示，触屏无法查看。
10. **等待反馈偏弱**：AI 推演最长 12 秒，按钮只显示「战地导演推演中…」，无进度、无流式输出、无取消。

**工程 / 合规**
11. **内容合规无校验**：`historical_fact` 由模型生成，仅靠 Prompt 约束「真实、不虚构」，无事实核查或白名单兜底；红色历史题材下这是需要评估的风险点。
12. **密钥与进度**：生产环境密钥以明文写在 nginx 配置中（文件权限 600），比前端隔离更安全但仍有改进空间；进度仅存 localStorage，无账号、无跨设备同步、无后端。
13. **可维护性**：`App.tsx` 约 660 行集中了状态、持久化、布局与业务判定；无单元测试（此前仅手工/脚本冒烟验证），`aiDirector.ts` 同时承担 Prompt、协议清洗、规则引擎与叙事模板。
14. **旧文档误导**：根目录设计书与实现差异较大（单关 vs 五关、AI 定数值 vs 前端裁定），若分析 AI 只读那份文档会得出错误结论。

---

## 8. 本地运行

```bash
cd long-march-backpack
npm install
npm run dev          # http://127.0.0.1:5173/
# 可选：cp .env.local.example .env.local 并填入 LLM_API_KEY 后重启，启用 AI 模式
npm run build        # tsc --noEmit && vite build
```

未配置密钥或网络异常时自动使用本地确定性推演，功能完整可用。
