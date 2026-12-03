import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import type { CodeCitation, CodeGraphIndexState, CodeGraphRelation, CodeGraphSymbol, RepositoryConnection } from "../../core/codegraph/schema";

const DEFAULT_EXCLUDES = [".git/**", ".env*", "**/*.pem", "**/*.key", "node_modules/**", "dist/**", "build/**", "coverage/**"];

export class CodeGraphUnavailableError extends Error {}
export class RepositoryAccessError extends Error {}

export type CodeContextSnippet = { citation: CodeCitation; content: string };
export type CodeContextBundle = { answer: string; citations: CodeCitation[]; snippets: CodeContextSnippet[]; limitations: string[] };
export type CodeGraphFile = { path: string; language: string; nodeCount: number; size: number };
export type CodeGraphProjection = { symbols: CodeGraphSymbol[]; relations: CodeGraphRelation[]; snippets?: CodeContextSnippet[]; limitations: string[] };

export interface CodeGraphAdapter {
  indexRepository(connection: RepositoryConnection, signal?: AbortSignal): Promise<{ revision?: string }>;
  syncRepository(connection: RepositoryConnection, signal?: AbortSignal): Promise<{ revision?: string }>;
  getRepositoryStatus(connection: RepositoryConnection): Promise<{ state: CodeGraphIndexState; revision?: string }>;
  getRelatedContext(connection: RepositoryConnection, question: string, signal?: AbortSignal, maxNodes?: number): Promise<CodeContextBundle>;
  listFiles(connection: RepositoryConnection, signal?: AbortSignal): Promise<CodeGraphFile[]>;
  projectFiles(connection: RepositoryConnection, files: readonly CodeGraphFile[], maxSymbols: number, signal?: AbortSignal): Promise<CodeGraphProjection>;
}

const requireFromApp = createRequire(join(process.cwd(), "package.json"));

function commandSpec(): { executable: string; prefixArgs: string[] } {
  if (process.env.CODEGRAPH_COMMAND?.trim()) return { executable: process.env.CODEGRAPH_COMMAND.trim(), prefixArgs: [] };
  try {
    return { executable: process.execPath, prefixArgs: [join(dirname(requireFromApp.resolve("@colbymchenry/codegraph/package.json")), "npm-shim.js")] };
  } catch (error) {
    throw new CodeGraphUnavailableError("CodeGraph 未安装。请在 KnowMap 应用目录运行 npm ci。", { cause: error });
  }
}

async function runCli(args: string[], cwd: string, signal?: AbortSignal): Promise<string> {
  if (args[0] !== "init" && !existsSync(join(cwd, ".codegraph", "codegraph.db"))) {
    throw new CodeGraphUnavailableError("当前目录没有独立的 CodeGraph 索引，请先在该目录建立索引。");
  }
  return new Promise((resolveResult, reject) => {
    const spec = commandSpec();
    const child = spawn(spec.executable, [...spec.prefixArgs, ...args], { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CODEGRAPH_TELEMETRY: "0", CODEGRAPH_NO_DAEMON: "1", GIT_CEILING_DIRECTORIES: dirname(cwd) } });
    let stdout = "", stderr = "", settled = false;
    const indexing = ["init", "index", "sync"].includes(args[0]);
    const configuredTimeout = Number(process.env.CODEGRAPH_COMMAND_TIMEOUT_MS);
    const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? Math.max(1_000, configuredTimeout) : indexing ? 120_000 : 15_000;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    };
    const timeout = setTimeout(() => {
      child.kill();
      finish(() => reject(new Error(`CodeGraph 命令超时（${timeoutMs}ms）：${args[0]}。本批将保留已有事实，并记录未完成范围。`)));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => finish(() => reject(new CodeGraphUnavailableError(`CodeGraph 不可用：${error.message}`))));
    child.once("close", (code) => finish(() => code === 0 ? resolveResult(stdout) : reject(new Error(`CodeGraph 命令失败（${code ?? "unknown"}）：${stderr || stdout}`))));
    signal?.addEventListener("abort", () => { child.kill(); finish(() => reject(new Error("CodeGraph 操作已取消。"))); }, { once: true });
  });
}

function runProgram(program: string, args: string[], cwd: string): Promise<string | undefined> {
  return new Promise((resolveResult) => {
    const child = spawn(program, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let stdout = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.once("error", () => resolveResult(undefined));
    child.once("close", (code) => resolveResult(code === 0 ? stdout.trim() || undefined : undefined));
  });
}

function revisionFrom(text: string) {
  const match = text.match(/(?:revision|commit|HEAD)\s*[:=]\s*([0-9a-f]{7,64})/i);
  return match?.[1];
}

async function repositoryRevision(rootPath: string) {
  if (!existsSync(join(rootPath, ".git"))) return "working-tree";
  return await runProgram("git", ["rev-parse", "HEAD"], rootPath) ?? "working-tree";
}

type ContextJson = {
  summary?: unknown;
  codeBlocks?: Array<{ filePath?: unknown; startLine?: unknown; endLine?: unknown; content?: unknown; nodeName?: unknown }>;
};

type CliSymbol = {
  id?: unknown; name?: unknown; kind?: unknown; filePath?: unknown; startLine?: unknown; endLine?: unknown;
  signature?: unknown; isExported?: unknown; isAsync?: unknown;
};

function asSymbol(value: CliSymbol): CodeGraphSymbol | undefined {
  if (typeof value.id !== "string" || typeof value.name !== "string" || typeof value.kind !== "string" || typeof value.filePath !== "string"
    || typeof value.startLine !== "number") return undefined;
  return {
    id: value.id, name: value.name, kind: value.kind, path: value.filePath.replaceAll("\\", "/"),
    startLine: value.startLine, endLine: typeof value.endLine === "number" ? value.endLine : value.startLine,
    ...(typeof value.signature === "string" && value.signature ? { signature: value.signature } : {}),
    ...(typeof value.isExported === "boolean" ? { exported: value.isExported } : {}),
    ...(typeof value.isAsync === "boolean" ? { asynchronous: value.isAsync } : {}),
  };
}

function asRelationTarget(value: unknown): CodeGraphSymbol | undefined {
  if (!value || typeof value !== "object") return undefined;
  const item = value as Record<string, unknown>;
  if (typeof item.name !== "string" || typeof item.kind !== "string" || typeof item.filePath !== "string" || typeof item.startLine !== "number") return undefined;
  return { id: `resolved:${item.filePath}:${item.name}:${item.startLine}`, name: item.name, kind: item.kind, path: item.filePath.replaceAll("\\", "/"), startLine: item.startLine, endLine: item.startLine };
}

function parseSymbolSearch(raw: string): CodeGraphSymbol[] {
  try {
    const values = JSON.parse(raw) as Array<{ node?: CliSymbol }>;
    return values.flatMap((value) => value.node ? [asSymbol(value.node)].filter((item): item is CodeGraphSymbol => Boolean(item)) : []);
  } catch { return []; }
}

function parseRelationResult(raw: string, key: "callers" | "callees" | "affected"): CodeGraphSymbol[] {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return Array.isArray(value[key]) ? value[key].flatMap((item) => [asRelationTarget(item)].filter((candidate): candidate is CodeGraphSymbol => Boolean(candidate))) : [];
  } catch { return []; }
}

function parseFileOutline(raw: string, path: string): CodeGraphSymbol[] {
  const symbols: CodeGraphSymbol[] = [];
  // The symbols-only file outline is compact text. It is used only to find
  // the canonical JSON symbol record in the next query.
  const pattern = /^- \`([^\`]+)\` \(([^)]+)\)(?:\s+(.+?))?\s+—\s+:(\d+)$/gm;
  for (const match of raw.matchAll(pattern)) {
    const [, name, kind, signature, start] = match;
    if (!["function", "method", "class", "interface"].includes(kind)) continue;
    symbols.push({
      id: "outline:" + path + ":" + name + ":" + start, name, kind, path, startLine: Number(start), endLine: Number(start),
      ...(signature?.trim() ? { signature: signature.trim() } : {}),
    });
  }
  return symbols;
}

function parseContextJson(raw: string, revision: string): CodeContextBundle {
  let parsed: ContextJson;
  try { parsed = JSON.parse(raw) as ContextJson; }
  catch { throw new Error("CodeGraph context 未返回 JSON；请确认已安装 colbymchenry/codegraph 1.6.0 或更高版本。"); }
  const blocks = (parsed.codeBlocks ?? []).flatMap((block) => typeof block.filePath === "string"
    && typeof block.startLine === "number" && typeof block.endLine === "number" && typeof block.content === "string"
    ? [{ path: block.filePath, startLine: block.startLine, endLine: block.endLine, ...(typeof block.nodeName === "string" ? { symbol: block.nodeName } : {}), revision, contentHash: createHash("sha256").update(block.content).digest("hex"), source: "codegraph-fact" as const, content: block.content }]
    : []);
  const citations = blocks.map(({ content: _content, ...citation }) => citation);
  const text = [
    typeof parsed.summary === "string" ? parsed.summary : "",
    ...blocks.map((block) => `\n\n【${block.path}:${block.startLine}-${block.endLine}${block.symbol ? ` · ${block.symbol}` : ""}】\n\`\`\`\n${block.content}\n\`\`\``),
  ].filter(Boolean).join("\n");
  return { answer: text, citations, snippets: blocks.map(({ content, ...citation }) => ({ citation, content })), limitations: citations.length ? [] : ["CodeGraph 未返回可核验代码块，本轮不会将源码作为事实证据。"] };
}

/** Architecture construction favours the orchestration and persistence path,
 * rather than mechanically picking files with the most symbols. */
function architecturePriority(path: string): number {
  if (/^scripts\/(knowmap|create-app)\./.test(path)) return 0;
  if (/^server\/codegraph\//.test(path)) return 1;
  if (/^(server|core)\/agent\//.test(path)) return 2;
  if (/^(server\/runtime|server\/knowledge|core\/knowledge)\//.test(path)) return 3;
  if (/^(server\/llm|server\/config)\//.test(path)) return 4;
  if (/^features\/knowledge-graph\//.test(path)) return 5;
  if (/^app\/(?:api|page|layout)/.test(path)) return 6;
  if (/(?:test|spec)\./.test(path)) return 8;
  return 7;
}

/** The external executable is isolated here: no route, UI or knowledge agent
 * invokes CodeGraph directly. P4-0 uses its documented local-command mode. */
export class LocalCodeGraphAdapter implements CodeGraphAdapter {
  async indexRepository(connection: RepositoryConnection, signal?: AbortSignal) {
    const indexExists = existsSync(join(connection.rootPath, ".codegraph", "codegraph.db"));
    const args = indexExists ? ["index"] : ["init", "--yes", "--local-only"];
    await runCli(args, connection.rootPath, signal);
    return { revision: await repositoryRevision(connection.rootPath) };
  }

  async syncRepository(connection: RepositoryConnection, signal?: AbortSignal) {
    await runCli(["sync"], connection.rootPath, signal);
    return { revision: await repositoryRevision(connection.rootPath) };
  }

  async getRepositoryStatus(connection: RepositoryConnection) {
    try {
      const result = await runCli(["status"], connection.rootPath);
      return { state: (/up to date|ready|indexed|healthy/i.test(result) ? "ready" : "stale") as CodeGraphIndexState, revision: revisionFrom(result) ?? await repositoryRevision(connection.rootPath) };
    } catch (error) {
      if (error instanceof CodeGraphUnavailableError) return { state: "failed" as const };
      throw error;
    }
  }

  async getRelatedContext(connection: RepositoryConnection, question: string, signal?: AbortSignal, maxNodes = 10): Promise<CodeContextBundle> {
    const boundedMaxNodes = Math.max(1, Math.min(10, Math.floor(maxNodes)));
    const answer = await runCli(["context", "--format", "json", "--max-nodes", String(boundedMaxNodes), question], connection.rootPath, signal);
    return parseContextJson(answer, await repositoryRevision(connection.rootPath));
  }

  async listFiles(connection: RepositoryConnection, signal?: AbortSignal): Promise<CodeGraphFile[]> {
    const output = await runCli(["files", "--format", "flat", "--json"], connection.rootPath, signal);
    try {
      const values = JSON.parse(output) as Array<Partial<CodeGraphFile>>;
      return values.flatMap((value) => typeof value.path === "string"
        ? [{ path: value.path.replaceAll("\\", "/"), language: typeof value.language === "string" ? value.language : "text", nodeCount: typeof value.nodeCount === "number" && Number.isSafeInteger(value.nodeCount) ? value.nodeCount : 0, size: typeof value.size === "number" && Number.isSafeInteger(value.size) ? value.size : 0 }]
        : []);
    } catch {
      throw new Error("CodeGraph files 未返回 JSON，无法构建源码解读导航分支。");
    }
  }

  /**
   * Projects only a small, high-value part of the external graph. This is
   * deliberately not a database dump: CLI relations are facts, while their
   * architectural meaning remains available for the host explanation stage.
   */
  async projectFiles(connection: RepositoryConnection, files: readonly CodeGraphFile[], maxSymbols: number, signal?: AbortSignal): Promise<CodeGraphProjection> {
    const selected = files
      .slice()
      .sort((left, right) => architecturePriority(left.path) - architecturePriority(right.path) || right.nodeCount - left.nodeCount || left.path.localeCompare(right.path))
      .slice(0, maxSymbols);
    const limitations: string[] = [];
    const symbols: CodeGraphSymbol[] = [];
    const outlines: CodeGraphSymbol[][] = [];
    for (const file of selected) {
      try {
        const outline = await runCli(["node", "--file", file.path, "--symbols-only"], connection.rootPath, signal);
        const candidates = parseFileOutline(outline, file.path);
        if (candidates.length) outlines.push(candidates);
      } catch (error) {
        if (signal?.aborted) throw error;
        limitations.push(`${file.path} 的符号提纲未完成：${error instanceof Error ? error.message : "未知错误"}`);
      }
    }
    const depth = Math.max(0, ...outlines.map((outline) => outline.length));
    for (let position = 0; position < depth && symbols.length < maxSymbols; position++) {
      for (const outline of outlines) {
        const shallow = outline[position];
        if (!shallow) continue;
        let canonical: CodeGraphSymbol | undefined;
        try {
          const raw = await runCli(["query", "--json", "--limit", "12", shallow.name], connection.rootPath, signal);
          canonical = parseSymbolSearch(raw).find((candidate) => candidate.path === shallow.path && candidate.name === shallow.name && candidate.startLine === shallow.startLine);
        } catch (error) {
          if (signal?.aborted) throw error;
          limitations.push(`${shallow.path}:${shallow.startLine} 的完整符号属性未完成，已使用文件提纲事实。`);
        }
        symbols.push(canonical ?? shallow);
        if (symbols.length >= maxSymbols) break;
      }
    }
    const unique = [...new Map(symbols
      .sort((a, b) => Number(Boolean(b.exported)) - Number(Boolean(a.exported)) || a.path.localeCompare(b.path) || a.startLine - b.startLine)
      .map((symbol) => [symbol.id, symbol] as const)).values()]
      .slice(0, Math.max(1, maxSymbols));
    const relations: CodeGraphRelation[] = [];
    const snippets: CodeContextSnippet[] = [];
    for (const symbol of unique) {
      if (!["function", "method"].includes(symbol.kind)) {
        limitations.push(symbol.path + ":" + symbol.startLine + " 的 " + symbol.name + " 是 " + symbol.kind + "，当前只对可执行符号投影调用和影响关系。");
        continue;
      }
      // The CLI relation commands resolve by name. Route exports such as GET
      // and POST are intentionally duplicated throughout a Next.js project;
      // projecting those matches as facts would manufacture false edges.
      if (new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "main", "run", "init", "close", "get", "set", "status"]).has(symbol.name)) {
        limitations.push(symbol.path + ":" + symbol.startLine + " 的 " + symbol.name + " 为通用名称，已跳过名称式关系投影；需由更精确的 CodeGraph 标识符接口支持后再补充。");
        continue;
      }
      let callers = "", callees = "", affected = "";
      try {
        [callers, callees, affected] = await Promise.all([
          runCli(["callers", "--json", "--limit", "12", symbol.name], connection.rootPath, signal),
          runCli(["callees", "--json", "--limit", "12", symbol.name], connection.rootPath, signal),
          runCli(["impact", "--json", "--depth", "2", symbol.name], connection.rootPath, signal),
        ]);
      } catch (error) { limitations.push(`${symbol.path}:${symbol.startLine} 的调用/影响查询未完成；不会凭空生成关系。`); }
      const ambiguity = "当前 CLI 按符号名查询；同名符号可能需要在宿主解释时结合文件路径核验。";
      for (const target of parseRelationResult(callers, "callers")) relations.push({ kind: "CALLED_BY", from: symbol, to: target, limitation: ambiguity });
      for (const target of parseRelationResult(callees, "callees")) relations.push({ kind: "CALLS", from: symbol, to: target, limitation: ambiguity });
      for (const target of parseRelationResult(affected, "affected")) {
        if (target.id !== symbol.id && !(target.path === symbol.path && target.startLine === symbol.startLine)) relations.push({ kind: "AFFECTS", from: symbol, to: target, limitation: ambiguity });
      }
      if (snippets.length < 8) {
        try {
          const context = await this.getRelatedContext(connection, `${symbol.name} ${symbol.path}`, signal);
          const matching = context.snippets.find((snippet) => snippet.citation.path === symbol.path && snippet.citation.startLine <= symbol.startLine && snippet.citation.endLine >= symbol.startLine) ?? context.snippets[0];
          if (matching) snippets.push(matching);
        } catch (error) { limitations.push(`${symbol.path}:${symbol.startLine} 的局部源码片段未完成；可稍后重新投影。`); }
      }
    }
    if (!unique.length) limitations.push("本批文件未从 CodeGraph 检索到可投影的函数、方法、类或接口。");
    return { symbols: unique, relations, snippets, limitations };
  }
}

const containsPath = (root: string, candidate: string) =>
  candidate === root || candidate.startsWith(root.endsWith(sep) ? root : root + sep);

/** CodeGraph follows links when scanning. Reject escaping links before it sees the tree. */
export async function validateSourceTree(root: string): Promise<void> {
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop()!;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.name === ".git" && !entry.isDirectory()) {
        throw new RepositoryAccessError("源码范围内含外置 Git 元数据，请导入独立检出的目录。");
      }
      if (entry.isSymbolicLink()) {
        const target = await realpath(path).catch(() => undefined);
        if (!target || !containsPath(root, target)) {
          throw new RepositoryAccessError("源码目录含越界或失效的符号链接，请移除后重试。");
        }
      } else if (entry.isDirectory()) {
        pending.push(path);
      }
    }
  }
}

export async function validateRepositoryRoot(input: string, allowedRoots: readonly string[]): Promise<string> {
  if (!allowedRoots.length) throw new RepositoryAccessError("当前阶段未配置允许访问的源码目录。");
  if (!isAbsolute(input) || !existsSync(input)) throw new RepositoryAccessError("仓库目录不存在。");
  const root = await realpath(input);
  if (!(await stat(root)).isDirectory()) throw new RepositoryAccessError("源码仓库必须是目录。");
  const configuredRoots = await Promise.all(allowedRoots
    .map(async (item) => existsSync(item)
      ? await realpath(item)
      : resolve(/* turbopackIgnore: dynamic user-configured path */ item)));
  const permitted = configuredRoots.some((allowed) => containsPath(allowed, root));
  if (!permitted) throw new RepositoryAccessError("该目录不在当前阶段授权的源码范围内。");
  return root;
}

export function createRepository(rootPath: string, allowContext: boolean): RepositoryConnection {
  const now = new Date().toISOString();
  return { id: randomUUID(), rootPath, displayName: basename(rootPath), allowedToSendContext: allowContext, excludePatterns: [...DEFAULT_EXCLUDES], state: "idle", createdAt: now, updatedAt: now };
}

export function citationForFile(rootPath: string, absolutePath: string, text: string, startLine = 1, endLine = 1): CodeCitation {
  return { path: relative(rootPath, absolutePath).replaceAll("\\", "/"), startLine, endLine, revision: "unverified", contentHash: createHash("sha256").update(text).digest("hex"), source: "codegraph-fact" };
}
