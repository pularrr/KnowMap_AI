import { applyOperations } from "../../core/agent/graph-operations";
import { datasetToAgentGraph } from "../../core/knowledge/portable-bundle";
import type { KnowledgeDataset } from "../../core/knowledge/schema";
import type { CodeCitation, CodeEntryLink, RepositoryConnection } from "../../core/codegraph/schema";
import type { TaskProfile } from "../../plugin/contracts/task-profile";
import { networkToDataset, type KnowledgeNetwork } from "../agent/network-dataset";
import { validateKnowledgeDataset, type ValidationReport } from "../../core/knowledge/validation";
import { buildHostExplanationPatch, selectHostExplanationTargets, type HostExplanationTarget, type HostSourceExplanation } from "./host-explanation";
import { buildSourceDecodeBranchPatch, buildSourceProjectionPatch } from "./source-decode-branch";
import type { CodeGraphFile, CodeGraphProjection } from "./adapter";

export interface SourceArchitectureFacts {
  repository: RepositoryConnection;
  files: CodeGraphFile[];
  projection: CodeGraphProjection;
}

export interface SourceArchitectureInput {
  profile: TaskProfile;
  network: KnowledgeNetwork;
  sourceFacts: SourceArchitectureFacts;
  /** Host authored explanations are candidates until the caller records confirmation. */
  hostExplanations?: HostSourceExplanation[];
  codeEntryLinks?: CodeEntryLink[];
}

export interface SourceArchitectureReview {
  valid: boolean;
  validation: ValidationReport;
  invariantErrors: string[];
  citationErrors: string[];
  explanationErrors: string[];
  explanationTargets: HostExplanationTarget[];
  requiresUserConfirmation: true;
}

export interface SourceArchitectureMergeResult {
  dataset: KnowledgeDataset;
  codeEntryLinks: CodeEntryLink[];
  review: SourceArchitectureReview;
}

const clone = <T>(value: T): T => structuredClone(value);
const isSource = (item: { tags?: readonly string[] }) => item.tags?.includes("source-decode") === true;

function apply(dataset: KnowledgeDataset, patch: ReturnType<typeof buildSourceDecodeBranchPatch> | ReturnType<typeof buildSourceProjectionPatch> | ReturnType<typeof buildHostExplanationPatch>) {
  if (!patch) return dataset;
  // agentGraphToDataset validates against the active application Profile, which
  // is wrong during a generic build. The completed merged dataset is validated
  // below against the explicit build Profile instead.
  const projected = applyOperations({ ...datasetToAgentGraph(dataset), revision: dataset.revision }, patch.operations, dataset.revision + 1);
  return {
    revision: projected.revision, domains: structuredClone(projected.domains ?? []), nodes: structuredClone(projected.nodes), cards: structuredClone(projected.cards), formulas: structuredClone(projected.formulas ?? []), edges: structuredClone(projected.edges),
    history: structuredClone(projected.history ?? []), evidence: structuredClone(projected.evidence ?? []), assets: structuredClone(projected.assets ?? []), sources: structuredClone(projected.sources ?? []), claims: structuredClone(projected.claims ?? []),
  } as KnowledgeDataset;
}

function same(value: unknown, expected: unknown) { return JSON.stringify(value) === JSON.stringify(expected); }

/** Ensures source integration is additive: original records cannot be silently edited. */
export function assertOriginalGraphInvariant(before: KnowledgeDataset, after: KnowledgeDataset): string[] {
  const errors: string[] = [];
  if (!same(after.nodes.filter((node) => !isSource(node)), before.nodes)) errors.push("原知识节点被修改、删除或重排。");
  const originalIds = new Set(before.nodes.map((node) => node.id));
  if (!same(after.cards.filter((card) => originalIds.has(card.nodeId)), before.cards)) errors.push("原知识卡片被修改或删除。");
  if (!same(after.edges.filter((edge) => originalIds.has(edge.sourceId) && originalIds.has(edge.targetId)), before.edges)) errors.push("原知识关系被修改或删除。");
  if (!same(after.evidence ?? [], before.evidence ?? [])) errors.push("原知识证据被修改或删除。");
  const originalHistory = before.history ?? [];
  if (!same((after.history ?? []).slice(0, originalHistory.length), originalHistory)) errors.push("原知识历史被修改或删除。");
  return errors;
}

function citationKey(item: Pick<CodeCitation, "path" | "startLine" | "endLine" | "revision">) {
  return `${item.path}:${item.startLine}:${item.endLine}:${item.revision}`;
}

function citationErrors(facts: SourceArchitectureFacts, explanations: readonly HostSourceExplanation[], links: readonly CodeEntryLink[]): string[] {
  const known = new Set<string>();
  for (const symbol of facts.projection.symbols) known.add(citationKey({ path: symbol.path, startLine: symbol.startLine, endLine: symbol.endLine, revision: facts.repository.revision ?? "working-tree" }));
  const errors: string[] = [];
  for (const explanation of explanations) {
    if (!explanation.evidence.length) errors.push(`宿主解释 ${explanation.sourceNodeId} 缺少源码引文。`);
    for (const citation of explanation.evidence) if (!known.has(citationKey(citation))) errors.push(`宿主解释 ${explanation.sourceNodeId} 引用了未在事实包中的 ${citation.path}:${citation.startLine}。`);
  }
  for (const link of links) if (!known.has(citationKey(link.citation))) errors.push(`关联实现 ${link.knowledgeNodeId} 引用了未在事实包中的 ${link.citation.path}:${link.citation.startLine}。`);
  return errors;
}

function explanationErrors(dataset: KnowledgeDataset, targets: readonly HostExplanationTarget[], explanations: readonly HostSourceExplanation[]): string[] {
  if (!targets.length) return ["CodeGraph 事实包未返回可解释的关键符号；不能交付只有目录和文件计数的源码解读应用。请修复索引或扩大源码事实包后重试。"];
  const byId = new Map(dataset.nodes.map((node) => [node.id, node]));
  return targets.flatMap((target) => {
    const covered = explanations.some((explanation) => {
      const node = explanation.sourceNodeId ? byId.get(explanation.sourceNodeId) : undefined;
      return Boolean(node
        && node.canonicalName === target.symbol
        && node.shortFact.includes(target.path)
        && node.shortFact.includes(`第 ${target.startLine}–${target.endLine} 行`));
    });
    return covered ? [] : [`缺少关键源码解释：${target.path}:${target.startLine} ${target.symbol}（${target.role}）。`];
  });
}

/** Build-time merger. It deliberately receives facts and host output as data;
 * it never invokes the generated application's configured LLM provider. */
export function mergeSourceArchitecture(input: SourceArchitectureInput): SourceArchitectureMergeResult {
  const original = networkToDataset(input.network, input.profile);
  const facts = input.sourceFacts;
  if (facts.repository.state !== "ready") throw new Error("只有完成索引的 CodeGraph 事实包可以并入完整架构图谱。");
  if (!facts.repository.revision) throw new Error("CodeGraph 事实包缺少 revision，不能作为可核验构建输入。");
  let merged = apply(original, buildSourceDecodeBranchPatch(original, facts.repository, facts.files));
  merged = apply(merged, buildSourceProjectionPatch(merged, facts.repository, facts.projection));
  const explanations = (input.hostExplanations ?? []).map((explanation) => {
    if (explanation.sourceNodeId) return explanation;
    const target = merged.nodes.find((node) => node.tags.includes("source-decode")
      && (explanation.sourceSymbol ? node.canonicalName === explanation.sourceSymbol : true)
      && (explanation.sourcePath ? node.shortFact.includes(explanation.sourcePath) : false));
    if (!target) throw new Error("宿主解释未能定位到源码节点：" + (explanation.sourcePath ?? "未知路径"));
    return { ...explanation, sourceNodeId: target.id };
  });
  for (const explanation of explanations) merged = apply(merged, buildHostExplanationPatch(merged, facts.repository, explanation));
  const links = clone(input.codeEntryLinks ?? []);
  const targets = selectHostExplanationTargets(facts.projection.symbols);
  const invariants = assertOriginalGraphInvariant(original, merged);
  const citations = citationErrors(facts, explanations, links);
  const explanationCoverage = explanationErrors(merged, targets, explanations);
  const validation = validateKnowledgeDataset(merged, { profile: input.profile });
  return { dataset: merged, codeEntryLinks: links, review: { valid: validation.valid && !invariants.length && !citations.length && !explanationCoverage.length, validation, invariantErrors: invariants, citationErrors: citations, explanationErrors: explanationCoverage, explanationTargets: targets, requiresUserConfirmation: true } };
}
