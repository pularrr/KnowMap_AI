# Agent 工程化 P0-P4：开发与评测验收报告

日期：2026-09-28
范围：`docs/AGENT_ENGINEERING_NEXT_PHASE_PLAN.md` 的 P0-P4；不含多租户、向量检索和多 Agent 编排。

## 结论

P0-P4 的**最小实现与独立评测均通过**，可作为本地单用户应用的 MVP 使用；尚不能标记为完整“已验收”。缺口不是编译或夹具失败，而是尚未通过浏览器/API 路径完成真实深度研究、真实源码问答、确认提交、取消恢复和资料接入的全链路验收。

| 阶段 | 实现 | 本轮验证 | 结论 |
|---|---|---|---|
| P0 有效子图与校准 | 严格预检、LLM 定向结构校准、仅改善时替换、残余隔离 | 真实 DeepSeek 修复 + 有效/异常候选夹具 | MVP通过 |
| P1 ContextBuilder | 统一优先级、token 估算、5,000 输出预留、裁剪原因 | 超预算夹具与独立回归测试 | MVP通过 |
| P2 图谱源码检索 | 关联实现锚点、节点名联合查询、关系问题按需扩展 | 真实 CodeGraph 1.6.0、刷新后 ready 索引、4 条行号引用 | MVP通过 |
| P3 运行治理 | 持久化 `agent.event`、脱敏 details hash、既有任务状态机 | 临时运行时仓储读写 | MVP通过 |
| P4 回归门禁 | 评测脚本、CodeGraph fixture、ContextBuilder 回归 | 指标与错误引用回归测试 | MVP通过 |

## 评测集

评测入口：`npm run evaluate:agent-engineering`。

| 用例 | 真实依赖 | 断言 |
|---|---|---|
| P0-partial-repair | DeepSeek Responses 兼容 API | 1 个坏父级被隔离，合法操作保留；模型返回可解析修复结构。 |
| P1-budget | 无外部依赖 | 5,000 输出 token 预留不被侵占；高优先级事实优先，低优先级内容有裁剪原因。 |
| P2-source-retrieval | 本机 CodeGraph 1.6.0 | “OnlineAgentService 深度搜索状态迁移”命中 `server/agent/online-agent-service.ts` 及行范围。 |
| P3-runtime-audit | 临时本地运行时仓储 | `agent.event` 可持久化，明细只以哈希保存。 |
| P4-metrics | CodeGraph fixture | 命中率、错误引用率、上下文 token、索引耗时、确认率、取消/恢复指标可重复计算。 |

## 实测结果

### P0：真实 LLM 结构修复

- Provider：DeepSeek OpenAI Responses 兼容端点；请求配置模型为 `deepseek-v4-flash-vision-exp`，响应模型标识为 `deepseek-flash`。
- 输出预算：2,048 token。
- 结果：`completed`；有效候选操作 3 条，初始隔离项 1 条，模型返回 1 个可解析修复节点。
- 用量：输入 521、输出 1,489、推理 769、总计 2,010 token。

这证明真实模型可返回当前 `requestResearch` 契约需要的结构化修复结果；但尚未通过 UI 让一条故意失效的深度研究触发该完整分支。

### P1：上下文预算

`ContextEnvelope` 在 6,000 token 上下文窗口、5,000 token 输出预留下，分配 1,024 token 输入空间：高优先级 `retrievalEvidence` 被截短并保留，低优先级 `durableMemory` 被排除，二者均附带裁剪说明。该行为防止把输出预算挤占为输入，也避免静默截断。

### P2：真实源码检索

先执行 CodeGraph `sync`，索引由 `stale` 变为 `ready`，revision 为 `a8b709f9bf37b2eb0952d91f5ea095367658bc8a`。真实查询返回 4 条带行号引用，其中包含 `server/agent/online-agent-service.ts` 的 `onlineAgentService` 和 `OnlineAgentService`。

这通过了“目标源码进入检索证据”的最小门槛；尚未验证有/无关联实现及关系型问题三类完整应用内 LLM 问答。

源码块上限现由 4 提升为 **10**。适配器默认向 CodeGraph 请求至多 10 个节点；存在直接实现锚点时，先取最多 2 条直接事实，兜底检索只取剩余名额，最终去重后仍硬性截断为不超过 10 条。ContextBuilder 继续保留 5,000 输出 token，超出输入预算时裁剪片段而不突破总量。

### P2 补充：设计语义—实现锚点修复回归

`CodeEntryLink` 新增可选 `anchor`：`tier`、`designAliases`、`implementationTerms`。运行时先以最多两个高优先级、未失效锚点查询 CodeGraph；若别名/实现术语未覆盖用户问题，才执行一次“当前节点名 + 锚点术语 + 用户问题”的兜底检索。锚点片段和兜底片段分别查询，避免后者替换已确认实现。

| 设计主题 | 修复前：纯中文问题 | 修复后：已确认实现锚点 | 结果 |
|---|---:|---:|---|
| 停止与恢复 | 0 条引用 | `cancelAgentJob AbortController resume`：4 条 | 命中 |
| 截断后重试 | 0 条引用 | `requestResearch max_output_tokens retry`：4 条 | 命中 |
| 关联实现上下文 | 3 条引用 | `sourceEvidence IMPLEMENTED_BY CodeGraph context`：3 条 | 命中 |
| 部分成果保留 | 0 条引用 | `operationsFromResearchWithQuarantine ...`：3 条 | 命中 |
| 局部源码预算 | 0 条引用 | `buildContextEnvelope outputReserve ...`：4 条 | 命中 |

锚点版本在上述五个主题上为 5/5 命中。该数字证明“设计语言到实现术语”的桥接有效；它不是泛化质量保证，后续仍需通过真实用户确认的锚点和外部 TypeScript 项目复测。

### P3：运行审计

评测在临时运行时仓储写入一条 `context_built` 事件，重新读取后事件存在、摘要正确，且明细只保存 `detailsHash`。没有在评测输出中写入 API Key、提示词或源码正文。

### P4：自动回归

- `npm run test:codegraph:evaluation`：2/2 通过，包含可复现指标计算和越界/错误引文拒绝。
- `npx --no-install tsx --test tests/context-builder.test.ts`：1/1 通过。
- `npm run type-check`：通过。

## 未验收边界与下一步

1. 需要在可启动的本地 Next 服务中，以真实会话执行：深度研究→候选预览→确认提交→取消/恢复；该项是 P0/P3 完整验收的必要条件。
2. 需要建立两个问题集合：已有 `IMPLEMENTED_BY` 链接、没有链接但可由“节点名+问题”命中的案例，并让真实应用内 LLM 引用检索证据；该项是 P2 完整验收的必要条件。
3. 需要对真实资料接入执行成功、空资料、重复资料、解析失败四种路径；该项是 P1/P4 完整验收的必要条件。
4. 响应模型标识与请求模型名不同，应在 Provider 审计中同时持久化 requested/returned model，并在发布前确认服务端别名策略。

## 复现命令

```powershell
# 由调用者临时设置 LLM_API_KEY / LLM_BASE_URL / LLM_MODEL 后执行
npm run evaluate:agent-engineering -- --only=P0
npm run evaluate:agent-engineering -- --only=P1-P4
npm run test:codegraph:evaluation
npx --no-install tsx --test tests/context-builder.test.ts
```
