# CASI QuickRide 课程规范（Goofy 站姿第一阶段）

## 1. Goofy 站姿基础定义

- **前脚（Lead Foot / 板头 Nose）**：**右脚**
- **后脚（Trailing Foot / 板尾 Tail）**：**左脚**
- **推荐初学者固定器角度（Duck Stance）**：前脚 `+15°`，后脚 `-9°`（或 `+15° / -12°`），站距约等于本人小腿长度（约 50–54 cm）。
- **转向方向约定（面向滚落线向下看时）**：
  - **立后刃（Heel Edge）转弯**：身体重心向脚跟侧倾，板头（右脚）向**右侧**划弧。
  - **立前刃（Toe Edge）转弯**：身体重心向脚尖侧倾，板头（右脚）向**左侧**划弧。

## 2. CASI QuickRide 五大核心阶段与 12 个技能节点（DAG）

CASI QuickRide 将初学者从零基础到连续换刃拆解为 5 个递进阶段，本系统将其细化为 12 个带前置依赖关系的技能节点：

| 阶段                      | 节点 ID                 | 中文名            | 英文名                                     | 前置依赖                                        | 核心掌握标准（雪场可观察结果 KR）                                                           |
| ------------------------- | ----------------------- | ----------------- | ------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **1. Basics 基础认知**    | `basics-stance`         | 基础运动站姿      | Basic Athletic Stance                      | 无                                              | 平地穿板时膝踝微屈、髋部居中、肩髋与雪板对齐、视线看向右脚板头方向                          |
| **1. Basics 基础认知**    | `basics-skating`        | 单脚平地推滑      | Skating                                    | `basics-stance`                                 | 左脚解开固定器推雪，右脚稳定控板直线滑行并可控停下                                          |
| **1. Basics 基础认知**    | `basics-straight-glide` | 单脚直线滑行      | Straight Running (One Foot)                | `basics-skating`                                | 缓坡单脚滑行 10 米以上，重心保持在雪板正中，不后坐不偏航                                    |
| **2. Sliding 滑行控速**   | `sliding-j-turn-heel`   | 单脚后刃 J 型转弯 | J-Turn (Heelside)                          | `basics-straight-glide`                         | 缓坡直滑后通过前脚后跟施压与髋部微倾，向右顺滑划出 J 形弧线并减速停稳                       |
| **2. Sliding 滑行控速**   | `sliding-j-turn-toe`    | 单脚前刃 J 型转弯 | J-Turn (Toeside)                           | `basics-straight-glide`                         | 缓坡直滑后通过前脚脚尖/胫骨顶鞋舌与髋部前送，向左顺滑划出 J 形弧线并停稳                    |
| **3. Control 控速与控向** | `control-sideslip-heel` | 后刃推坡（双脚）  | Heelside Sideslipping                      | `sliding-j-turn-heel`                           | 双脚穿板在缓坡后刃稳定控速下降，能随时刹停与重新启动，无板尾失控横甩                        |
| **3. Control 控速与控向** | `control-sideslip-toe`  | 前刃推坡（双脚）  | Toeside Sideslipping                       | `sliding-j-turn-toe`                            | 双脚穿板面朝山坡前刃稳定控速下降，不撅屁股（避免折髋），能随时刹停                          |
| **3. Control 控速与控向** | `control-pendulum-heel` | 后刃落叶飘        | Heelside Pendulum (Falling Leaf)           | `control-sideslip-heel`                         | 后刃推坡中通过左右脚重心移动（55/45 至 65/35）控制向板头/板尾方向斜滑，路线平滑可控         |
| **3. Control 控速与控向** | `control-pendulum-toe`  | 前刃落叶飘        | Toeside Pendulum (Falling Leaf)            | `control-sideslip-toe`                          | 前刃推坡中通过重心向目标脚移动与视线引导，稳定完成左右往返斜滑                              |
| **4. Turning 独立转弯**   | `turning-garland`       | 花环练习（半弯）  | Garlands (Heel & Toe)                      | `control-pendulum-heel`, `control-pendulum-toe` | 斜滑中反复放平前脚板刃让板头指向滚落线，再重新立刃回到斜滑，不完全跨过滚落线                |
| **4. Turning 独立转弯**   | `turning-novice-c-turn` | 独立 C 型转弯     | Novice C-Turns (Heel-to-Toe / Toe-to-Heel) | `turning-garland`                               | 从斜滑出发，主动前脚引导放平雪板、通过滚落线并在新刃上完成闭合 C 型减速弯，全程无明显卡刃   |
| **5. Flow 连续换刃**      | `flow-linked-s-turns`   | 连续 S 型换刃     | Linked S-Turns                             | `turning-novice-c-turn`                         | 在初级绿道连续完成 6 个以上节奏一致、速度可控的左右换刃（后刃→前刃→后刃），无长时间推坡停顿 |

## 3. CASI 核心技术词汇映射（贯穿 3D 标注与纠错）

- **Position & Balance（站姿与平衡）**：对齐（Alignment）、居中（Centered COM）、垂直伸展与屈曲（Flexion / Extension）。
- **Pivot（旋转引导）**：通过前脚膝/髋引导转向，避免用后脚猛甩或上半身反向扭转（Counter-rotation）。
- **Edging（立刃）**：通过踝/膝/髋倾角（Inclination & Angulation）控制板刃切雪角度，忌折髋撅臀（Breaking at the waist）。
- **Pressure（压力控制）**：重心前后分布（Fore/Aft Balance），在入弯阶段给前脚（右脚）略多压力（约 55%–60%）以触发板头入弯，避免因恐惧后坐导致前脚发飘失控。
- **Timing & Coordination（时机与协调）**：前脚先放平/拧板（Torsional Twist）引导板头下滚落线，后脚顺势跟进切换板刃。
