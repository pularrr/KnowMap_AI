import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

export const SKILL_ID = "knowmap-plugin";
const now = () => new Date().toISOString();

export function knowmapHome() {
  return process.env.KNOWMAP_HOME?.trim() || join(homedir(), ".knowmap");
}

export function registryPath() {
  return join(knowmapHome(), "hosts", "registry.json");
}

export function hashFile(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function loadRegistry() {
  const path = registryPath();
  if (!existsSync(path)) return { schemaVersion: "knowmap-host-registry/1", entries: [] };
  try {
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (value?.schemaVersion !== "knowmap-host-registry/1" || !Array.isArray(value.entries)) throw new Error("schema");
    return value;
  } catch {
    throw new Error(`KnowMap 宿主注册表损坏：${path}`);
  }
}

export function saveRegistry(registry) {
  const path = registryPath();
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp-${process.pid}`;
  writeFileSync(temp, JSON.stringify(registry, null, 2), "utf8");
  renameSync(temp, path);
}

export function verifyProjectRoot(input) {
  const rootPath = resolve(input);
  const files = ["plugin/SKILL.md", "plugin/discovery.mjs", "scripts/knowmap.mjs", "package.json"];
  const missing = files.filter((file) => !existsSync(join(rootPath, file)));
  if (missing.length) throw new Error(`这不是可安装的 KnowMap 项目：缺少 ${missing.join("、")}。`);
  return {
    id: SKILL_ID,
    rootPath,
    skillPath: join(rootPath, "plugin", "SKILL.md"),
    discoveryPath: join(rootPath, "plugin", "discovery.mjs"),
    cliPath: join(rootPath, "scripts", "knowmap.mjs"),
    checksum: hashFile(join(rootPath, "plugin", "SKILL.md")),
  };
}

export function upsertRegistration(project, hosts) {
  const registry = loadRegistry();
  const previous = registry.entries.find((item) => item.id === SKILL_ID);
  registry.entries = registry.entries.filter((item) => item.id !== SKILL_ID);
  registry.entries.push({ ...project, hosts: { ...(previous?.hosts ?? {}), ...hosts }, installedAt: previous?.installedAt ?? now(), updatedAt: now() });
  saveRegistry(registry);
  return registry.entries.at(-1);
}

export function uninstallRegistration() {
  const registry = loadRegistry();
  registry.entries = registry.entries.filter((item) => item.id !== SKILL_ID);
  saveRegistry(registry);
}

export function removeDirectory(path) {
  if (existsSync(path)) rmSync(path, { recursive: true, force: true });
}
