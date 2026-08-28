# Paper Court / 论文法庭

> 上传学术论文，将它编译成一场可游玩的法庭质证。

Paper Court 是一个实验性的论文阅读工具。它使用 MinerU 解析 PDF，再由结构化 LLM 流水线提取事实、论点、证物与矛盾，最终生成由确定性游戏引擎运行的案件 JSON。仓库自带一个不需要外部 API 的完整演示案件。

## 主要功能

- PDF 上传、MinerU 解析和标准化论文数据。
- 六步 LLM 编译：事实提取、论点图、证物构建、案件规划、谜题设计和场景写作。
- Case Compiler 结构校验、质量评估与案件修复。
- 法庭交互：威慑、指证、法庭记录、信誉值和进度恢复。
- 源文块追溯、KaTeX 公式、图表证物和开发调试器。
- OpenAI-compatible Provider、DeepSeek Harness Provider 和无网络 Mock Provider。

## 技术栈

- 前端：React 18、Vite 6、TypeScript、KaTeX
- 后端：Fastify 5、SQLite
- 核心包：Zod Schema、确定性 Trial Engine、Paper Compiler
- 工程：pnpm workspace、Vitest

## 快速开始

### 环境要求

- Node.js 22+
- pnpm 11.7.0（版本已在 `packageManager` 中锁定）

### 运行演示案件

```bash
corepack enable
pnpm install
pnpm dev
```

| 页面 | 地址 |
| --- | --- |
| 演示案件 | <http://127.0.0.1:5173> |
| 论文上传 | <http://127.0.0.1:5173/upload> |
| 案件调试器 | <http://127.0.0.1:5173/dev/case-inspector> |
| 后端健康检查 | <http://127.0.0.1:8787/api/health> |

演示案件不会调用 MinerU 或 LLM。

### 生产构建

```bash
pnpm build
pnpm start
```

生产模式由 Fastify 同时提供 API 和 Web 页面，默认地址为 <http://127.0.0.1:8787>。

## 配置论文编译

复制配置模板，再填入自己的密钥：

```bash
cp .env.example .env
```

`.env` 仅供本地使用，已被 `.gitignore` 排除。完整选项见 [`.env.example`](.env.example)。

### MinerU

```dotenv
MINERU_API_TOKEN=your_token_here
```

服务默认调用 MinerU Open Platform `https://mineru.net/api/v4`。无网络开发时可设置 `MINERU_MOCK=1`。

### LLM Provider

DeepSeek Harness：

```dotenv
LLM_PROVIDER=dsh
DSH_API_KEY=your_dsh_api_key
DSH_BASE_URL=https://api.deepseek.com
DSH_TEXT_MODEL=deepseek-v4-flash
DSH_VISION_MODEL=deepseek-v4-flash-vision-exp
DSH_RUNTIME_COMMAND=dsh-jsonrpc-agent
DSH_CORDIS_CONFIG=/absolute/path/to/minimal.cordis.yml
# 或：DSH_RUNTIME_ENTRY=/absolute/path/to/jsonrpc-demo/lib/bin.js
```

OpenAI-compatible 服务：

```dotenv
LLM_PROVIDER=openai
LLM_API_KEY=your_api_key
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

如果只需本地验证流程，可设置 `LLM_MOCK=1`。也可在上传页配置 Provider；页面保存的设置位于 `data/llm-settings.json`，不会进入 Git。

## 生成新案件

1. 打开 `/upload` 并上传 PDF（上限 50 MiB）。
2. 启动一键流水线，等待 MinerU 解析和 LLM 编译。
3. 校验通过后，在 `/play/<caseId>` 打开生成的案件。

上传的 PDF、中间产物、案件数据和任务记录保存在 `data/`，详见 [`data/README.md`](data/README.md)。

## 游戏操作

| 按键 | 功能 |
| --- | --- |
| Enter / Space | 完成打字或推进对白 |
| ← / → | 切换证言 |
| P | 威慑（HOLD IT!） |
| E / C | 打开法庭记录 / 进入指证 |
| Esc | 关闭法庭记录 |
| R | Game Over 后从当前质证重试 |

所有主要操作同时支持鼠标。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 构建共享包，并并行启动 Fastify 与 Vite |
| `pnpm build` | 构建所有 package、server 和 web |
| `pnpm start` | 启动生产服务 |
| `pnpm test` | 运行全部 Vitest 测试 |
| `pnpm typecheck` | 运行所有 TypeScript 类型检查 |
| `pnpm --filter @paper-court/server mineru:test -- <file.pdf>` | 单独验证 MinerU 解析 |

## 项目结构

```text
.
├── apps/
│   ├── server/             # Fastify API、任务状态和论文编译服务
│   └── web/                # React 游戏、上传页与调试器
├── packages/
│   ├── case-schema/        # 可游玩案件 Schema 与校验器
│   ├── game-engine/        # 确定性法庭状态机
│   ├── paper-compiler/     # LLM Agent 协议、编译流程与 Case Compiler
│   ├── paper-schema/       # 标准化论文 Schema
│   └── shared/             # 共享类型与工具
├── data/cases/demo/             # 唯一纳入 Git 的演示案件与运行素材
├── docs/                        # 设计与阶段文档
├── package.json                 # workspace 命令
└── pnpm-workspace.yaml          # monorepo workspace 声明
```

## 主要 API

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/cases` | 案件列表 |
| `GET` | `/api/cases/:caseId` | 获取可游玩案件 |
| `GET` | `/api/cases/:caseId/validation` | 获取案件校验结果 |
| `POST` | `/api/papers` | 上传 PDF |
| `POST` | `/api/papers/:paperId/build` | 执行解析与标准化 |
| `POST` | `/api/papers/:paperId/compile` | 编译已标准化的论文 |
| `POST` | `/api/papers/:paperId/pipeline` | 执行完整自动流水线 |
| `POST` | `/api/papers/:paperId/repair` | 校验并修复已生成案件 |
| `GET` | `/api/builds/:jobId` | 查询异步任务进度 |
| `GET/PUT` | `/api/progress/:caseId` | 读取或保存游戏进度 |

## 开发说明

- 游戏运行时只读取已编译的 `case.json` 和静态素材，不会调用 LLM 或 MinerU。
- 案件源数据、进度与 Provider 配置默认保存在 `data/`，不应提交。
- `data/cases/demo` 是精选的仓库内演示数据；其他 UUID 目录是本地运行产物。
- 目前项目处于原型迭代阶段，数据格式和编译提示词可能继续调整。

早期设计决策与演示谜题说明见 [`docs/phase-1.md`](docs/phase-1.md)。
