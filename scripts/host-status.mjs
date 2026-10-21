#!/usr/bin/env node
import { existsSync } from "node:fs";
import { loadRegistry } from "../host-integration/registry.mjs";

const registry = loadRegistry();
const entry = registry.entries.find((item) => item.id === "knowmap-plugin");
if (!entry) { console.log(JSON.stringify({ installed: false, reason: "KnowMap 未注册到任何宿主。" }, null, 2)); process.exitCode = 1; }
else console.log(JSON.stringify({ installed: true, id: entry.id, rootPath: entry.rootPath, sourceExists: existsSync(entry.skillPath) && existsSync(entry.cliPath), hosts: entry.hosts, updatedAt: entry.updatedAt }, null, 2));
