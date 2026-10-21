import assert from "node:assert/strict";
import test from "node:test";
import { LIDAR_TECH_ROUTE_PROFILE } from "../plugin/examples/lidar-profile-example";
import { mergeSourceArchitecture } from "../server/codegraph/build-architecture";

const network = {
  nodes: [
    { id: "lidar", canonicalName: "示例项目", shortFact: "用于验证构建期源码合并。", nodeType: "category", parentId: "", domainId: "lidar-principle" },
    { id: "design", canonicalName: "任务创建", shortFact: "项目创建任务的设计职责。", nodeType: "component", parentId: "lidar", domainId: "lidar-principle" },
  ],
  cardBlocks: [
    { nodeId: "lidar", type: "definition", title: "定义", text: "示例项目。" },
    { nodeId: "design", type: "definition", title: "定义", text: "任务创建模块。" },
  ],
  relations: [{ sourceId: "design", targetId: "lidar", type: "PART_OF", rationale: "任务创建属于示例项目。" }],
};
const profile = { ...LIDAR_TECH_ROUTE_PROFILE, domains: [LIDAR_TECH_ROUTE_PROFILE.domains[0]], visualBranches: [LIDAR_TECH_ROUTE_PROFILE.visualBranches[0]], validation: { ...LIDAR_TECH_ROUTE_PROFILE.validation, domainCount: 1, visualBranchCount: 1 } };
const repository = { id: "fixture-repo", rootPath: "C:/fixture", displayName: "sample-project", allowedToSendContext: false, excludePatterns: [], state: "ready" as const, revision: "fixture-revision", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const symbol = { id: "start", name: "startProject", kind: "function", path: "src/entry.ts", startLine: 3, endLine: 5, signature: "startProject(name: string)" };
const facts = { repository, files: [{ path: "src/entry.ts", language: "typescript", nodeCount: 1, size: 120 }], projection: { symbols: [symbol], relations: [], limitations: [] } };

test("build-time source merge refuses a source branch without host explanations", () => {
  const initial = mergeSourceArchitecture({ profile, network, sourceFacts: facts });
  assert.equal(initial.review.valid, false, JSON.stringify(initial.review));
  assert.match(initial.review.explanationErrors.join(" "), /缺少关键源码解释/);
});

test("build-time source merge is additive, cited and keeps original graph byte-stable", () => {
  const initial = mergeSourceArchitecture({ profile, network, sourceFacts: facts });
  const source = initial.dataset.nodes.find((node) => node.tags.includes("source-decode") && node.canonicalName === "startProject");
  assert.ok(source);
  const result = mergeSourceArchitecture({
    profile, network, sourceFacts: facts,
    hostExplanations: [{ sourceNodeId: source.id, responsibility: "项目启动入口", mechanism: "将名称交给任务服务创建。", projectRole: "应用启动的最小入口。", upstreamDownstream: "由用户操作调用，再调用任务服务。", evidence: [{ path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5, revision: "fixture-revision", contentHash: "fixture", source: "codegraph-fact" }] }],
  });
  assert.equal(result.review.valid, true);
  assert.deepEqual(result.dataset.nodes.filter((node) => !node.tags.includes("source-decode")).map((node) => node.id), ["lidar", "design"]);
  assert.match(result.dataset.cards.find((card) => card.nodeId === source.id)!.blocks.map((block) => block.title).join(" "), /宿主解释/);
});

test("build-time source merge marks explanations outside the CodeGraph facts as invalid", () => {
  const initial = mergeSourceArchitecture({ profile, network, sourceFacts: facts });
  const source = initial.dataset.nodes.find((node) => node.tags.includes("source-decode") && node.canonicalName === "startProject")!;
  const result = mergeSourceArchitecture({
    profile, network, sourceFacts: facts,
    hostExplanations: [{ sourceNodeId: source.id, responsibility: "x", mechanism: "x", projectRole: "x", upstreamDownstream: "x", evidence: [{ path: "src/missing.ts", startLine: 1, endLine: 1, revision: "fixture-revision", contentHash: "x", source: "codegraph-fact" }] }],
  });
  assert.equal(result.review.valid, false);
  assert.ok(result.review.citationErrors.length);
});

test("source projection writes signature, source snippet and controlled call facts into cards", () => {
  const helper = { id: "helper", name: "persistCheckpoint", kind: "function", path: "src/entry.ts", startLine: 8, endLine: 12, signature: "persistCheckpoint()" };
  const projectionFacts = {
    repository,
    files: [{ path: "src/entry.ts", language: "typescript", nodeCount: 2, size: 240 }],
    projection: {
      symbols: [symbol, helper],
      relations: [{ kind: "CALLS" as const, from: symbol, to: helper }],
      snippets: [{ citation: { path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5, revision: "fixture-revision", contentHash: "fixture-snippet", source: "codegraph-fact" as const }, content: "export function startProject() { persistCheckpoint(); }" }],
      limitations: [],
    },
  };
  const result = mergeSourceArchitecture({ profile, network, sourceFacts: projectionFacts });
  const source = result.dataset.nodes.find((node) => node.tags.includes("source-decode") && node.canonicalName === "startProject")!;
  const card = result.dataset.cards.find((item) => item.nodeId === source.id)!;
  assert.match(card.blocks.map((block) => block.title).join(" "), /签名与接口 CodeGraph 上下游关系 CodeGraph 源码片段/);
  const file = result.dataset.nodes.find((node) => node.tags.includes("source-decode") && node.canonicalName === "entry.ts")!;
  assert.match(result.dataset.cards.find((item) => item.nodeId === file.id)!.blocks.map((block) => block.title).join(" "), /CodeGraph 已投影的关键符号/);
});

test("build-time source merge requires an explanation for every selected architecture target", () => {
  const helper = { id: "helper", name: "persistCheckpoint", kind: "function", path: "server/checkpoint.ts", startLine: 8, endLine: 12, signature: "persistCheckpoint()" };
  const targetFacts = { ...facts, files: [...facts.files, { path: helper.path, language: "typescript", nodeCount: 1, size: 120 }], projection: { symbols: [symbol, helper], relations: [], limitations: [] } };
  const initial = mergeSourceArchitecture({ profile, network, sourceFacts: targetFacts });
  const source = initial.dataset.nodes.find((node) => node.tags.includes("source-decode") && node.canonicalName === "startProject")!;
  const result = mergeSourceArchitecture({
    profile, network, sourceFacts: targetFacts,
    hostExplanations: [{ sourceNodeId: source.id, responsibility: "项目启动入口", mechanism: "创建任务。", projectRole: "入口。", upstreamDownstream: "由用户调用。", evidence: [{ path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5, revision: "fixture-revision", contentHash: "fixture", source: "codegraph-fact" }] }],
  });
  assert.equal(result.review.valid, false);
  assert.match(result.review.explanationErrors.join(" "), /server\/checkpoint\.ts/);
});
