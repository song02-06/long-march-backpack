# 《轻装突围：翻越夹金山》

> 策略背包收纳 × AI 动态叙事互动作品。1935 年 6 月，红军翻越第一座大雪山。

一款将「背包负重管理」与「历史叙事」相结合的网页互动作品：玩家在长征翻越夹金山的路途中，需要反复取舍随身物资——在有限的负重与背包空间之间做出艰难抉择，同时由 AI 动态生成沿途的叙事文本，体验那段「轻装突围」的历史抉择。

## ✨ 特性

- **负重 × 空间双维度策略**：每件物资都有「重量」与「占格」，在总负重上限与背包网格空间之间权衡取舍
- **AI 动态叙事**：接入大模型接口实时生成沿途事件与结局文本；未配置密钥时自动降级为本地确定性推演引擎，功能完整可用
- **暗黑写实战术风 UI**：基于 Tailwind CSS v4 设计系统，含开场电影、行军过程与多结局终章页
- **真实历史素材**：内置长征史实、红军随身物资与协同效应等资料

## 🛠 技术栈

- **Vite 6** + **React 18** + **TypeScript 5.7**
- **Tailwind CSS v4**
- **Framer Motion**（动效）

## 🚀 快速开始

```bash
# 进入项目目录
cd long-march-backpack

# 安装依赖
npm install

# 启动开发服务器
npm run dev
```

默认在 `http://127.0.0.1:5173` 运行。

## 🔑 配置 AI 叙事（可选）

复制环境变量示例并填入密钥：

```bash
cp .env.local.example .env.local
```

```ini
LLM_API_KEY=sk-你的密钥
LLM_BASE_URL=https://api.deepseek.com
LLM_MODEL=deepseek-chat
```

> **注意**：`.env.local` 含真实密钥，已被 `.gitignore` 排除，切勿提交。未配置密钥时，程序自动使用本地确定性推演引擎，功能完整可用。

## 📦 构建

```bash
npm run build   # 产出到 dist/
npm run preview # 本地预览构建结果
```

## 📁 目录结构

```
long-march-backpack/
├── src/
│   ├── components/   # React 组件（背包网格、开场、终章等）
│   ├── data/         # 物资、事件、史实、协同效应等静态数据
│   ├── services/     # AI 叙事导演
│   ├── types/        # TypeScript 类型定义
│   └── utils/        # 网格引擎、音效引擎
├── public/assets/    # 音频、视频与道具图片素材
└── index.html
```

## 📄 相关文档

项目根目录下另有若干设计与改进文档（如 `玩法与前端设计_现状说明_供AI分析.md`、`改进.md`、`前端改进.md` 等），记录了项目玩法设计与前端改造的完整脉络。
