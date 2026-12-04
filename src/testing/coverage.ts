import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface LineCoverage {
  readonly line: number;
  readonly calls: number;
}

/**
 * `cover:analyse(Module, calls, line)` returns `{ok, [{{Module, Line}, Calls}, ...]}` — this
 * parses the `~w`-printed form of that list for one module (`~w` is used instead of `~p` so a
 * long line list is never pretty-printed across multiple output lines).
 */
export function parseCoverageOutput(stdout: string): Map<string, LineCoverage[]> {
  const result = new Map<string, LineCoverage[]>();
  for (const rawLine of stdout.split(/\r?\n/)) {
    const separator = rawLine.indexOf(":");
    if (separator <= 0) {
      continue;
    }
    const moduleName = rawLine.slice(0, separator);
    const rest = rawLine.slice(separator + 1);
    const lines: LineCoverage[] = [];
    const pairPattern = /\{\{\w+,(\d+)\},(\d+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = pairPattern.exec(rest)) !== null) {
      const [, lineToken, callsToken] = match;
      if (lineToken !== undefined && callsToken !== undefined) {
        lines.push({ line: Number(lineToken), calls: Number(callsToken) });
      }
    }
    result.set(moduleName, lines);
  }
  return result;
}

/**
 * Imports a `.coverdata` file (written by `rebar3 eunit --cover` / `rebar3 ct --cover`) and
 * reads per-line hit counts for each module — confirmed against a real run: a module missing
 * from the coverdata (e.g. a test suite module itself, which `rebar3 ct` doesn't cover-compile)
 * just comes back with an empty line list instead of an error.
 */
export async function readCoverage(deps: {
  erlPath: string;
  coverDataFile: string;
  moduleNames: readonly string[];
  logger: LoggerLike;
}): Promise<Map<string, LineCoverage[]>> {
  if (deps.moduleNames.length === 0) {
    return new Map();
  }
  const modules = deps.moduleNames.join(",");
  const script =
    `cover:start(), ` +
    `case cover:import("${deps.coverDataFile}") of ok -> ok; {error, _} -> ok end, ` +
    `lists:foreach(fun(M) -> case cover:analyse(M, calls, line) of ` +
    `{ok, Lines} -> io:format("~w:~w~n", [M, Lines]); ` +
    `_ -> io:format("~w:[]~n", [M]) end end, [${modules}]), ` +
    `halt().`;
  const result = await runProcess(deps.erlPath, ["-noshell", "-eval", script], {
    logger: deps.logger,
    timeoutMs: 30_000,
  }).catch(() => undefined);
  if (!result) {
    return new Map();
  }
  return parseCoverageOutput(result.stdout);
}
