import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("one installer registers rendered KnowMap skills for Codex and DSH", async () => {
  const temporary = mkdtempSync(join(tmpdir(), "knowmap-host-install-"));
  const saved = { KNOWMAP_HOME: process.env.KNOWMAP_HOME, CODEX_HOME: process.env.CODEX_HOME, DSH_HOME: process.env.DSH_HOME, DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME };
  try {
    process.env.KNOWMAP_HOME = join(temporary, "knowmap");
    process.env.CODEX_HOME = join(temporary, "codex");
    process.env.DSH_HOME = join(temporary, "dsh");
    process.env.DSH_AGENTS_HOME = join(temporary, "agents");
    const { installHosts } = await import(`../host-integration/install.mjs?test=${Date.now()}`);
    const { loadRegistry } = await import(`../host-integration/registry.mjs?test=${Date.now()}`);
    const first = installHosts({ projectPath: process.cwd(), hosts: ["dsh"] });
    const second = installHosts({ projectPath: process.cwd(), hosts: ["codex"] });
    assert.ok(existsSync(join(first.installed.dsh.skillDirectory, "SKILL.md")));
    assert.ok(existsSync(join(second.installed.codex.skillDirectory, "SKILL.md")));
    const installedSkill = readFileSync(join(second.installed.codex.skillDirectory, "SKILL.md"), "utf8");
    assert.match(installedSkill, /本 Skill 已由宿主安装器验证/);
    assert.doesNotMatch(installedSkill, /禁止搜索 \.user_skills/);
    assert.ok(existsSync(join(second.installed.codex.pluginDirectory, ".codex-plugin", "plugin.json")));
    const entry = loadRegistry().entries.find((item) => item.id === "knowmap-plugin");
    assert.ok(entry?.hosts.codex && entry.hosts.dsh);
  } finally {
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : process.env[key] = value;
    rmSync(temporary, { recursive: true, force: true });
  }
});
