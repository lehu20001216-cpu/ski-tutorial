# 生物力学与运动示意模型规范（Biomechanics Model Specification）

## 1. 三维坐标系约定（Board-Local & Slope Frame）

本系统统一采用 Three.js 标准右手坐标系（Y 轴向上），并严格绑定到 **Goofy 站姿（右脚在前）**：

### 1.1 雪板局部坐标系（Board Frame）

| 轴向     | 正方向语义                            | 负方向语义                                 | 教学含义                            |
| -------- | ------------------------------------- | ------------------------------------------ | ----------------------------------- |
| **X 轴** | `+X` = 板头（Nose / 右脚前脚）        | `-X` = 板尾（Tail / 左脚后脚）             | 重心前后偏移（Fore / Aft）          |
| **Y 轴** | `+Y` = 垂直雪板表面向上               | `-Y` = 指向雪面内部                        | 屈膝站高（Flexion / COM Height）    |
| **Z 轴** | `+Z` = 后刃侧（Heel Edge / 身体背面） | `-Z` = 前刃侧（Toe Edge / 身体正面与脚尖） | 立刃侧倾（Edge Lean / Inclination） |

### 1.2 旋转符号约定

- **绕 `+X` 轴旋转（Roll = 板刃角 `edgeAngleDeg`）**：
  - `edgeAngleDeg > 0`：雪板向 `+Z`（后刃侧）倾倒，**后刃（Heel Edge）切入雪面**，前刃抬起。
  - `edgeAngleDeg < 0`：雪板向 `-Z`（前刃侧）倾倒，**前刃（Toe Edge）切入雪面**，后刃抬起。
  - `edgeAngleDeg = 0`：放平雪板（Flat Base）。
- **板身扭转（`torsionalTwistDeg`）**：
  - 前脚（右脚）相对后脚（左脚）的板刃角差值。例如后刃转前刃启动时，右脚先放平/微立前刃（负向扭转），使板头先顺坡下落，降低卡刃风险。
- **上半身对齐偏差（`upperBodyCounterRotationDeg`）**：
  - `0°`：肩线与雪板纵轴平行对齐（CASI 标准对齐）。
  - 非零：上半身与下半身反向扭转（Counter-rotation），导致重心失稳和板尾横扫。

## 2. 核心可控生物力学参数（`BiomechControlParams`）

| 参数名                        | 单位 / 范围        | 默认值（中立站姿） | 物理与教学意义                                                            |
| ----------------------------- | ------------------ | ------------------ | ------------------------------------------------------------------------- |
| `slopeAngleDeg`               | `deg` `[0, 30]`    | `10`               | 雪道坡度（绿道约 6°–14°，蓝道约 15°–22°）                                 |
| `comForeAft`                  | `[-1, +1]`         | `0.08`             | 重心前后偏移：`+1` 极度压前脚（右脚），`-1` 极度后坐压后脚（左脚）        |
| `comLateral`                  | `[-1, +1]`         | `0.0`              | 重心内外侧倾：`+1` 向后刃（`+Z`），`-1` 向前刃（`-Z`）                    |
| `kneeFlexion`                 | `[0, 1]`           | `0.42`             | 膝踝综合屈曲程度：`0` 僵直腿，`1` 深蹲                                    |
| `hipHinge`                    | `[0, 1]`           | `0.15`             | 折髋/撅屁股程度：`0` 躯干直立对齐，过高表示“弯腰不屈膝”错误               |
| `edgeAngleDeg`                | `deg` `[-60, +60]` | `0`                | 雪板有效立刃角（正=后刃，负=前刃）                                        |
| `torsionalTwistDeg`           | `deg` `[-15, +15]` | `0`                | 前脚相对后脚的拧板扭转角（正=前脚更偏后刃，负=前脚更偏前刃）              |
| `upperBodyCounterRotationDeg` | `deg` `[-45, +45]` | `0`                | 上半身反拧角度                                                            |
| `boardHeadingDeg`             | `deg` `[-90, +90]` | `0`                | 板头相对滚落线的夹角：`0°` 直指山下，`+90°` 向右侧横板，`-90°` 向左侧横板 |
| `speedMps`                    | `m/s` `[0, 12]`    | `3.5`              | 当前滑行速度（用于离心力/平衡匹配与卡刃冲击评估）                         |

## 3. 运动示意模型核心计算关系（Phase 1）

Phase 1 采用经过 CASI 教学规律核验的解析代理模型（全部在 `src/domain/biomechanicsEngine.ts` 中纯函数实现）：

1. **前后脚压力分布（`frontFootPressurePct` / `rearFootPressurePct`）**：
   - 由 `comForeAft` 线性映射并叠加坡度分量：`front = clamp(50 + comForeAft * 42 + slopeDownhillBias, 5, 95)`。
   - 教学规律：入弯时需要前脚（右脚）略大于 50%（建议 55%–65%）；若低于 40%（恐惧后坐），触发“后坐失控（Back-seat riding）”预警。
2. **有效立刃与重心侧倾匹配（Balance Alignment）**：
   - 根据当前立刃侧，计算重力沿雪面分力与所需向心支撑力的理想侧倾匹配度。
   - 当 `edgeAngleDeg` 与 `comLateral` 符号相反（身体向一侧倒而立另一侧刃）或 `hipHinge > 0.55` 导致质心投影落出支撑刃外侧时，显著抬高 **失衡/摔倒风险**。
3. **卡刃风险模型（`catchEdgeRisk`: `0..100`）**：
   - 定义**下坡刃（Downhill Edge）**：当雪板斜滑（`boardHeadingDeg` 显著偏离 0°）时，面向山下的一侧刃为下坡刃。
   - 若雪板在有横向滑移时**下坡刃切雪**（例如板头向右横滑、身体背山面谷时却误立前刃），或立刃角过小（`< 5°`）且伴有反拧抖动，`catchEdgeRisk` 飙升至危险区间（`> 70`）。
4. **轨迹曲率与转弯半径（`turnRadiusM`, `turnDirection`）**：
   - 结合雪板几何侧切半径（`R_sc = 7.5m`）与有效立刃角 `θ`：
     $$R_{\text{eff}} \approx \frac{R_{\text{sc}}}{\cos(\theta)}$$
     （在走刃/引导转弯示意区用 `R_sc / max(sin(|θ|), 0.08)` 平滑映射到可观察转弯半径，直滑时趋于无穷大）。
   - Goofy 方向映射：`edgeAngleDeg > 3°` → 向右（`heelside-right`）；`edgeAngleDeg < -3°` → 向左（`toeside-left`）；否则直滑（`straight`）。
5. **程序化关节姿态求解（FK Skeleton Pose）**：
   - 从固定器位置（前脚右脚 `x = +0.26m`，后脚左脚 `x = -0.26m`）出发，根据 `kneeFlexion`、`comForeAft`、`comLateral`、`hipHinge`、`upperBodyCounterRotationDeg` 精确计算双踝、双膝、骨盆、胸廓、双肩、头部与质心（COM）三维坐标，驱动 `GoofyRiderRig.tsx`。
