# KnowMap：可构建、可审查、可演进的 AI 知识图谱应用

KnowMap 将主题、项目资料或代码仓库交付为可浏览、可问答、可持续补充的独立知识图谱应用。它不把 LLM 当作可以直接改库的黑盒：模型提出候选，确定性程序校验与构建，用户确认后才写入版本化图谱。

项目既可构建课程、算法、技术路线等知识网络，也可将“为什么这样设计”的项目知识，连接到“在哪个文件、符号和调用关系中实现”的源码事实。

> 运行环境：Node.js 22.13.0 或更高版本。没有模型配置时，图谱浏览、卡片、搜索与已交付的离线知识仍可使用；在线问答、研究、资料整理和源码上下文问答是可选能力。

## 本版与旧 README 的差异

| 更新 | 现在的行为 |
| --- | --- |
| 源码解读不再只是目录树 | 构建期生成版本化 CodeGraph 事实包，宿主 LLM 为关键文件/符号生成解释，再审查合并进新应用。首次打开即可看到预存事实与解释。 |
| 事实、解释、确认分离 | 签名、文件、行号、revision、调用/依赖关系和代码片段是事实；职责、动机、风险、项目定位是宿主解释；用户确认结论另有状态。 |
| 源码问答采用局部上下文 | 应用内 LLM 只获得问题命中的符号、调用链和少量带行号片段，不获得整仓代码或任意本机目录权限。 |
| 长任务状态可区分 | 语义收敛、预算耗尽、取消、失败和带缺口完成分别持久化；停止不再被当作“研究完成”。 |
| 宿主安装可一键完成 | install-host 可把同一项目注册给 Codex 与 DSH；新会话即可发现 Skill。 |
| CodeGraph 验收可复现 | 独立 TypeScript fixture 与评测脚本统计检索、引用、上下文、索引和确认指标。 |

## 核心能力

| 能力 | 结果 | 约束 |
| --- | --- | --- |
| 图谱浏览与搜索 | 从领域、分类到具体概念、方法、问题、模型逐层学习，查看主层级与跨节点关系。 | domain、category 导航；具体知识由 entity 承载。 |
| 知识卡片 | 按节点类型呈现理论、应用和其他知识，可包含定义、原理、边界、输入输出、步骤、取舍、验证等。 | definition 表达节点的定义、概念、方法基础或相关理论，不被狭义限制为“是什么和边界”。 |
| 当前节点问答 | 围绕节点提问，并将有价值内容整理为候选知识。 | 每轮持久化滚动摘要，不拼接整段聊天记录。 |
| 深度研究与资料整理 | 围绕知识缺口生成更完整的候选卡片、关系、证据与节点。 | 分小批次保存；审查和用户确认后才写入。 |
| 源码解读 | 浏览仓库、目录、文件、符号，查看入口、上下游、行号和设计解释。 | 仅处理用户授权目录；CodeGraph 事实与模型解释分栏保存。 |
| 版本化演进 | 查看候选 diff、证据、revision、运行记录和过期标记。 | 未确认内容不进入正式图谱。 |

## 快速开始：FMCW 雷达示例

完整示例位于 [examples/fmcw-radar-task](examples/fmcw-radar-task)，演示 FMCW 雷达、数据关联、航迹管理、资料整理、深度研究与审查确认。

    cd examples/fmcw-radar-task
    npm ci
    npm run type-check
    npm run dev

打开终端输出的地址，通常是 http://localhost:3000。仅体验浏览、卡片和离线知识时无需 API Key。

如需在线问答与研究，将 .env.example 复制为 .env.local，或在“设置 · AI 配置”中填写兼容 OpenAI Responses API 的服务：

    LLM_API_KEY=你的密钥
    LLM_MODEL=你的模型名
    LLM_BASE_URL=https://api.openai.com/v1

### 第一次使用

1. 从根主题进入领域、分类和具体节点，先阅读卡片建立基础上下文。
2. 在右侧 Agent 面板围绕当前节点提问，例如“GNN 与 JPDA 的工程取舍是什么？”。
3. 需要扩展时选择“深度搜索”；已有材料时上传或粘贴资料，再选择“整理资料”。
4. 对话后选择“总结并补充知识”时，系统直接读取每轮已保存的摘要。
5. 检查候选内容、证据、审查结论和图谱差异；确认后才写入。
6. 研究达到停止阈值时可选择加时继续。预算耗尽、取消、失败和模型收敛都会保留成果与缺口，但并非同一种完成状态。

## 安装到 Codex / DSH

KnowMap 的构建能力由宿主 LLM 使用；应用内 LLM 不会扫描本机 Skill。在项目根目录执行一次：

    npm ci
    node scripts/install-host.mjs --host all
    node scripts/host-status.mjs

安装器验证项目入口，在 %USERPROFILE%\.knowmap\hosts\registry.json 写入注册信息，并复制带绝对项目路径的 Skill。

| 宿主 | 安装位置 | 发现方式 |
| --- | --- | --- |
| Codex | %USERPROFILE%\.codex\skills\knowmap-plugin | 新建 Codex 会话后读取 Skill；同时建立本地 Marketplace 插件包，供插件界面查看。 |
| DSH | %USERPROFILE%\.dsh\skills\knowmap-plugin | dsh-skill-filesystem 扫描标准目录，dsh-tool-skill 将 Skill 摘要和加载工具提供给模型。 |

按宿主分别安装：

    node scripts/install-host.mjs --host codex
    node scripts/install-host.mjs --host dsh

项目不在当前目录时，显式传入路径：

    node D:\path\to\knowmap\scripts\install-host.mjs --project D:\path\to\knowmap --host all

安装后启动新的 Codex 会话或重启 DSH Profile，让宿主重新扫描 Skill 目录。API Key 不会写入 Profile、Skill、构建产物或注册表。详见 [docs/HOST_INSTALLATION.md](docs/HOST_INSTALLATION.md)。

## 用 KnowMap 构建应用

在已安装 KnowMap 的宿主中直接描述需求：

    请使用 KnowMap 为【主题】创建一个知识图谱应用；面向【用户】，重点覆盖【范围】，暂不包含【范围】。先给我看 MVP。

用户只需决定主题与边界、MVP 是否通过、完整网络/源码解释是否可交付。Profile 字段、节点层级、卡片栏目、关系方向、校验、脚手架和注入由宿主按 Skill 流程执行。

    主题与需求
      → 宿主 LLM 设计 TaskProfile
      → 生成可浏览 MVP
      → 用户确认范围与预算
      → 宿主生成完整网络
      → 确定性校验 + 语义审查 + 差异预览
      → 用户确认
      → 创建独立应用并注入运行时数据

1. **Profile** 定义主题、根节点、领域、分类、实体粒度、关系、卡片栏目、层级规则和研究预算。
2. **MVP** 是可浏览的最小骨架，用于确认导航、粒度和卡片语义；未确认 MVP 不进入完整网络。
3. **完整网络** 经结构校验、语义审查和用户审阅后才可交付。
4. **注入** 将审查结果转换成带 checksum 的 knowledge-state.json；不能用裸网络 JSON 替代运行时状态。
5. **运行阶段** 的问答、资料补充和深度研究只生成候选 GraphPatch，仍经审查、diff、确认后写入新 revision。

### 构建层命令

所有构建产物应写入项目根目录之外、此前不存在的隔离目录，例如 D:\knowmap-builds\my-topic\。

    # 查看可注册给宿主的工具描述
    node scripts/knowmap.mjs discover

    # 输出示例 Profile
    node scripts/knowmap.mjs profile-example --output D:\knowmap-builds\my-topic\profile-example.json

    # 校验宿主生成的 Profile 与网络
    node scripts/knowmap.mjs validate-profile --input D:\knowmap-builds\my-topic\profile.json --output D:\knowmap-builds\my-topic\profile-validated.json
    node scripts/knowmap.mjs validate --input D:\knowmap-builds\my-topic\mvp.json --output D:\knowmap-builds\my-topic\mvp-validation.json

    # 创建独立应用，再注入审查/确认后的完整网络
    node scripts/create-app.mjs --profile-file D:\knowmap-builds\my-topic\profile-validated.json --name my-knowledge-map --output D:\knowmap-builds\my-topic\app
    node scripts/knowmap.mjs inject --input D:\knowmap-builds\my-topic\reviewed.json --output D:\knowmap-builds\my-topic\app

design、mvp、full 不是 CLI 自动调用项目内模型的动作。内容由宿主 LLM 按 [plugin/SKILL.md](plugin/SKILL.md) 直接生成，CLI 只负责确定性验证、脚手架和注入；构建阶段不会误用应用内 Provider 或运行期 API Key。

交付应用前执行：

    cd D:\knowmap-builds\my-topic\app
    npm ci
    npm run type-check
    npm test
    npm run build
    npm run dev

## 源码解读：设计知识—源码事实—问答上下文闭环

CodeGraph 不替换原有知识图构建。关闭源码解读时，原知识节点、关系、卡片和证据保持不变；启用后只在根节点下增加独立“源码解读”分支，并通过“关联实现”桥接到既有项目知识。

    用户授权源码目录
      → 本地 CodeGraph 索引文件、符号、导入/调用/影响等事实
      → source-facts：输出带 revision 的源码事实包
      → host-explanation-brief：选取至多 8 个高价值符号形成解释简报
      → 宿主 LLM 读取 Profile、项目资料与带行号事实，生成职责/动机/风险解释
      → merge-source-architecture：合并源码分支、事实关系、解释卡与关联实现
      → 原图不变量 / 引文 / 全量 dataset 校验
      → 用户确认
      → inject 到新的独立应用

### 组件分工

| 组件 | 负责什么 | 不负责什么 |
| --- | --- | --- |
| CodeGraph | 文件、目录、符号、调用者/被调用者、依赖、影响分析、任务上下文和带行号代码片段。 | 不判断“为什么这样设计”，不直接修改知识图。 |
| 宿主 LLM | 结合项目需求、Profile 和事实，解释关键文件/符号的职责、上下游意义、取舍、风险及与项目知识的联系。 | 不把未经事实支撑的推测标为源码事实；不调用应用内 LLM。 |
| KnowMap 合并器 | 创建源码导航节点、事实卡、解释卡和“关联实现”，并校验不变量、引文、revision 与数据结构。 | 不允许未确认源码架构注入。 |
| 应用内 LLM | 先检索预存符号和关联实现；必要时补充受预算控制的局部 CodeGraph 片段。 | 不执行本机命令、不读取整仓、不扫描任意目录。 |

### 首次打开源码解读应用时的内容

- 仓库、目录、文件和关键符号组成的导航层；
- 文件卡中的职责、关键入口、项目定位、关联模块和已知风险；
- 符号卡中的签名、文件与行号、revision、受控调用/依赖关系和少量源码片段；
- 分栏保存的宿主解释：该实现为何存在、支撑什么设计知识、对可靠性有什么意义；
- “Agent 可靠性、长任务治理、图谱审查、上下文预算”等项目知识节点跳转到实际实现的“关联实现”；
- 每条源码事实回到文件、行号、revision；每条解释标记为宿主解释或用户已确认结论。

若某符号在本次受控投影中没有调用关系，卡片会明确显示“本次投影未返回关系”，不捏造上下游。CodeGraph 单项超时或失败会记录限制，成功事实仍可交付，不会无限停留在 queued。

### 构建期源码解读命令

先安装本地 CodeGraph CLI，以 @colbymchenry/codegraph 为准，并取得用户对目录的授权。以下命令在隔离任务目录执行：

    # source-request.json 至少含 rootPath；allowContext 表示允许运行期补充局部源码上下文
    node scripts/knowmap.mjs source-facts --input D:\knowmap-builds\my-project\source-request.json --output D:\knowmap-builds\my-project\source-facts.json

    # 输入对象须在 sourceFacts 字段中包含完整 source-facts 结果
    node scripts/knowmap.mjs host-explanation-brief --input D:\knowmap-builds\my-project\source-facts-wrapper.json --output D:\knowmap-builds\my-project\source-brief.json

    # 合并完整网络、事实包、宿主解释与可选关联实现
    node scripts/knowmap.mjs merge-source-architecture --input D:\knowmap-builds\my-project\full-with-source.json --output D:\knowmap-builds\my-project\merged.json
    node scripts/knowmap.mjs validate --input D:\knowmap-builds\my-project\merged.json --output D:\knowmap-builds\my-project\merge-validation.json

确认后，注入输入必须设置 sourceArchitectureConfirmed 为 true。未确认、无 revision、解释数量不足、引文不一致或原图出现非预期改变时，合并或注入都会被拒绝。

### 运行时源码问答、上下文和预算

1. 从当前源码节点、关联实现和当前问题筛选已预存的文件、符号、关系。
2. 用户授权局部源码上下文后，CodeGraph 才补充相关符号、调用链和带行号片段。
3. 服务端按 token 预算裁剪：当前符号、直接相关符号、关键调用链和能支撑结论的片段优先。
4. LLM 的源码结论必须附带文件、行号、revision/内容哈希引用；无证据时明确降级为解释或未知。
5. 写回图谱仍走候选、审查、diff、确认流程。

“少量片段”并非固定发送整文件，而是由问题、符号关联度和预算共同决定；系统同时限制单文件、单符号和总上下文。默认排除 .git、node_modules、构建产物、覆盖率目录、.env 和密钥类文件，且绝不执行被解读项目代码。

运行期连接目录受 CodeGraph 白名单限制；Windows 管理员预设多个 `CODEGRAPH_ALLOWED_ROOTS` 时用分号分隔。用户也可在“连接本地源码仓”输入任意已有目录并点击“授权、连接并索引”：该动作只将该目录（及其子目录）持久化为本机授权根，不会放宽到磁盘或相邻目录。构建期已记录为 indexedAtBuild 的事实可被交付应用读取，但运行时重新索引或追加源码片段仍需用户明确授权。

详情见 [docs/CODEGRAPH_REQUIREMENTS_AND_PLAN.md](docs/CODEGRAPH_REQUIREMENTS_AND_PLAN.md)。

## 总体架构

    ┌──────────── 构建层：宿主 LLM ────────────┐
    主题 / 资料 / 源码目录 → Profile → MVP → 用户确认 → 完整网络 / 源码解释
                                               │
                                  校验、审查、合并、脚手架、注入
                                               ▼
                                  独立 Next.js 图谱应用
    └──────────────────────────────────────────┘

    用户 / 资料 / 当前问题
              │
              ▼
    UI ── API / 后台任务 ── OnlineAgentService ── LLM Provider
    │                         │
    │                         ├─ Knowledge Agent：提出研究候选
    │                         ├─ Review Agent：审查语义与结构
    │                         ├─ Build Agent：确定性 GraphPatch / diff
    │                         └─ CodeGraph Adapter：授权源码事实与局部上下文
    ▼
    RuntimeKnowledgeRepository ── dataset、revision、证据、摘要、候选补丁、任务状态

构建层入口是 [scripts/knowmap.mjs](scripts/knowmap.mjs) 与 [scripts/create-app.mjs](scripts/create-app.mjs)。运行层入口在生成应用的 /api/agent/*、/api/knowledge/* 和 /api/codegraph/*。宿主 LLM 负责构建内容；应用内 LLM 负责用户问答和候选补充；二者权限、上下文和写入链路不同。

## 数据模型与卡片语义

| 对象 | 含义 |
| --- | --- |
| domain | 领域导航节点，帮助进入稳定知识域。 |
| category | 分类/概括节点，组织相关主题或方法。 |
| entity | 具体知识节点，承载一个明确的概念、方法、问题、模型、组件、文件或符号；“一个节点一个具体对象”主要约束这一层。 |
| nodeType | 三种角色之上的细粒度类型，例如理论概念、工程模块、算法、源码文件、源码符号。 |
| Card | 节点内容载体；栏目由 Profile 与节点类型决定，不要求每种节点填同一模板。 |
| Edge / Evidence / Claim | 关系包含方向与理由；资料拆成工件、片段和主张后再形成候选。 |
| Runtime state | knowledge-state.json 包含数据、状态、checksum 与 revision。 |

理论节点强调定义、原理、前提与比较；应用节点强调输入输出、流程、接口、取舍、失效模式与验证；其他节点可以表达历史演进、治理约束或资料来源。源码卡在此基础上增加事实定位和解释分栏，但不把代码元信息误当成理论知识。

## 工程可靠性设计

1. **认知与治理分离**：LLM 识别缺口、生成候选、提出关系；确定性代码负责 Schema 校验、语义检查、去重、GraphPatch、diff、版本提交与回滚边界。
2. **滚动摘要与窄上下文**：每轮问答生成持久化摘要。资料总结/补充只传入轻量领域与分类目录、当前节点祖先链、同级节点；全图只用于确定性去重兜底。
3. **小批次、检查点和可恢复状态**：长任务分批产生可保存成果，持久化检查点；收敛、预算耗尽、取消、失败、带缺口完成分别记录。
4. **写入门禁**：候选不能直接改正式图谱；结构审查、语义审查、revision 比较、确认令牌、diff 和用户确认共同决定是否应用。
5. **事实可追溯**：源码事实带文件、行号和 revision；证据、节点、边和 claim 使用确定性 ID 或唯一约束，重复资料不会重复写入。
6. **安全退化**：无 LLM、无 CodeGraph、无额外目录授权时，既有图谱仍可离线浏览；不可验证内容保留为候选或限制，不伪装为完成。

## 评测与测试

    npm ci
    npm run type-check
    npm run test:plugin
    npm run test:reliability
    npm run test:codegraph
    npm run test:host-installation
    npm run build

CodeGraph 验收使用独立的小型 TypeScript 仓库与人工确认的期望引文：

    node scripts/codegraph-evaluate.mjs --expectations tests/fixtures/codegraph-evaluation/expectations.json --runs D:\knowmap-builds\evaluation\runs.json --source-root tests/fixtures/codegraph-evaluation/sample-project --output D:\knowmap-builds\evaluation\codegraph-report.json

| 指标 | 判断方式 |
| --- | --- |
| 检索命中率 | 每道题应命中的文件、符号、行范围是否出现在实际检索结果。 |
| 错误引用率 | 逐条核验答案中的路径、行号、符号和内容哈希是否存在且匹配。 |
| 平均/P95 上下文 token | 汇总真实运行记录，检查源码上下文是否持续受预算限制。 |
| 首次/增量索引耗时 | 分开记录首次可用时间与仅刷新变更范围的时间。 |
| 用户确认率 | 统计已展示候选被确认、拒绝或待处理的比例。 |
| 取消/恢复 | 检查取消后是否保留检查点、恢复后是否从正确状态继续。 |

这些指标用于决定是否接入影响分析、更多语言或向量检索；只有能改善“理解设计如何落到代码”的能力才默认开放。

## 技术栈

| 层级 | 技术路线 |
| --- | --- |
| Web 应用 | Next.js 16、React 19、TypeScript、Tailwind CSS、shadcn/base UI。 |
| 知识模型 | TypeScript Schema 与 Zod、Profile 驱动的节点/关系/卡片模型、KaTeX。 |
| Agent 与模型 | OpenAI Responses 兼容 Provider、流式响应、结构化 JSON、工具观察、自适应研究、独立审查。 |
| 数据与任务 | 默认 JSON/文件运行时；可选 PostgreSQL + Drizzle、S3 兼容对象存储、Redis 队列与 worker。 |
| 资料处理 | 文本分段、claim 抽取、PDF 解析与 OCR（Tesseract）。 |
| 源码事实 | 本地 @colbymchenry/codegraph CLI、受控适配器、事实投影、行号引用与上下文预算。 |
| 质量保障 | TypeScript、Node Test、结构与可靠性回归、宿主安装、CodeGraph 建构和评测测试。 |

## 目录导航

    plugin/                      KnowMap Skill、工作流、发现描述与 Profile 契约
    host-integration/            Codex / DSH 安装适配与统一注册表逻辑
    scripts/                     校验、脚手架、注入、宿主安装、CodeGraph 评测命令
    core/                        图谱、Agent、LLM、资料与校验的共享契约
    server/                      Provider、任务、研究、审查、运行时仓储、CodeGraph 适配器
    features/                    图谱、知识卡片、Agent 面板等界面功能
    profiles/                    当前与示例主题 Profile
    templates/app/               独立应用模板
    examples/fmcw-radar-task/    FMCW 雷达生成应用快速示例
    tests/                       结构、工作流、可靠性、宿主与 CodeGraph 验收测试
    docs/                        架构、安装、开发计划和验证说明

## 当前边界

- KnowMap 不是自动读取任意本机目录的远程服务；源码目录、运行时局部代码上下文和跨目录索引都需要用户明确授权。
- CodeGraph 提供事实和代码定位，不替代设计解释；模型解释必须标注来源和限制，经审查/确认后才成为正式知识。
- 向量库不是当前默认依赖。现阶段优先层级、节点关联、符号关系和受控 CodeGraph 上下文；是否扩展由评测结果决定。
- 构建阶段与运行阶段不共享模型权限：宿主构建不调用应用内 Provider，运行期模型配置由独立应用用户提供。
- 研究候选、模型解释和用户确认结论可信度不同；阅读卡片时应结合来源标签、证据与 revision 判断。

详细构建顺序见 [plugin/SKILL.md](plugin/SKILL.md)，源码阶段见 [docs/CODEGRAPH_REQUIREMENTS_AND_PLAN.md](docs/CODEGRAPH_REQUIREMENTS_AND_PLAN.md)，宿主安装见 [docs/HOST_INSTALLATION.md](docs/HOST_INSTALLATION.md)。
