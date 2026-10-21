#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { evaluateCodeGraphRuns, evaluationMarkdown } from "./lib/codegraph-evaluation.mjs";

const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
const expectationsPath = value("--expectations"), runsPath = value("--runs"), sourceRoot = value("--source-root"), output = value("--output");
if (!expectationsPath || !runsPath || !sourceRoot || !output) throw new Error("用法：codegraph-evaluate --expectations <json> --runs <json> --source-root <dir> --output <report.json>");
const result = evaluateCodeGraphRuns(JSON.parse(readFileSync(resolve(expectationsPath), "utf8")), JSON.parse(readFileSync(resolve(runsPath), "utf8")), resolve(sourceRoot));
mkdirSync(dirname(resolve(output)), { recursive: true });
writeFileSync(resolve(output), JSON.stringify(result, null, 2), { flag: "wx" });
writeFileSync(resolve(output).replace(/\.json$/i, ".md"), evaluationMarkdown(result), { flag: "wx" });
console.log(JSON.stringify({ passed: result.passed, output: resolve(output), failures: result.failures }, null, 2));
process.exitCode = result.passed ? 0 : 1;
