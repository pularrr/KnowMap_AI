import assert from "node:assert/strict";
import test from "node:test";
import { buildAnchorRetrievalPlan } from "../server/codegraph/anchor-retrieval";

const link = { id: "x", knowledgeNodeId: "knowledge", repositoryId: "repo", relation: "IMPLEMENTED_BY" as const, citation: { path: "server/agent/background-jobs.ts", symbol: "cancelAgentJob", startLine: 1, endLine: 2, revision: "r", contentHash: "h", source: "codegraph-fact" as const }, source: "user-confirmed" as const, stale: false, createdAt: "", updatedAt: "", anchor: { tier: "primary" as const, designAliases: ["停止", "恢复"], implementationTerms: ["cancelAgentJob", "AbortController"] } };

test("design aliases mark an implementation anchor as covering a Chinese question", () => {
  const plan = buildAnchorRetrievalPlan("用户停止后如何恢复？", "长任务治理", [link]);
  assert.equal(plan.covered, true);
  assert.match(plan.directQuery, /cancelAgentJob/);
});

test("uncovered question retains a node-scoped fallback query", () => {
  const plan = buildAnchorRetrievalPlan("输出截断后怎么缩小范围？", "长任务治理", [link]);
  assert.equal(plan.covered, false);
  assert.match(plan.fallbackQuery, /长任务治理/);
});
