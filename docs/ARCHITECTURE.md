# 系统架构规范（Architecture Specification）

## 1. 核心设计原则

1. **技能习得优先（Motor Skill Acquisition First）**：所有功能、UI、3D 可视化与反馈都必须服务于学习者在**真实雪场中的动作理解与技能迁移**，而不是视觉炫技或视频完播率。
2. **第一阶段聚焦 Goofy 初学者**：坐标系、默认站姿（右脚在前、左脚在后）、左右刃转向方向、错误示范库全部围绕 Goofy 站姿严格校验，后续扩展 Regular 站姿时只需通过镜像适配层处理。
3. **纯函数领域内核与 3D 渲染解耦**：
   - `src/domain/` 严禁依赖 React 或 Three.js，确保生物力学计算、前置依赖解锁、错误诊断规则、雪场掌握度评估全部可由 Vitest 自动化回归验证。
   - `src/scene/` 只消费纯函数计算出的 `RiderPoseState`、`BoardKinematicsState`、`TelemetrySnapshot` 进行程序化渲染。
4. **保真度分阶段演进（Fidelity Roadmap）**：
   - **Phase 1（当前）**：经过 CASI 教学资料核验的**运动示意模型（Pedagogical Kinematic-Dynamic Proxy Model）**，清晰展示姿态 → 重心投影 → 板刃角/拧板 → 压力分布 → 轨迹曲率与抓地/卡刃风险的因果链。
   - **Phase 2（后续）**：引入雪板弹性弯曲（flex/torsion）、雪面摩擦与侧切刻滑物理积分（sidecut carving dynamics）及多雪质参数。

## 2. 五大核心模块边界

| 模块                        | 目录归属                                                         | 核心职责                                                                                                                                                                          | 关键输入 / 输出                                                                           |
| --------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **M1 技能递进课程系统**     | `src/features/curriculum/` + `src/domain/casiGoofyCurriculum.ts` | CASI QuickRide 5 阶段 12 节点前置依赖技能树（DAG），管理前置解锁条件、练习目标与技能节点切换                                                                                      | 输入：学习者 `SkillProgressMap`；输出：可学习/已解锁/已掌握节点与推荐下一步               |
| **M2 3D 动作教学系统**      | `src/features/lesson3d/` + `src/scene/`                          | 多视角相机预设、慢动作（0.25x/0.5x/1x）、逐帧步进、骨骼/关节辅助线显示、正确动作与常见错误动作同屏/叠加对照                                                                       | 输入：`SkillNodeId` + 播放时间 `t` + 对比模式；输出：实时 3D 姿态与教学标注               |
| **M3 交互式生物力学实验室** | `src/features/biomechLab/` + `src/domain/biomechanicsEngine.ts`  | 允许调节重心前后偏移、重心内外倾、膝踝屈曲、上半身反拧（counter-rotation）、拧板扭转（torsional twist）、板刃角与坡度，实时观察压力分布、轨迹曲率与卡刃风险                       | 输入：`BiomechControlParams`；输出：`BiomechSimulationResult` + 3D 实时响应               |
| **M4 动作分析与纠错系统**   | `src/features/diagnostics/` + `src/domain/faultCatalog.ts`       | 区分 **KP（动作表现反馈）** 与 **KR（动作结果反馈）**，基于实时参数或用户自检症状定位根因，推送 CASI 针对性纠正练习（drills）                                                     | 输入：`BiomechControlParams` 或雪场症状标签；输出：触发的 `FaultDiagnosis[]` 与纠错训练卡 |
| **M5 真实雪场技能迁移系统** | `src/features/transfer/` + `src/domain/transferEvaluation.ts`    | 将线上理解转化为雪场实战任务单（On-Snow Drills）、个人技能档案、滑行后结构化复盘、艾宾浩斯/间隔保持评估（Retention & Transfer），数据持久化到 `localStorage`（预留导入导出 JSON） | 输入：雪场训练日志 `OnSnowSessionLog`；输出：技能掌握等级、保持率衰减提示与复训建议       |

## 3. 目录结构约定

```text
src/
├── domain/                    # 纯 TypeScript 领域内核（零 React/Three 依赖，全量可单测）
│   ├── types.ts               # 五大模块统一数据契约
│   ├── casiGoofyCurriculum.ts # CASI QuickRide Goofy 技能树与 DAG 解锁逻辑
│   ├── biomechanicsEngine.ts  # 生物力学计算、压力分布、轨迹曲率、卡刃风险与 FK 关节姿态求解
│   ├── faultCatalog.ts        # 常见初学者错误库、KP/KR 反馈规则与纠正练习
│   ├── transferEvaluation.ts  # 真实雪场掌握度评分、保持率计算与任务推荐
│   └── *.test.ts              # 领域单元测试
├── state/
│   └── useAppStore.ts         # Zustand 全局状态（当前模块、选中技能、实验室参数、本地档案持久化）
├── scene/                     # React Three Fiber 3D 渲染层（纯视图，不写业务规则）
│   ├── SnowboardStage.tsx     # Canvas、光照、坡面、相机控制与视角预设
│   ├── GoofyRiderRig.tsx      # 程序化 Goofy 可动人偶（躯干/骨盆/四肢/关节/重心投影线）
│   └── SnowboardMesh.tsx      # 真实比例雪板、固定器（Goofy 角度）、前/后刃高亮与压力热区
├── features/                  # 五大业务模块 UI（供后续按里程碑逐个深化）
│   ├── curriculum/
│   ├── lesson3d/
│   ├── biomechLab/
│   ├── diagnostics/
│   └── transfer/
├── App.tsx                    # 五模块主导航外壳与布局
└── main.tsx
```

## 4. 状态流与非功能约束

- **单一真相源**：实验室参数、当前选中技能节点、学习者雪场档案统一由 `useAppStore` 管理，任何模块修改状态后 3D 视口与诊断面板即时联动。
- **可测试性**：任何新增生物力学规则、技能解锁条件或纠错阈值，必须在 `src/domain/*.test.ts` 中有对应断言。
- **零外部美术硬依赖**：Phase 1 所有 3D 几何体由 Three.js 原语与参数化曲线生成，确保首屏加载快且离线可用。
