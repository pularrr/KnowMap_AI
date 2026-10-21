import type { CodeEntryLink } from "../../core/codegraph/schema";

const relationship = (query: string) => /调用|调用者|被调用|上游|下游|依赖|影响|测试|入口|callers?|callees?|dependenc/i.test(query);

export function buildAnchorRetrievalPlan(question: string, nodeName: string, links: readonly CodeEntryLink[]) {
  const selected = links.filter((link) => !link.stale)
    .sort((left, right) => Number(right.anchor?.tier === "primary") - Number(left.anchor?.tier === "primary") || Number(right.source === "user-confirmed") - Number(left.source === "user-confirmed"))
    .slice(0, 2);
  const implementationTerms = selected.flatMap((link) => [link.citation.symbol, link.citation.path, ...(link.anchor?.implementationTerms ?? [])].filter((value): value is string => Boolean(value)));
  const designAliases = selected.flatMap((link) => link.anchor?.designAliases ?? []);
  const covered = [...designAliases, ...implementationTerms].some((term) => term.length > 1 && question.toLowerCase().includes(term.toLowerCase()));
  return {
    directQuery: implementationTerms.join("\n"),
    fallbackQuery: `${nodeName}\n${[...designAliases, ...implementationTerms].slice(0, 6).join(" ")}\n${question}`,
    covered,
    needsRelation: relationship(question),
    selected,
  };
}
