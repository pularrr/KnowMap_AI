import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const vite = await createServer({ appType: "custom", configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
const { buildSourceDecodeBranchPatch } = await vite.ssrLoadModule("/server/codegraph/source-decode-branch.ts");
const { applyOperations } = await vite.ssrLoadModule("/core/agent/graph-operations.ts");
const { datasetToAgentGraph, agentGraphToDataset } = await vite.ssrLoadModule("/core/knowledge/portable-bundle.ts");
const { expandedKnowledgeDataset } = await vite.ssrLoadModule("/data/knowledge/initial-dataset.ts");
const { validateRepositoryRoot, validateSourceTree } = await vite.ssrLoadModule("/server/codegraph/adapter.ts");
const { readJsonResponse } = await vite.ssrLoadModule("/core/http/json-response.ts");

test.after(async () => vite.close());

test("source decode adds only a dedicated root child branch and preserves original graph records", () => {
  const before = structuredClone(expandedKnowledgeDataset);
  const repository = { id: "repo-1", rootPath: "C:/workspace/demo", displayName: "demo", allowedToSendContext: true, excludePatterns: [], state: "ready", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", revision: "abc1234" };
  const patch = buildSourceDecodeBranchPatch(before, repository, [{ path: "src/worker.ts", language: "typescript", nodeCount: 3, size: 123 }]);
  const result = agentGraphToDataset(applyOperations({ ...datasetToAgentGraph(before), revision: before.revision }, patch.operations, before.revision + 1));
  assert.equal(result.nodes.find((node) => node.id === "source-decode-repo-1")?.primaryParentId, before.nodes.find((node) => node.primaryParentId === null)?.id);
  assert.ok(result.nodes.some((node) => node.tags.includes("source-decode") && node.canonicalName === "worker.ts"));
  assert.deepEqual(result.nodes.filter((node) => !node.tags.includes("source-decode")), before.nodes);
});

test("a stage needs an explicit allowlist and cannot access sibling directories", async () => {
  const temp = await mkdtemp(join(tmpdir(), "knowmap-codegraph-root-"));
  const source = join(temp, "user-selected-project");
  const elsewhere = join(temp, "not-authorized");
  try {
    await Promise.all([mkdir(source), mkdir(elsewhere)]);
    await assert.rejects(() => validateRepositoryRoot(source, []), /未配置/);
    await assert.rejects(() => validateRepositoryRoot(source, [elsewhere]), /授权的源码范围/);
    assert.equal(await validateRepositoryRoot(source, [source]), await realpath(source));
    const file = join(temp, "not-a-directory.ts");
    await writeFile(file, "export {};", "utf8");
    await assert.rejects(() => validateRepositoryRoot(file, [temp]), /必须是目录/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("HTML API errors become actionable source-service errors instead of JSON syntax errors", async () => {
  await assert.rejects(
    () => readJsonResponse(new Response("<!DOCTYPE html><title>Not Found</title>", { status: 404, headers: { "content-type": "text/html" } }), "源码服务"),
    /源码服务返回了 HTML 响应（HTTP 404）/
  );
});

test("source preflight rejects directory links escaping an authorized root", async () => {
  const temp = await mkdtemp(join(tmpdir(), "knowmap-codegraph-link-"));
  const source = join(temp, "source");
  const outside = join(temp, "outside");
  try {
    await Promise.all([mkdir(source), mkdir(outside)]);
    await writeFile(join(source, "inside.ts"), "export {};", "utf8");
    await validateSourceTree(source);
    await symlink(outside, join(source, "external"), "junction");
    await assert.rejects(() => validateSourceTree(source), /越界或失效的符号链接/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
