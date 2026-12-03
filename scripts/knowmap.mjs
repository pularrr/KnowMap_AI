#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { discoverKnowmap } from "../plugin/discovery.mjs";
import { withProjectModules } from "./lib/project-modules.mjs";

const read = path => JSON.parse(readFileSync(resolve(path), "utf8").replace(/^\uFEFF/, ""));
const write = (path, data) => { mkdirSync(dirname(resolve(path)), { recursive: true }); writeFileSync(resolve(path), JSON.stringify(data, null, 2), { encoding: "utf8", flag: "wx" }); };

export async function runKnowmap({ action, input, output }) {
  if (action === "discover") return discoverKnowmap();
  if (["design", "mvp", "full"].includes(action)) throw new Error("构建阶段禁止调用项目内已配置的 LLM Provider。请由宿主 LLM 按 plugin/SKILL.md 直接生成 JSON，再调用 validate-profile/validate；API Key 仅供生成应用交付后由用户配置。");
  if (!discoverKnowmap().inputSchema.properties.action.enum.includes(action)) throw new Error(`未知 action: ${action}`);
  if (!output) throw new Error("需要 --output");
  if (action !== "inject" && existsSync(resolve(output))) throw new Error("输出已存在；请指定新文件，避免覆盖检查点");
  const request = input ? read(input) : {};
  return withProjectModules(async load => {
    const { validateProfile } = await load("/server/profile/validate-profile.ts");
    if (action === "profile-example") {
      const { LIDAR_TECH_ROUTE_PROFILE } = await load("/plugin/examples/lidar-profile-example.ts");
      const profile = validateProfile(LIDAR_TECH_ROUTE_PROFILE); write(output, profile); return { output: resolve(output), profileId: profile.id };
    }
    if (action === "validate-profile") {
      const profile = validateProfile(request.profile ?? request); write(output, profile); return { valid: true, output: resolve(output) };
    }
    if (action === "sync-budget") {
      const { applyApprovedBudget, parseApprovedResearchBudget } = await load("/core/agent/research-budget-policy.ts");
      const profile = validateProfile(request.profile ?? request);
      const approvedBudget = parseApprovedResearchBudget(request.approvedBudget);
      const synchronized = validateProfile(applyApprovedBudget(profile, approvedBudget));
      write(output, synchronized); return { valid: true, output: resolve(output), profileId: synchronized.id, approvedBudget };
    }
    if (action === "plan") {
      const { applyApprovedBudget, parseApprovedResearchBudget } = await load("/core/agent/research-budget-policy.ts");
      const { createTopicQueue } = await load("/core/agent/topic-queue.ts");
      const { isTopologyLeaf } = await load("/core/knowledge/topology.ts");
      const profile = validateProfile(request.profile ?? request);
      const approvedBudget = parseApprovedResearchBudget(request.approvedBudget);
      const synchronized = validateProfile(applyApprovedBudget(profile, approvedBudget));
      const network = request.network;
      if (!network?.nodes?.length) throw new Error("plan 需要 network.nodes");
      const root = network.nodes.find((node) => node.id === synchronized.initialization.rootNode.id);
      if (!root) throw new Error("network 缺少 Profile 根节点");
      const state = createTopicQueue({ id: root.id, name: root.canonicalName, parentId: root.parentId || null, fact: root.shortFact, depth: 0 });
      write(output, { profile: synchronized, approvedBudget, queueState: state, topologyLeafIds: network.nodes.filter((node) => isTopologyLeaf(node.id, network.nodes)).map((node) => node.id) });
      return { valid: true, output: resolve(output), profileId: synchronized.id, approvedBudget };
    }
    if (action === "source-facts") {
      const { LocalCodeGraphAdapter, createRepository, validateRepositoryRoot, validateSourceTree } = await load("/server/codegraph/adapter.ts");
      if (typeof request.rootPath !== "string" || !isAbsolute(request.rootPath)) throw new Error("source-facts 需要用户授权的 rootPath。");
      if (request.sourceAccessConfirmed !== true) throw new Error("构建期必须先取得用户对该源码目录的明确授权。");
      const rootPath = await validateRepositoryRoot(request.rootPath, [request.rootPath]);
      await validateSourceTree(rootPath);
      const repository = createRepository(rootPath, false);
      repository.indexedAtBuild = true;
      repository.id = typeof request.repositoryId === "string" && request.repositoryId ? request.repositoryId : repository.id;
      if (typeof request.displayName === "string" && request.displayName.trim()) repository.displayName = request.displayName.trim();
      const adapter = new LocalCodeGraphAdapter();
      const indexed = await adapter.indexRepository(repository);
      repository.state = "ready"; repository.revision = indexed.revision; repository.updatedAt = new Date().toISOString();
      const files = await adapter.listFiles(repository);
      const projection = await adapter.projectFiles(repository, files, Number.isSafeInteger(request.maxSymbols) ? Math.max(1, Math.min(request.maxSymbols, 64)) : 40);
      const facts = { repository, files, projection };
      write(output, facts);
      return { output: resolve(output), repositoryId: repository.id, revision: repository.revision, files: files.length, symbols: projection.symbols.length, relations: projection.relations.length };
    }
    if (action === "host-explanation-brief") {
      const { createHostExplanationBrief } = await load("/server/codegraph/host-explanation.ts");
      if (!request.sourceFacts?.repository || !request.sourceFacts?.projection) throw new Error("host-explanation-brief 需要 source-facts.json 的完整内容。");
      const facts = request.sourceFacts;
      if (facts.repository.state !== "ready" || !facts.repository.revision) throw new Error("只能为已完成且带 revision 的 CodeGraph 事实包生成解释任务。");
      const brief = createHostExplanationBrief(facts.repository, facts.projection);
      if (!brief.targets.length) throw new Error("CodeGraph 事实包没有返回可解释的关键符号；不能继续生成只有目录和文件计数的源码解读应用。");
      write(output, { ...brief, requiredExplanationCount: brief.targets.length });
      return { output: resolve(output), requiredExplanationCount: brief.targets.length };
    }
    if (action === "merge-source-architecture") {
      const { mergeSourceArchitecture } = await load("/server/codegraph/build-architecture.ts");
      const profile = validateProfile(request.profile);
      if (!request.network || !request.sourceFacts) throw new Error("merge-source-architecture 需要 profile、network 和 sourceFacts。");
      if (request.sourceDecode?.enabled !== true) throw new Error("merge-source-architecture 只能用于已明确启用源码解读的构建请求；请设置 sourceDecode.enabled=true。");
      const sourceArchitecture = mergeSourceArchitecture({ profile, network: request.network, sourceFacts: request.sourceFacts, hostExplanations: request.hostExplanations, codeEntryLinks: request.codeEntryLinks });
      if (!sourceArchitecture.review.valid) throw new Error("源码架构合并未通过审查：" + [...sourceArchitecture.review.invariantErrors, ...sourceArchitecture.review.citationErrors, ...sourceArchitecture.review.explanationErrors, ...sourceArchitecture.review.validation.errors.map((item) => item.message)].join("；"));
      write(output, { phase: request.phase ?? "full", confirmedMvp: request.confirmedMvp, mvpConfirmation: request.mvpConfirmation, sourceDecode: request.sourceDecode, profile, network: request.network, sourceFacts: request.sourceFacts, sourceArchitecture });
      return { valid: true, output: resolve(output), totalNodes: sourceArchitecture.dataset.nodes.length, sourceNodes: sourceArchitecture.dataset.nodes.filter((node) => node.tags.includes("source-decode")).length, requiresUserConfirmation: true };
    }
    const { networkToDataset } = await load("/server/agent/network-dataset.ts");
    const { validateKnowledgeDataset } = await load("/core/knowledge/validation.ts");
    if (action === "validate" || action === "inject") {
      const full = request.phase === "full" || request.mode === "full";
      if (full && request.confirmedMvp !== true && request.mvpConfirmation?.confirmed !== true) {
        throw new Error("完整网络必须包含 confirmedMvp=true 或 mvpConfirmation.confirmed=true；请先完成并验收 MVP");
      }
      const { profileMatchesApprovedBudget, parseApprovedResearchBudget } = await load("/core/agent/research-budget-policy.ts");
      const profile = validateProfile(request.profile);
      if (full) {
        const approved = parseApprovedResearchBudget(request.mvpConfirmation?.approvedBudget);
        if (!profileMatchesApprovedBudget(profile, approved)) throw new Error("Profile 未同步 MVP 验收的 approvedBudget；先执行 sync-budget，再生成 full");
      }
      const sourceDecodeEnabled = request.sourceDecode?.enabled === true;
      if (sourceDecodeEnabled && !request.sourceArchitecture) throw new Error("已启用源码解读，但构建输入缺少 sourceArchitecture；必须先完成 source-facts、宿主解释和 merge-source-architecture。");
      const dataset = request.sourceArchitecture?.dataset ?? networkToDataset(request.network, profile);
      const report = validateKnowledgeDataset(dataset, { profile });
      if (request.sourceArchitecture && request.sourceArchitecture.review?.valid !== true) throw new Error("源码架构尚未通过合并审查。");
      if (sourceDecodeEnabled) {
        const explanationBlockCount = dataset.cards.flatMap((card) => card.blocks).filter((block) => block.title.startsWith("宿主解释：")).length;
        if (!explanationBlockCount) throw new Error("已启用源码解读，但合并结果没有宿主解释卡；拒绝交付只有源码定位事实的应用。");
      }
      if (action === "validate") { write(output, report); return report; }
      if (request.sourceArchitecture && request.sourceArchitectureConfirmed !== true) throw new Error("源码架构已合并，但尚未获得用户确认；请设置 sourceArchitectureConfirmed=true 后再 inject。");
      const app = resolve(output);
      const installedProfile = read(join(app, "profiles", "active.json"));
      if (JSON.stringify(installedProfile) !== JSON.stringify(profile)) throw new Error("产物 Profile 与审查输入不一致；请重新创建脚手架");
      const target = join(app, "data", "runtime", "knowledge-state.json");
      if (existsSync(target) || existsSync(target + ".bak")) throw new Error("运行时状态已存在；请在新产物中注入，或通过应用内审查写入");
      const { RuntimeKnowledgeRepository } = await load("/server/runtime/runtime-repository.ts");
      const repository = new RuntimeKnowledgeRepository(target, dataset);
      if (JSON.stringify(repository.snapshot()) !== JSON.stringify(dataset)) throw new Error("运行时数据往返验证失败");
      if (request.sourceArchitecture) {
        const codegraphTarget = join(app, "data", "runtime", "codegraph-state.json");
        writeFileSync(codegraphTarget, JSON.stringify({ repositories: request.sourceFacts?.repository ? [{ ...request.sourceFacts.repository, allowedToSendContext: false }] : [], nodes: [], links: request.sourceArchitecture.codeEntryLinks ?? [], runs: [], batches: [] }, null, 2), { encoding: "utf8", flag: "wx" });
      }
      return { output: target, totalNodes: dataset.nodes.length, warnings: report.warnings };
    }
    throw new Error(`未实现 action: ${action}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [action = "discover", ...args] = process.argv.slice(2);
  try {
    const options = { action };
    for (let i = 0; i < args.length; i += 2) {
      if (!["--input", "--output"].includes(args[i]) || !args[i + 1]) throw new Error("用法: knowmap.mjs <action> --input <file> --output <path>");
      options[args[i].slice(2)] = args[i + 1];
    }
    console.log(JSON.stringify(await runKnowmap(options), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
