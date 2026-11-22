# 《轻装突围：翻越夹金山》项目现状总结（供 AI 分析）

> **用途**：作为交给其他 AI 做「分析 / 改进 / 续开发」的输入材料。本文依据 `long-march-backpack/src/` **实际源码**整理，反映截至 2026-11-20 的最新状态（含暗黑战术风前端改造与会师终章页）。
> **重要提示**：工作区根目录的《轻装突围：翻越夹金山》.md 是**初版设计书，已过时**（单关、20 斤固定上限、点击拾取、AI 决定数值）。《玩法与前端设计_现状说明_供AI分析.md》部分数据也已过时（写成 5×5 背囊，实际为三区 21 格）。**请以本文与源码为准。**

---

## 0. 交给分析用 AI 的建议

把本文全文 + `long-march-backpack/src/` 源码一起提供，并在开头加任务指令，例如：

> 请基于以下项目现状与源码，从「玩法平衡与策略深度 / 交互体验 / 前端工程与可维护性 / 视觉设计 / 内容合规」五个维度分析，指出问题、给出改进方案，并标注优先级、影响文件与验证方式。不要重写整个项目，优先给出可落地的最小改动。

建议随附关键文件：`src/App.tsx`、`src/services/aiDirector.ts`、`src/utils/gridEngine.ts`、`src/data/{stages,supplies,synergies,events}.ts`、`src/components/*.tsx`、`src/index.css`。

---

## 1. 一句话定位

面向「数字长征 / AI 编程」赛道的**策略背包收纳 + AI 动态叙事**互动网页：玩家在三区战术背囊里取舍 1935 年红军物资（异形拼装 + 负重 + 邻接协同），点击出发后由**本地确定性数值引擎**推演三天翻雪山行军，AI（可选）只负责把真实战况润色成战报。通过「亲手舍弃物资」体会翻越夹金山的艰难。纯前端、无后端、无运行时外部素材依赖。视觉为暗黑战术 HUD 风（三角洲行动风格），已配 16 件 AI 生成的写实道具图。

---

## 2. 技术栈与运行

| 项 | 内容 |
|---|---|
| 框架 | React 18.3 + TypeScript 5.7 + Vite 6 |
| 样式 | Tailwind CSS 4（`@tailwindcss/vite`）+ 自定义 CSS 设计系统 |
| 动画 | framer-motion 11（战报打字机/数值条、终章入场、雪景粒子） |
| 后端 | 无。LLM 走可选的同源代理 `/api/llm/*`；未配置时全量降级本地规则 |
| 脚本 | `npm run dev`（Vite 开发）/ `npm run build`（`tsc --noEmit && vite build`）/ `npm run preview` |
| 状态持久化 | localStorage（难度、关卡、解锁进度、物资库存、各关数值/评级、文物收藏） |

---

## 3. 玩法系统（当前实际实现）

### 3.1 核心循环

```
选关 → 整备背包（异形拼装 + 负重取舍 + 邻接协同）→ [可选] AI 行军向导一句预警
     → 出发 → Day1 突发抉择 → Day2 战地检索箱（暗语系统）→ 数值引擎确定性推演 3 天
     → AI 润色战报（打字机演出 + 数值条 + 评级印章）→ 关卡目标判定
     → 解锁下一关、队伍状态与库存继承 → …… → 第 5 关通关 → 会师终章页
```

阶段状态机 `Phase = 'prep' | 'day1' | 'day2' | 'generating' | 'report' | 'ending'`。

### 3.2 五关递进（`src/data/stages.ts`）

| 关 | 名称 | 负重上限 | 通关硬性目标 |
|---|---|---|---|
| 1 | 硗碛试装 | 20 斤 | 全员翻越，三项数值均不为零 |
| 2 | 雪线夜营 | 19 斤 | 最终体温 ≥ 40 |
| 3 | 垭口风暴 | 18.5 斤 | 体力、士气均 ≥ 40 |
| 4 | 电台护送 | 18 斤 | 必须携带半部电台且全员存活 |
| 5 | 会师突围 | 17.5 斤 | 携带电台 + 步枪，三项均 ≥ 30 |

- 动态负重系数 `dynamicWeightLimit = base × (0.8 + 0.2 × 体力/100)`（体力越低能扛的重量越少）。
- 关卡目标由 `evaluateStage` **代码判定**，与评级相互独立。

### 3.3 背包：三区 21 格（`src/data/supplies.ts` + `src/utils/gridEngine.ts`）

- **主帆布背囊** 4×4 = 16 格：邻接协同主战场，暴露风雪。
- **贴身防潮内兜** 1×2 = 2 格：仅容 1×1/1×2，免疫受潮；放文物可保底撤离。
- **外挂斜挎槽** 1×3 = 3 格：仅挂武器/装备（weapon/gear），不占主包但计入负重、不参与协同。
- 物资为 `0/1` 二维形状矩阵，可顺时针 90° 旋转（`rotateShape`），拖拽摆放；落位校验 `getPlacementReason`（越界/重叠/合法）。
- 每件物资有 `maxCount` 上限；同款多件减耗按边际递减（`diminishingRelief`）。

### 3.4 物资目录（`src/data/supplies.ts`）

- **战前货架 8 种**（SUPPLIES）：干粮、棉大衣、干辣椒、汉阳造步枪、草鞋、急救绷带、半部电台（大红、5.5 斤异形、有体力拖累）、宣传快板。
- **战地搜刮池 12 种**（LOOT_POOL，仅 Day2 出货）：缴获版常见物资 + 酥油茶壶、羊毛毡、风干牛肉、捷径图，以及 **4 件大红文物**——金色鱼钩 / 遵义会议油印残页 / 红军密电密码本 / 磨损的红军指南针。
- 品质分 gray/blue/gold/red；`LOOT_ALIAS` 把缴获版归一到基础物资用于惩罚/史料判定。
- 每件物资带 `historicalNote` 史实说明，可在背包格点击 ⓘ 检视。

### 3.5 邻接协同（`src/data/synergies.ts` + `gridEngine.detectSynergies`）

六组配方，靠物资在主包内 **上下左右相邻** 触发：`防潮保温`（棉衣+电台，抵消电台体力拖累）、`热辣行军餐`（干粮/牛肉+辣椒）、`战地护足`（草鞋+绷带）、`战地鼓动`（步枪+快板）、`火线急救组`（绷带+辣椒，Day1 免消耗）、`绝密护航`（电台+任意大红文物，S 级加权）。带 `tags` 驱动特殊机制（cancelRadioStamina / day1Save / sBonus / immuneSlope）。

### 3.6 局内事件（`/src/data/events.ts`）

- **Day1 突发抉择**：6 个事件池随机取一，每个提供 A 消耗物资施救（+暗语条）/ B 校验步枪 / C 绕行受损 三选项。
- **Day2 战地检索箱**：凭暗语抽取 3~5 件搜刮物资，保证出金/大红；玩家可取舍丢弃，旧物资跨关磨损结算。

### 3.7 确定性数值引擎（`src/services/aiDirector.ts`，核心 `simulateRun`）

> **关键架构原则：数值权威在本地，AI 只润色叙事。**

- 三项状态 `SimStats = { stamina, warmth, morale }`，初始各 100，钳制 [0,100]。
- 三日裸装基础消耗（标准档）随难度系数缩放：Day2 垭口最难。
- 每日净变化 = `-(基础消耗 + 缺失惩罚 - 物资减耗 - 协同减耗)`，叠加 Day1 事件效果与 Day3 酥油茶壶/捷径图一次性效果。
- 任一数值归零 = 未生还；评级 S/A/B/C 由 `computeRank` 依据均值、协同、文物、护送任务综合判定（S 需高均值 + 核心藏品/绝密护航）。
- 输出 `RunTrace`（完整执行轨迹）作为唯一数值事实来源。

### 3.8 AI 边界与降级

- `getLlmStatus` 探测 `/api/llm/status`；未配置密钥 → `configured:false`。
- `generateReport(trace)`：把 RunTrace 交给 AI 润色成战报 JSON；`normalizeReport` **强制回填**本地数值/评级/史料，AI 擅自改写的字段一律丢弃；超时/异常/未配置 → `buildLocalReport` 本地叙事兜底。
- `getAdvisorAdvice` 出发前一句向导预警，同样 AI/本地双路。
- 史料 `matchHistoricalFact` 只从本地白名单 `HISTORICAL_FACTS` 匹配，杜绝 AI 编造。

### 3.9 难度与终章

- 三档难度：新兵 ×0.75 / 标准 ×1 / 老兵 ×1.6，仅影响每日消耗。
- **会师终章页**（本次新增）：第 5 关通关自动进入，展示会师横幅 + 远征总评 + 五关战绩 + 带出文物陈列 + 结语。三处入口：通关自动进入、战报「见证会师终章」按钮、header「终章」回看按钮。`?ending=1` 可用演示数据直接预览。

---

## 4. 前端视觉与素材（2026-11-20 改造）

- **暗黑战术 HUD 设计系统**：`src/index.css` 重写，保留旧类名作兼容层；新增四角准星 HUD 面板、品质容器光效、战术按钮等；批量替换 323 处硬编码浅色为暗色战术配色（`_recolor.py` 为一次性脚本）。
- **写实道具图**：16 件道具 + 1 张会师横幅由生图工具生成，纯 Pillow flood-fill 去背后压缩为 WebP，存于 `public/assets/items/*.webp` 与 `public/assets/ending.webp`。
- **开场与终章 AI 素材**（混合方案）：`public/assets/opening.webp`（AI 生成的史诗雪山横幅，开场背景 + 22s Ken Burns 缓慢推近）；`public/assets/ending.mp4`（以会师横幅为首帧生成的 5s 会师视频，终章 hero 播放，静态图兜底）。视频无音轨、已压缩至约 570KB。
- **解耦渲染**：`src/data/itemImages.ts`（物资 id → 图片映射）+ `src/components/ItemVisual.tsx`（图片优先、`onError` 回退内联 SVG、品质底/重量角标/协同角标/检视按钮）。图片未就绪也不卡开发。
- 已接入写实图：BackpackGrid（背包格）、SupplyShelf（货架）、ScavengeModal（检索箱）。

---

## 5. 文件结构地图

```
long-march-backpack/
├── public/assets/
│   ├── ending.webp                 # 会师横幅
│   └── items/*.webp                # 16 件写实道具图
├── raw_items/                      # 生图原图（素材备份，非运行时依赖）
├── _process_images.py / _recolor.py# 一次性处理脚本
└── src/
    ├── main.tsx / App.tsx          # 入口 / 主流程与全局状态（~1120 行）
    ├── index.css                   # 暗黑战术设计系统 + Tailwind
    ├── types/game.ts               # 全部类型定义（含 RunTrace/SimulationReport）
    ├── data/
    │   ├── stages.ts               # 五关配置、动态负重、目标判定
    │   ├── supplies.ts             # 三区、8 货架物资 + 12 搜刮物资
    │   ├── synergies.ts            # 六组邻接协同
    │   ├── events.ts               # 6 个 Day1 抉择事件
    │   ├── historicalFacts.ts      # 史料白名单 + 匹配
    │   └── itemImages.ts           # 物资→写实图映射
    ├── services/aiDirector.ts      # 数值引擎 + AI 叙事 + 本地兜底（~585 行）
    ├── utils/
    │   ├── gridEngine.ts           # 旋转/放置校验/占用/协同检测/负重
    │   └── soundEngine.ts          # Web Audio 音效
    └── components/
        ├── BackpackGrid.tsx        # 三区背包拖拽网格
        ├── SupplyShelf.tsx         # 战前物资货架
        ├── ScavengeModal.tsx       # Day2 检索箱
        ├── ReportModal.tsx         # 三日战报演出（打字机/数值条/评级）
        ├── EndingPage.tsx          # 会师终章页（新增）
        ├── ItemVisual.tsx          # 通用写实道具渲染（新增）
        ├── SupplyIcon.tsx          # 内联 SVG 兜底图标
        └── SnowCanvas.tsx          # 风雪粒子背景
```

---

## 6. 验证状态与注意事项

- `npm run build`（tsc + vite）通过，约 400 modules；dev server 截图核对主界面与终章页均正常。
- 修复记录：终章长 delay 动画在 headless 下停在透明 → 改统一 0.45s 淡入；评级字母因 `background-clip:text` 失效而不可见 → 改实色金色 + text-shadow。
- 已知注意事项：
  - LLM 能力是**可选增强**，默认本地规则即可完整通关，分析时不要把"无 AI 密钥"当作缺陷。
  - 数值/评级/史料绝不可交给 AI 决定，这是刻意的安全边界。
  - 根目录两份旧 md 资料数据过时，勿以其为准。
  - 原图与处理脚本保留在工作区，非运行时依赖，可按需清理。
