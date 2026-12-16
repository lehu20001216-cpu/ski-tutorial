# CASI QuickRide 3D 单板滑雪教学与训练系统（Phase 1 · Goofy）

一套以**运动技能习得（Motor Skill Acquisition）**与**真实雪场技能迁移**为核心目标的交互式 3D 单板滑雪教学与训练系统，基于 **CASI QuickRide** 教学体系，第一阶段优先支持 **Goofy 站姿（右脚在前）** 初学者。

## 快速启动

环境要求：**Node.js 22+**（见 `.node-version`）与 **pnpm 10+**（见 `package.json` 中的 `packageManager` 与 `engines`）。

```bash
pnpm install
pnpm dev
```

运行代码检查、测试与构建：

```bash
pnpm lint
pnpm format:check
pnpm check:domain
pnpm typecheck
pnpm test
pnpm build
```

## 项目结构

- `docs/`：架构、CASI QuickRide Goofy 课程、生物力学模型与雪场评价体系规范
- `src/domain/`：零 UI 依赖的纯函数领域内核（类型契约、12 节点技能树、生物力学代理引擎、KP/KR 纠错规则、真实雪场保持与迁移评估）
- `src/scene/`：React Three Fiber 程序化 Goofy 可动人偶、雪板板刃高亮、重心投影线与多视角舞台
- `src/state/`：Zustand 全局状态与 `localStorage` 持久化
- `prompts/STITCH_LOOP_PROMPTS.md`：面向 Stitch Loop / dot 的 6 个分阶段实施提示词
