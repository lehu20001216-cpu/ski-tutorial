# 面向 Stitch Loop / dot 的分阶段实施提示词包

> 使用方式：按顺序（M1 → M6）每次复制一个提示词给 Stitch Loop（或 dot）执行。每个提示词都自包含目标、允许改动范围、必读文档与可验证验收标准。

---

## Prompt M1：升级 M1 技能递进课程系统（可视化技能树 DAG + 详情抽屉）

```text
请先阅读 AGENTS.md、docs/ARCHITECTURE.md 与 docs/CASI_QUICKRIDE_GOOFY.md。

目标：将「1. CASI 技能树」模块从当前简单列表升级为交互式前置依赖技能树（DAG），拆分到 src/features/curriculum/ 下。

具体要求：
1. 按 CASI QuickRide 5 个阶段（Basics → Sliding → Control → Turning → Flow）分层展示全部 12 个 Goofy 技能节点，并用连线/状态标识清晰体现前置依赖关系（prerequisites）。
2. 每个节点卡片显示：中文/英文名、当前真实雪场掌握等级（locked / cognitive / practicing / proficient / mastered）、保持率状态徽章（fresh / fading / needs-refresh）。
3. 锁定节点允许点击“预览动作要领”，但明确提示需要完成哪些前置技能的雪场实操才能正式解锁，且一键跳转到前置节点。
4. 选中节点时展示：外部注意提示语（externalFocusCue）、雪场 KR 验收目标、建议坡度区间、以及“进入 3D 示教”和“加载到生物力学实验室”快捷按钮。
5. 保持 Goofy 站姿约定不变，不得把屏幕点击直接升级为 proficient/mastered。

验收标准：
- `pnpm test` 全部通过（并为技能树筛选/推荐下一步纯函数补充单元测试）。
- `pnpm build` 零错误通过。
```

---

## Prompt M2：完善 M2 3D 动作教学系统（时间轴播放、慢动作、逐帧分析与双人并排对照）

```text
请先阅读 AGENTS.md、docs/BIOMECHANICS_MODEL.md 与 src/scene/。

目标：在 src/features/lesson3d/ 与 src/scene/ 中实现完整的 3D 动作教学播放与对照系统。

具体要求：
1. 在 src/domain/ 新增纯函数关键帧插值器 `interpolateSkillKeyframes(skill, t)`（支持 t ∈ [0, 1] 线性/平滑插值所有 BiomechControlParams，并返回当前所属关键阶段 label 与教学 cue），补充单元测试。
2. 播放控制栏支持：播放/暂停、倍速切换（0.25x / 0.5x / 1.0x）、循环播放、进度条拖拽、逐帧步进（-5% / +5% 步进）与关键帧吸附跳转。
3. 增强 3D 对比模式：除了单人切换错误示范外，新增「同屏并排对照」模式（左侧正确示范、右侧常见错误幽灵/半透明红色人偶，保持同步时间轴 t）。
4. 在 3D 视口中增强教学可视化：为雪板添加实时滑行轨迹预测弧线（根据 turnRadiusM 与 turnDirection 绘制地面弧线，直滑时绘制直线）以及前脚（右脚）指向箭头。

验收标准：
- `pnpm test` 全部通过（含关键帧插值边界测试：t=0, t=1, 中间帧）。
- `pnpm build` 零错误通过。
```

---

## Prompt M3：深化 M3 交互式生物力学实验室（IK 下肢约束 + 压力热力图 + 因果实验预设）

```text
请先阅读 AGENTS.md、docs/BIOMECHANICS_MODEL.md 与 src/domain/biomechanicsEngine.ts。

目标：在 src/features/biomechLab/ 与 src/domain/ 中深化生物力学实验室，让学习者直观理解“姿态参数 → 重心投影 → 压力分布 → 轨迹与卡刃风险”的因果链。

具体要求：
1. 增强 `computeGoofySkeletonPose`：加入双臂自然平衡姿态（手臂随重心侧倾与反拧实时展开/摆动）、雪鞋与固定器角度（前脚 +15°、后脚 -9°）对应的脚踝朝向，以及拧板（torsionalTwistDeg）导致的雪板前后段扭转视觉表现。
2. 在实验室面板增加 4 个一键「因果对照实验」预设按钮：
   - 恐惧后坐实验（观察前脚压力跌破 40% 与抓地力下降）
   - 下坡刃卡刃实验（观察斜滑中误切下坡刃时卡刃风险飙升）
   - 折髋撅臀 vs 屈膝立刃对照实验
   - 前脚先放平拧板入弯实验
3. 增加雪板俯视 2D 压力分布热力图组件（展示前脚右脚 / 后脚左脚、前刃 / 后刃四个象限的实时受力百分比）和重心投影偏心度仪表。

验收标准：
- `pnpm test` 全部通过（补充四象限压力守恒与拧板边界测试）。
- `pnpm build` 零错误通过。
```

---

## Prompt M4：升级 M4 动作分析与纠错系统（KP/KR 双通道诊断 + 雪场症状反查向导）

```text
请先阅读 AGENTS.md、docs/MOTOR_LEARNING_EVAL.md 与 src/domain/faultCatalog.ts。

目标：在 src/features/diagnostics/ 中构建完整的动作分析与纠错系统，同时支持“实时 3D 姿态自动诊断”和“雪场症状反查诊断”。

具体要求：
1. 扩充 `FAULT_CATALOG` 至至少 8 个 CASI 初学者高频错误（补充：换刃过早急甩、前刃低头看脚、后刃坐雪面重心过低、速度恐惧僵硬等），每条严格包含 KP 表现反馈、KR 结果反馈、生物力学根因、外部注意纠正练习与对应典型错误参数快照。
2. 增加「雪场症状反查」交互：用户勾选在雪场遇到的真实现象（例如“老是向后倒摔屁股”“换前刃瞬间板头卡雪摔脸”“板头下不去滚落线”），系统反向匹配最可能的前 2 个生物力学根因，并提供一键“在 3D 中复现该错误”与“一键演示正确动作”按钮。
3. 纠错卡片中清晰区分 KP 徽章（身体动作过程）与 KR 徽章（雪板轨迹结果），并支持一键将纠正练习加入「下一次雪场实战任务单」。

验收标准：
- `pnpm test` 全部通过（为新增错误规则与症状反查匹配逻辑补充单元测试）。
- `pnpm build` 零错误通过。
```

---

## Prompt M5：完善 M5 真实雪场技能迁移系统（任务单生成 + 个人档案 + 保持率衰减 + JSON 导入导出）

```text
请先阅读 AGENTS.md、docs/MOTOR_LEARNING_EVAL.md 与 src/domain/transferEvaluation.ts。

目标：在 src/features/transfer/ 中构建完整的雪场学习闭环，确保系统真正以雪场掌握度为核心指标。

具体要求：
1. 「下一次雪场实战任务单」生成器：根据用户当前掌握度、保持率衰减（fading / needs-refresh）与近期高频错误，自动生成 3 项结构化雪场任务（热身复训 1 项 + 主攻技能 1 项 + 纠错专项 1 项），支持一键复制为纯文本/Markdown 方便带去雪场看。
2. 个人技能档案总览：展示 5 大 CASI 阶段掌握进度条、总雪场训练次数、卡刃率变化趋势、最常见错误 TOP 3，以及每个技能距离上次验证天数和保持率预警。
3. 强化雪场复盘表单：支持选择日期（便于补录与测试 24h+ 间隔保持）、雪质（groomed / icy / slush / powder）、多选本次出现的错误标签、自动关联对应纠正建议。
4. 支持个人训练档案 JSON 导出与导入（含 schema 校验，防止损坏数据写入 localStorage）。

验收标准：
- `pnpm test` 全部通过（补充任务单推荐优先级、JSON 导入校验单元测试）。
- `pnpm build` 零错误通过。
```

---

## Prompt M6：移动端雪场适配与全链路打磨（不降低 3D 与测试质量）

```text
请先阅读 AGENTS.md 与全项目代码。

目标：完成桌面端与手机端（雪场现场复盘场景）的响应式布局打磨与交互易用性检查。

具体要求：
1. 手机端（< 768px）提供紧凑的底部/顶部 Tab 切换，在「雪场技能迁移」模块可默认折叠 3D 视口以节省手机电量并方便单手快速记复盘。
2. 为 3D Canvas 增加 WebGL 错误边界与降级提示，避免低端设备崩溃。
3. 核对所有文案、符号、图例是否 100% 符合 Goofy 站姿（右脚在前、后刃向右转、前刃向左转），移除任何遗留死代码或未使用的状态字段。

验收标准：
- `pnpm test` 全部通过。
- `pnpm build` 零错误通过，且无 TypeScript warning。
```
