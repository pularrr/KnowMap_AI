import assert from "node:assert/strict";
import test from "node:test";
import { buildContextEnvelope, renderContextEnvelope } from "../server/agent/context-builder";

test("context builder preserves high priority evidence and fixed output reserve", () => {
  const envelope = buildContextEnvelope({ contextWindow: 6_000, outputReserve: 5_000, blocks: [
    { kind: "retrievalEvidence", source: "CodeGraph", priority: 80, text: "事实".repeat(2_000) },
    { kind: "durableMemory", source: "summary", priority: 30, text: "摘要".repeat(2_000) },
  ] });
  assert.equal(envelope.outputReserve, 5_000);
  assert.equal(envelope.blocks[0].included, true);
  assert.ok(envelope.blocks.some((block) => block.truncationReason));
  assert.match(renderContextEnvelope(envelope), /CodeGraph/);
});
