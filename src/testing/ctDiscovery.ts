import * as fs from "node:fs/promises";
import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";
import { findFunctionLine } from "./eunitDiscovery.js";

export interface DiscoveredCtCase {
  readonly module: string;
  readonly name: string;
  readonly line: number | undefined;
}

/** rebar3/CT's own convention: a suite module's file is always named `<Name>_SUITE.erl`. */
export function isCtSuiteFile(fileName: string): boolean {
  return fileName.endsWith("_SUITE.erl");
}

/** Splits a `~p`-formatted list on its top-level commas, so nested tuples (`{group, g}`) stay intact. */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of input) {
    if (char === "{" || char === "[") {
      depth += 1;
    }
    if (char === "}" || char === "]") {
      depth -= 1;
    }
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

/**
 * Plain case names out of a real `Module:all()` return value. Entries that aren't a bare atom —
 * `{group, Name}` tuples — are skipped: CT groups aren't supported yet, so a suite whose `all/0`
 * is only groups simply discovers no cases rather than something half-right.
 */
export function parseAllCasesOutput(stdout: string): string[] {
  const match = /\[(.*)\]/s.exec(stdout.trim());
  if (!match) {
    return [];
  }
  return splitTopLevel(match[1] ?? "").filter((token) => /^[a-z][A-Za-z0-9_@]*$/.test(token));
}

async function listAllCases(
  erlPath: string,
  testBeamDir: string,
  moduleName: string,
  logger: LoggerLike,
): Promise<string[] | undefined> {
  const script = `io:format("~p~n", [${moduleName}:all()]), halt().`;
  const result = await runProcess(erlPath, ["-noshell", "-pa", testBeamDir, "-eval", script], {
    logger,
    timeoutMs: 15_000,
  }).catch(() => undefined);
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  return parseAllCasesOutput(result.stdout);
}

/**
 * Discovers a Common Test suite's cases by calling its real, compiled `all/0` — the same
 * introspect-the-real-module approach `eunitDiscovery.ts` uses, rather than guessing from source.
 */
export async function discoverSuiteCases(deps: {
  erlPath: string;
  testBeamDir: string;
  moduleName: string;
  sourcePath: string;
  logger: LoggerLike;
}): Promise<DiscoveredCtCase[]> {
  const cases = await listAllCases(deps.erlPath, deps.testBeamDir, deps.moduleName, deps.logger);
  if (!cases) {
    return [];
  }
  const source = await fs.readFile(deps.sourcePath, "utf8").catch(() => "");
  return cases.map((name) => ({
    module: deps.moduleName,
    name,
    line: findFunctionLine(source, name),
  }));
}
