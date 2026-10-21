export type ContextBlockKind = "systemPolicy" | "taskState" | "durableMemory" | "graphContext" | "retrievalEvidence" | "recentTail";

export type ContextBlock = {
  kind: ContextBlockKind;
  text: string;
  source: string;
  priority: number;
  version?: string;
};

export type ContextEnvelope = {
  blocks: Array<ContextBlock & { tokenEstimate: number; included: boolean; truncationReason?: string }>;
  outputReserve: number;
  inputBudget: number;
  inputTokens: number;
};

const estimateTokens = (text: string) => Math.ceil(text.length / 3.5);

/**
 * A deliberately small shared context budgeter. Callers provide already
 * authorized material; this module only orders, trims and records it. It is
 * not a second retrieval system and never turns a missing source into text.
 */
export function buildContextEnvelope(input: {
  blocks: readonly ContextBlock[];
  contextWindow?: number;
  outputReserve?: number;
}): ContextEnvelope {
  const outputReserve = Math.max(1_024, input.outputReserve ?? 5_000);
  const inputBudget = Math.max(1_024, (input.contextWindow ?? 32_000) - outputReserve);
  let remaining = inputBudget;
  const blocks = [...input.blocks]
    .filter((block) => block.text.trim())
    .sort((left, right) => right.priority - left.priority)
    .map((block) => {
      const tokenEstimate = estimateTokens(block.text);
      if (tokenEstimate <= remaining) {
        remaining -= tokenEstimate;
        return { ...block, tokenEstimate, included: true };
      }
      // A block is only partially retained when some room remains. Keep the
      // beginning because all callers put identity/provenance before payload.
      if (remaining >= 96) {
        const maxChars = Math.max(1, Math.floor(remaining * 3.5));
        const text = block.text.slice(0, maxChars);
        const used = estimateTokens(text);
        remaining -= used;
        return { ...block, text, tokenEstimate: used, included: true, truncationReason: "上下文预算不足，已缩短此区块。" };
      }
      return { ...block, tokenEstimate: 0, included: false, truncationReason: "上下文预算不足，未纳入此区块。" };
    });
  return { blocks, outputReserve, inputBudget, inputTokens: inputBudget - remaining };
}

export function renderContextEnvelope(envelope: ContextEnvelope): string {
  return envelope.blocks.filter((block) => block.included).map((block) =>
    `【${block.kind}｜${block.source}${block.version ? `｜${block.version}` : ""}】\n${block.text}`,
  ).join("\n\n");
}
