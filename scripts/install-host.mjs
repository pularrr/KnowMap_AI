#!/usr/bin/env node
import { resolve } from "node:path";
import { installHosts } from "../host-integration/install.mjs";

const args = process.argv.slice(2);
const valueAfter = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const hostValue = valueAfter("--host") ?? "all";
const hosts = hostValue === "all" ? ["codex", "dsh"] : hostValue.split(",").map((item) => item.trim()).filter(Boolean);
if (!hosts.length || hosts.some((host) => !["codex", "dsh"].includes(host))) throw new Error("--host 只能是 codex、dsh、codex,dsh 或 all。");
const projectPath = resolve(valueAfter("--project") ?? process.cwd());
const result = installHosts({ projectPath, hosts });
console.log(JSON.stringify({ installed: Object.keys(result.installed), registry: result.entry }, null, 2));
