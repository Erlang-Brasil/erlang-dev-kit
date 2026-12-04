import * as fs from "node:fs/promises";
import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface DiscoveredTest {
  readonly module: string;
  readonly name: string;
  readonly line: number | undefined;
}

/**
 * Exactly the rule EUnit itself uses to find tests in a module: an exported, arity-0 function
 * whose name ends in `_test` (a plain test) or `_test_` (a generator) — confirmed against a real
 * compiled fixture's `module_info(exports)` rather than guessed from source.
 */
export function isEunitTestExport(name: string, arity: number): boolean {
  return arity === 0 && (name.endsWith("_test") || name.endsWith("_test_"));
}

export function filterEunitTestExports(exports: readonly (readonly [string, number])[]): string[] {
  return exports.filter(([name, arity]) => isEunitTestExport(name, arity)).map(([name]) => name);
}

/** Only used to fill in a `TestItem`'s `range` for the gutter — never decides what is a test. */
export function findFunctionLine(source: string, functionName: string): number | undefined {
  const pattern = new RegExp(`^${escapeRegExp(functionName)}\\s*\\(`);
  const lines = source.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line !== undefined && pattern.test(line)) {
      return index;
    }
  }
  return undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `~p` output is standard Erlang term syntax; this just pulls the `{Name, Arity}` pairs out of it. */
export function parseExportsOutput(stdout: string): Array<[string, number]> {
  const match = /\[(.*)\]/s.exec(stdout.trim());
  if (!match) {
    return [];
  }
  const pairs: Array<[string, number]> = [];
  const pairPattern = /\{(\w+),(\d+)\}/g;
  let found: RegExpExecArray | null;
  while ((found = pairPattern.exec(match[1] ?? "")) !== null) {
    const [, name, arity] = found;
    if (name !== undefined && arity !== undefined) {
      pairs.push([name, Number(arity)]);
    }
  }
  return pairs;
}

async function listModuleExports(
  erlPath: string,
  testBeamDir: string,
  moduleName: string,
  logger: LoggerLike,
): Promise<Array<[string, number]> | undefined> {
  const script = `io:format("~p~n", [${moduleName}:module_info(exports)]), halt().`;
  const result = await runProcess(erlPath, ["-noshell", "-pa", testBeamDir, "-eval", script], {
    logger,
    timeoutMs: 15_000,
  }).catch(() => undefined);
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  return parseExportsOutput(result.stdout);
}

/**
 * Discovers the EUnit tests in one already-compiled test module (AGENTS.md §2: introspect the
 * real compiled module rather than regex-guessing from source for *what* is a test).
 */
export async function discoverModuleTests(deps: {
  erlPath: string;
  testBeamDir: string;
  moduleName: string;
  sourcePath: string;
  logger: LoggerLike;
}): Promise<DiscoveredTest[]> {
  const exports = await listModuleExports(
    deps.erlPath,
    deps.testBeamDir,
    deps.moduleName,
    deps.logger,
  );
  if (!exports) {
    return [];
  }
  const source = await fs.readFile(deps.sourcePath, "utf8").catch(() => "");
  return filterEunitTestExports(exports).map((name) => ({
    module: deps.moduleName,
    name,
    line: findFunctionLine(source, name),
  }));
}
