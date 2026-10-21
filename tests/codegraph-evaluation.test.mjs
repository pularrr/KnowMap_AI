import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { evaluateCodeGraphRuns, evaluationMarkdown } from "../scripts/lib/codegraph-evaluation.mjs";

const fixture = join(process.cwd(), "tests", "fixtures", "codegraph-evaluation");
const expectations = JSON.parse(readFileSync(join(fixture, "expectations.json"), "utf8"));

test("evaluation calculates reproducible hit, citation, context, timing and confirmation metrics", () => {
  const report = evaluateCodeGraphRuns(expectations, { runs: [
    { questionId: "entry-location", retrievedCitations: [{ path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5 }], answerCitations: [{ path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5 }], contextTokens: 300, indexing: { initialMs: 100 }, confirmation: "accepted" },
    { questionId: "call-chain", retrievedCitations: [{ path: "src/task-service.ts", symbol: "createTask", startLine: 3, endLine: 5 }, { path: "src/text.ts", symbol: "normalizeName", startLine: 1, endLine: 3 }], answerCitations: [{ path: "src/task-service.ts", symbol: "createTask", startLine: 3, endLine: 5 }, { path: "src/text.ts", symbol: "normalizeName", startLine: 1, endLine: 3 }], contextTokens: 500, indexing: { incrementalMs: 40 }, confirmation: "rejected", lifecycle: "recovered" },
  ] }, join(fixture, "sample-project"));
  assert.equal(report.passed, true);
  assert.equal(report.metrics.retrievalHitRate, 1);
  assert.equal(report.metrics.incorrectCitationRate, 0);
  assert.equal(report.metrics.averageContextTokens, 400);
  assert.equal(report.metrics.userConfirmationRate, 0.5);
  assert.match(evaluationMarkdown(report), /检索命中率/);
});

test("evaluation rejects a citation that cannot be located in the authorized fixture", () => {
  const report = evaluateCodeGraphRuns(expectations, { runs: [{ questionId: "entry-location", retrievedCitations: [{ path: "src/entry.ts", symbol: "startProject", startLine: 3, endLine: 5 }], answerCitations: [{ path: "src/entry.ts", symbol: "startProject", startLine: 99, endLine: 100 }], contextTokens: 100 }] }, join(fixture, "sample-project"));
  assert.equal(report.passed, false);
  assert.equal(report.metrics.incorrectCitationRate, 1);
});
