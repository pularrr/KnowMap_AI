import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createConfiguredLlmProvider } from "../server/llm/provider-factory";
import { requestResearch } from "../server/agent/research-output";
import { operationsFromResearchWithQuarantine } from "../server/agent/research-build";
import { buildContextEnvelope } from "../server/agent/context-builder";
import { LocalCodeGraphAdapter, createRepository } from "../server/codegraph/adapter";
import { RuntimeKnowledgeRepository } from "../server/runtime/runtime-repository";
import { neutralDataset } from "../tests/fixtures/neutral-network";

type Result = { passed: boolean; detail: Record<string, unknown> };
const result: Record<string, Result> = {};
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);

async function main() {
  // P0: deterministic partial delivery plus a real model-shaped repair result.
  if (!only || only === "P0") {
  const partial = operationsFromResearchWithQuarantine({
    answer: "", coverageAssessment: "评测用结构候选", converged: false, gaps: [],
    proposal: { summary: "partial", rationale: "", evidence: [], cardBlocks: [], relations: [], newNodes: [
      { canonicalName: "有效节点", shortFact: "可提交", nodeRole: "entity", nodeType: "concept" as const, parentId: "core", blocks: [] },
      { canonicalName: "失效节点", shortFact: "待修复", nodeRole: "entity", nodeType: "concept" as const, parentId: "missing-parent", blocks: [] },
    ] },
  }, neutralDataset, "root");
  const provider = createConfiguredLlmProvider();
  const repair = await requestResearch(provider, "你是结构修复 Agent。只输出最小合法 JSON；只保留一个概念节点，不要卡片、证据或关系，不要解释。将候选节点挂到给定 root。", [{ role: "user", content: JSON.stringify({ knownNodes: [{ id: "root", name: "根节点" }], candidate: "状态迁移", parentId: "root" }) }], { purpose: "repair", tokens: 2_048 });
  const repairedParentsValid = repair.document.proposal.newNodes.every((node) => !node.parentId || node.parentId === "root");
  result.P0 = { passed: partial.quarantined.length === 1 && partial.operations.some((item) => item.kind === "upsert-node") && repair.response.status === "completed" && repairedParentsValid, detail: { partialQuarantined: partial.quarantined.length, validOperations: partial.operations.length, repairStatus: repair.response.status, repairNodes: repair.document.proposal.newNodes.length, actualModel: repair.response.model, usage: repair.response.usage } };
  }

  // P1: fixed output reserve must protect high-priority evidence and explain trims.
  if (!only || only === "P1-P4") {
  const envelope = buildContextEnvelope({ contextWindow: 6_000, outputReserve: 5_000, blocks: [
    { kind: "retrievalEvidence", source: "evaluation", priority: 90, text: "证据".repeat(2_000) },
    { kind: "durableMemory", source: "evaluation", priority: 20, text: "摘要".repeat(2_000) },
  ] });
  result.P1 = { passed: envelope.outputReserve === 5_000 && envelope.blocks[0].included && envelope.blocks.some((block) => Boolean(block.truncationReason)), detail: { outputReserve: envelope.outputReserve, inputBudget: envelope.inputBudget, inputTokens: envelope.inputTokens, blocks: envelope.blocks.map((block) => ({ kind: block.kind, included: block.included, tokens: block.tokenEstimate, trimmed: Boolean(block.truncationReason) })) } };

  // P2: query the real local CodeGraph index; do not judge LLM prose here.
  const adapter = new LocalCodeGraphAdapter();
  const repository = createRepository(process.cwd(), true);
  const status = await adapter.getRepositoryStatus(repository);
  const code = await adapter.getRelatedContext(repository, "OnlineAgentService 深度搜索状态迁移");
  const sourceHit = code.citations.some((citation) => citation.path === "server/agent/online-agent-service.ts" && citation.startLine > 0);
  result.P2 = { passed: sourceHit && code.citations.length > 0, detail: { indexState: status.state, citationCount: code.citations.length, sourceHit, citations: code.citations.slice(0, 4).map((citation) => ({ path: citation.path, symbol: citation.symbol, startLine: citation.startLine, endLine: citation.endLine, revision: citation.revision })) } };

  // P3: assert audit persistence without touching the application's runtime data.
  const dir = await mkdtemp(join(tmpdir(), "knowmap-agent-eval-"));
  try {
    const runtime = new RuntimeKnowledgeRepository(join(dir, "runtime.json"), neutralDataset);
    await runtime.recordAgentEvent({ actor: "evaluation", summary: "context_built", details: { runId: "evaluation-run", tokenCount: 123 } });
    const events = runtime.state().audit.filter((event) => event.kind === "agent.event");
    result.P3 = { passed: events.length === 1 && events[0].summary === "context_built" && Boolean(events[0].detailsHash), detail: { eventCount: events.length, summary: events[0]?.summary, detailsPersistedAsHash: Boolean(events[0]?.detailsHash) } };
  } finally { await rm(dir, { recursive: true, force: true }); }
  }

  // P4: expose a compact gate summary. Stale code indexes are intentionally a
  // non-pass for a fully fresh retrieval gate, but recorded rather than hidden.
  const passed = Object.values(result).length > 0 && Object.values(result).every((item) => item.passed);
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), passed, checks: result }, null, 2));
  process.exitCode = passed ? 0 : 1;
}

void main().catch((error) => { console.error(JSON.stringify({ passed: false, fatal: error instanceof Error ? error.message : String(error) })); process.exitCode = 1; });
