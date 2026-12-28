# 类《传奇世界》Web 单机版（阶段一：工程骨架与场景搭建）

基于 **pnpm Monorepo + Vite + TypeScript + Headless Core + Three.js 2.5D + React** 构建的纯 Web 端 2.5D 俯视角 ARPG 单机刷宝游戏。

当前交付版本为 **阶段一（Stage 1）**：完成 Monorepo 物理拆包、依赖边界约束、20Hz 纯逻辑内核骨架、Three.js 45° 正交锁视角场景、动态跟随阴影、静态环境 `InstancedMesh` 合批、O(1) 虚拟数学平面点击拾取与 2D Canvas 顶层叠加层验证。

## 目录结构

```text
chuanqi/
├── packages/
│   ├── shared/          # 共享契约与只读静态配置（零内部依赖、零平台 API）
│   └── core/            # 20Hz 纯逻辑内核（仅依赖 shared，严禁引入 Three/React/DOM）
├── apps/
│   └── web/             # 浏览器客户端
│       └── src/
│           ├── bridge/   # ITransport 抽象与 LocalTransport 本地直连适配器 + Zustand 低频状态
│           ├── renderer/ # 原生 Three.js 45° 正交场景、动态阴影、InstancedMesh、O(1) 拾取
│           ├── overlay/  # 穿透式 2D Canvas 顶层叠加层（头顶血条/名称/坐标反馈）
│           ├── ui/       # React + Tailwind 低频业务与验收界面
│           └── storage/  # 阶段三 IndexedDB (Dexie.js) 存档预留模块
└── tools/
    └── asset-pipeline/  # 阶段四 3D 资产批处理管线说明
```

## 快速启动

环境要求：Node.js `>= 18.18`（推荐 20 LTS）与 `pnpm >= 9`。

```bash
# 1. 安装依赖
pnpm install

# 2. 启动前端开发服务（默认 http://localhost:5173）
pnpm dev

# 3. 运行纯逻辑内核 Node.js 单元测试（验证零浏览器依赖）
pnpm test

# 4. 全仓库 TypeScript 类型检查与依赖边界检查
pnpm typecheck
pnpm lint
```

## 阶段一验收操作指南

1. **45° 正交锁视角与缩放**：打开页面后可见暗黑中世纪石砖测试地图（48×48 格，每格 1.5m）；滑动鼠标滚轮可在限定区间内平滑缩放，视角禁止旋转。
2. **O(1) 虚拟平面拾取**：移动鼠标悬停地面，绿色高亮表示可行走格、红色表示障碍格；左键点击任意可行走格子，指令经 `LocalTransport -> GameWorld(20Hz) -> Event` 闭环回传，主角占位模型平滑移动至目标逻辑格。
3. **性能与合批验证**：观察右上角验收面板，静态树木/岩石/石柱均通过 `InstancedMesh` 合批渲染，整场静态 DrawCall 保持在低水位（远低于 30 次红线）。

## 后续阶段路线图

- **阶段二（核心移动与战斗闭环）**：走 1 格 / 跑 2 格动作锁、八方向 A* 寻路、战士普攻 + 半月弯刀/烈火剑法、怪物 5 状态 FSM、幸运值伤害公式与掉落光柱。
- **阶段三（重度 UI 与存档闭环）**：底部血蓝球与扇形冷却快捷栏、网格背包与双栏装备对比、右手武器挂点实时换装、Dexie.js 3 份滚动快照存档与导入导出。
