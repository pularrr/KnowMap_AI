import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { SKILL_ID, removeDirectory, upsertRegistration, verifyProjectRoot } from "./registry.mjs";

function renderSkill(project) {
  const source = readFileSync(project.skillPath, "utf8").replace(/^---[\s\S]*?---\s*/, "");
  return `---\nname: ${SKILL_ID}\ndescription: 从主题构建、校验并注入可交互知识图谱应用；适用于图谱应用创建、源码解读和完整交付。\nmetadata:\n  knowmapProjectRoot: ${JSON.stringify(project.rootPath)}\n---\n\n# 已注册 KnowMap 项目\n\n本 Skill 已由宿主安装器验证。项目根目录是：\n\n\`${project.rootPath}\`\n\n执行 KnowMap CLI 时使用：\n\n\`node ${project.cliPath}\`\n\n${source}`;
}

function installSkillDirectory(project, target) {
  removeDirectory(target);
  mkdirSync(dirname(target), { recursive: true });
  copyDirectory(join(project.rootPath, "plugin"), target);
  writeFileSync(join(target, "SKILL.md"), renderSkill(project), "utf8");
}

/** Avoid Node cpSync on Windows profile directories: it can crash the process
 * while traversing a watched or redirected user directory. The plugin source
 * has only regular files and folders, so a deliberate copy is sufficient. */
function copyDirectory(source, target) {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name), to = join(target, entry.name);
    if (entry.isDirectory()) copyDirectory(from, to);
    else if (entry.isFile() && statSync(from).isFile()) copyFileSync(from, to);
  }
}

function updateMarketplace(pluginDirectory) {
  const agentsHome = process.env.DSH_AGENTS_HOME?.trim() || join(homedir(), ".agents");
  const marketplace = join(agentsHome, "plugins", "marketplace.json");
  mkdirSync(dirname(marketplace), { recursive: true });
  let value = { name: "personal", interface: { displayName: "Personal" }, plugins: [] };
  if (existsSync(marketplace)) value = JSON.parse(readFileSync(marketplace, "utf8"));
  value.interface ??= { displayName: "Personal" };
  value.plugins ??= [];
  value.plugins = value.plugins.filter((item) => item.name !== SKILL_ID);
  value.plugins.push({
    name: SKILL_ID,
    source: { source: "local", path: `./plugins/${SKILL_ID}` },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
    category: "Productivity",
  });
  writeFileSync(marketplace, JSON.stringify(value, null, 2), "utf8");
  return marketplace;
}

function installCodex(project) {
  const codexHome = process.env.CODEX_HOME?.trim() || join(homedir(), ".codex");
  const skillDirectory = join(codexHome, "skills", SKILL_ID);
  installSkillDirectory(project, skillDirectory);
  const agentsHome = process.env.DSH_AGENTS_HOME?.trim() || join(homedir(), ".agents");
  const pluginDirectory = join(agentsHome, "plugins", SKILL_ID);
  installSkillDirectory(project, join(pluginDirectory, "skills", SKILL_ID));
  mkdirSync(join(pluginDirectory, ".codex-plugin"), { recursive: true });
  writeFileSync(join(pluginDirectory, ".codex-plugin", "plugin.json"), JSON.stringify({
    name: SKILL_ID, version: "0.1.0", description: "KnowMap knowledge-graph application builder", author: { name: "KnowMap" }, skills: "./skills/", interface: { displayName: "KnowMap", shortDescription: "构建可审查的知识图谱 AI 应用", longDescription: "将需求转换为可校验、可确认、可运行的知识图谱应用。", developerName: "KnowMap", category: "Productivity", capabilities: ["Write"] },
  }, null, 2), "utf8");
  return { skillDirectory, pluginDirectory, marketplace: updateMarketplace(pluginDirectory) };
}

function installDsh(project) {
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
  const skillDirectory = join(dshHome, "skills", SKILL_ID);
  installSkillDirectory(project, skillDirectory);
  return { skillDirectory, provider: "@deepseek-ai/dsh-skill-filesystem" };
}

export function installHosts({ projectPath, hosts = ["codex", "dsh"] }) {
  const project = verifyProjectRoot(projectPath);
  const installed = {};
  if (hosts.includes("codex")) installed.codex = installCodex(project);
  if (hosts.includes("dsh")) installed.dsh = installDsh(project);
  const entry = upsertRegistration(project, installed);
  return { entry, installed };
}
