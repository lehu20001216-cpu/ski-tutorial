# AGENTS.md — ski-tutorial 协作与开发约定

本仓库是一个以 **运动技能习得（Motor Skill Acquisition）** 为核心目标的交互式 3D 单板滑雪教学与训练系统（基于 **CASI QuickRide**，第一阶段聚焦 **Goofy 站姿初学者**）。

## 1. 先读文档再写代码

在改动任何模块前，先阅读以下四份规范文档：

- `docs/ARCHITECTURE.md`：五大模块边界与分层约定
- `docs/CASI_QUICKRIDE_GOOFY.md`：Goofy 站姿约定与 5 阶段 12 节点前置依赖课程树
- `docs/BIOMECHANICS_MODEL.md`：Board-Local 坐标系、旋转符号、压力分布与卡刃风险模型
- `docs/MOTOR_LEARNING_EVAL.md`：KP/KR 反馈原则、真实雪场掌握度（Retention + Transfer）评价规范

## 2. 硬性工程约束（不可违背）

1. **Goofy 坐标系绝不可搞反**：
   - `+X` = 板头（Nose / 右脚 / 前脚）
   - `-X` = 板尾（Tail / 左脚 / 后脚）
   - `+Y` = 垂直雪面向上
   - `+Z` = 后刃侧（Heel Edge），`edgeAngleDeg > 0` = 立后刃（向右转）
   - `-Z` = 前刃侧（Toe Edge），`edgeAngleDeg < 0` = 立前刃（向左转）
2. **领域纯函数与 3D 渲染严格分离**：
   - `src/domain/` 严禁引入 `react`、`three`、`@react-three/fiber` 或 DOM API。
   - 所有生物力学计算、DAG 解锁、错误诊断、雪场迁移评分必须可在 Node 环境由 `pnpm test` 独立验证。
3. **评价标准底线**：
   - 任何时候不得把“看完动画/拖完滑块”当成 `proficient` 或 `mastered`；掌握度升级必须由真实雪场复盘日志驱动。
4. **工具链版本与每次改动后的必跑验证**：
   - 环境要求：**Node.js 22+**（`.node-version`）与 **pnpm 10+**（`package.json` `packageManager` / `engines`）。
   - 每次改动后必须依次通过以下验证命令：
   ```bash
   pnpm lint
   pnpm format:check
   pnpm check:domain
   pnpm typecheck
   pnpm test
   pnpm build
   ```
   - 验证子路径部署构建（GitHub Pages）与发布包校验和：
   ```bash
   VITE_BASE_PATH=/ski-tutorial/ pnpm build
   tar -czf ski-tutorial-dist.tar.gz -C dist . && sha256sum ski-tutorial-dist.tar.gz
   ```

## 3. 分阶段实施路线

请按 `prompts/STITCH_LOOP_PROMPTS.md` 中的 M1–M6 里程碑顺序推进，每次只完成一个里程碑并保证单测与构建全绿。
