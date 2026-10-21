import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const percentile = (values, p) => {
  if (!values.length) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.min(ordered.length - 1, Math.max(0, Math.ceil(ordered.length * p) - 1))];
};

const sameCitation = (left, right) => left.path === right.path && (!right.symbol || left.symbol === right.symbol)
  && left.startLine <= right.endLine && left.endLine >= right.startLine;

function citationExists(citation, sourceRoot) {
  const target = resolve(sourceRoot, citation.path);
  if (!target.startsWith(resolve(sourceRoot)) || !existsSync(target)) return false;
  const lines = readFileSync(target, "utf8").split(/\r?\n/);
  if (!Number.isInteger(citation.startLine) || !Number.isInteger(citation.endLine) || citation.startLine < 1 || citation.endLine < citation.startLine || citation.endLine > lines.length) return false;
  return !citation.symbol || lines.slice(citation.startLine - 1, citation.endLine).join("\n").includes(citation.symbol);
}

/** Evaluates recorded CodeGraph/LLM runs against a reviewed fixture contract.
 * It does not judge prose quality; it verifies retrieval targets, citations,
 * token envelopes, timings and explicit user decisions. */
export function evaluateCodeGraphRuns(expectations, runLog, sourceRoot) {
  const byId = new Map(expectations.questions.map((question) => [question.id, question]));
  const runs = runLog.runs ?? [];
  const evaluated = runs.filter((run) => byId.has(run.questionId));
  const hits = evaluated.filter((run) => {
    const required = byId.get(run.questionId).requiredCitations;
    return required.every((citation) => (run.retrievedCitations ?? []).some((actual) => sameCitation(actual, citation)));
  }).length;
  const allAnswerCitations = evaluated.flatMap((run) => run.answerCitations ?? []);
  const invalidCitations = allAnswerCitations.filter((citation) => !citationExists(citation, sourceRoot));
  const contextTokens = evaluated.map((run) => Number(run.contextTokens) || 0);
  const initialIndexMs = runs.map((run) => Number(run.indexing?.initialMs)).filter(Number.isFinite);
  const incrementalIndexMs = runs.map((run) => Number(run.indexing?.incrementalMs)).filter(Number.isFinite);
  const decisions = runs.map((run) => run.confirmation).filter((decision) => decision === "accepted" || decision === "rejected");
  const cancelled = runs.filter((run) => run.lifecycle === "cancelled").length;
  const recovered = runs.filter((run) => run.lifecycle === "recovered").length;
  const metrics = {
    evaluatedQuestions: evaluated.length,
    retrievalHitRate: evaluated.length ? hits / evaluated.length : 0,
    incorrectCitationRate: allAnswerCitations.length ? invalidCitations.length / allAnswerCitations.length : 0,
    averageContextTokens: contextTokens.length ? Math.round(contextTokens.reduce((sum, value) => sum + value, 0) / contextTokens.length) : 0,
    p95ContextTokens: percentile(contextTokens, 0.95),
    averageInitialIndexMs: initialIndexMs.length ? Math.round(initialIndexMs.reduce((sum, value) => sum + value, 0) / initialIndexMs.length) : undefined,
    averageIncrementalIndexMs: incrementalIndexMs.length ? Math.round(incrementalIndexMs.reduce((sum, value) => sum + value, 0) / incrementalIndexMs.length) : undefined,
    userConfirmationRate: decisions.length ? decisions.filter((value) => value === "accepted").length / decisions.length : undefined,
    cancelledRuns: cancelled,
    recoveredRuns: recovered,
  };
  const threshold = expectations.thresholds ?? {};
  const failures = [
    metrics.evaluatedQuestions === 0 ? "没有可评测的问答运行记录。" : undefined,
    threshold.retrievalHitRate !== undefined && metrics.retrievalHitRate < threshold.retrievalHitRate ? "检索命中率低于阈值。" : undefined,
    threshold.incorrectCitationRate !== undefined && metrics.incorrectCitationRate > threshold.incorrectCitationRate ? "错误引用率高于阈值。" : undefined,
    threshold.maxAverageContextTokens !== undefined && metrics.averageContextTokens > threshold.maxAverageContextTokens ? "平均上下文 token 超预算。" : undefined,
    threshold.maxP95ContextTokens !== undefined && metrics.p95ContextTokens > threshold.maxP95ContextTokens ? "P95 上下文 token 超预算。" : undefined,
  ].filter(Boolean);
  return { passed: failures.length === 0, metrics, failures, invalidCitations, sourceRoot };
}

export function evaluationMarkdown(result) {
  const m = result.metrics;
  const ending = result.failures.length ? ["## 未通过项", ...result.failures.map((item) => `- ${item}`)] : ["所有预设阈值均已通过。"];
  return ["# CodeGraph 验收报告", "", `结果：${result.passed ? "通过" : "未通过"}`, "", "| 指标 | 值 |", "| --- | ---: |", `| 检索命中率 | ${(m.retrievalHitRate * 100).toFixed(1)}% |`, `| 错误引用率 | ${(m.incorrectCitationRate * 100).toFixed(1)}% |`, `| 平均上下文 token | ${m.averageContextTokens} |`, `| P95 上下文 token | ${m.p95ContextTokens} |`, `| 首次索引平均耗时 | ${m.averageInitialIndexMs ?? "无数据"} ms |`, `| 增量索引平均耗时 | ${m.averageIncrementalIndexMs ?? "无数据"} ms |`, `| 用户确认率 | ${m.userConfirmationRate === undefined ? "无数据" : (m.userConfirmationRate * 100).toFixed(1) + "%"} |`, `| 取消/恢复 | ${m.cancelledRuns}/${m.recoveredRuns} |`, "", ...ending].join("\n");
}
