# Phase 1 实现说明

## 设计决策

- **先有确定答案的剧本，再有运行时**。`demo-case.json` 是唯一内容源，游戏运行时只消费该文件。
- 状态机先以 `TrialEngine` 的显式纯函数转换实现，状态名与规格保持一致；不引入 UI 框架耦合，后续如需迁移 XState 只替换 `packages/game-engine` 内部实现。
- 渲染层暂用 DOM/CSS 占位实现，`court-stage`、角色 pose、camera 切换均已建模；后续可替换 PNG/WebP/Sprite Sheet 而不改剧本结构。
- demo 论文为虚构论文《数字基础设施能否赋能城市绿色创新？——来自“宽带中国”试点的证据》，角色、对白、SVG 均为原创占位内容。

## Demo Case 谜题摘要

| Stage | 教学点 | 证言矛盾 | 正确证物 |
| --- | --- | --- | --- |
| 1 | 研究问题 | 把“绿色创新”替换为“居民网络消费” | EV_RQ 论文标题与摘要 |
| 2 | 样本 | 把城市样本说成省级加总 | EV_SAMPLE 样本与数据来源 |
| 3 | 方法 | 声称没有控制城市固定效应 | EV_MODEL 基准模型设定 |
| 4 | 结果 | 声称平行趋势检验未通过 | EV_PARALLEL 平行趋势与安慰剂 |
| 5 | 机制 | 先威慑 → 追加“唯一机制是融资约束” → 指证 | EV_MECH 机制检验 |

## 关键文件

- `data/cases/demo/case.json`
- `packages/case-schema/src/index.ts`
- `packages/case-schema/src/validators.ts`
- `packages/game-engine/src/engine.ts`
- `packages/game-engine/src/testimony.ts`
- `apps/web/src/Game.tsx`
