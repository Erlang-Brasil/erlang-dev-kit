import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface EunitTestResult {
  readonly module: string;
  readonly name: string;
  readonly status: "passed" | "failed" | "skipped";
  readonly detail?: string;
  readonly file?: string;
  readonly line?: number;
}

export interface EunitRunRequest {
  readonly application?: string;
  readonly module?: string;
  readonly tests?: readonly { readonly module: string; readonly name: string }[];
  /** `-c`/`--cover`, confirmed via `rebar3 help eunit`: writes `_build/test/cover/eunit.coverdata`. */
  readonly cover?: boolean;
}

/**
 * `rebar3 eunit` has no `--app` flag the way `shell` does for scoping — these are the real,
 * confirmed flags (`rebar3 help eunit`): `--test=Module:Func+Func2,...` for specific tests,
 * `--module=` for a whole module, `--application=` for a whole app.
 */
export function buildEunitArgs(request: EunitRunRequest): string[] {
  const args = ["eunit", "--verbose"];
  if (request.cover) {
    args.push("--cover");
  }
  if (request.tests && request.tests.length > 0) {
    const byModule = new Map<string, string[]>();
    for (const test of request.tests) {
      const names = byModule.get(test.module) ?? [];
      names.push(test.name);
      byModule.set(test.module, names);
    }
    const testArg = Array.from(byModule.entries())
      .map(([module, names]) => `${module}:${names.join("+")}`)
      .join(",");
    args.push(`--test=${testArg}`);
  } else if (request.module) {
    args.push(`--module=${request.module}`);
  } else if (request.application) {
    args.push(`--application=${request.application}`);
  }
  return args;
}

// `  Module: Func...ok|*failed*|*skipped*` — a plain test, in `rebar3 eunit --verbose` output.
const TEST_LINE = /^\s*(\S+): (\S+)\.\.\.(ok|\*failed\*|\*skipped\*)\s*$/;
// `  Module:Line: -Func/Arity-fun-N-...status` — a generator-produced test (`_test_` functions).
const GENERATOR_LINE =
  /^\s*(\S+):\d+:\s*-([A-Za-z0-9_]+)\/\d+-fun-\d+-\.\.\.(ok|\*failed\*|\*skipped\*)\s*$/;
// Confirmed against a real failure — EUnit names the wrapper fun, not the plain Module:Func/Arity
// the earlier research assumed, so this only anchors on "in function" and takes file/line from it.
const FAILURE_LOCATION = /^in function .+ \((.+), line (\d+)\)\s*$/;

function statusFromToken(token: string): EunitTestResult["status"] {
  if (token === "ok") {
    return "passed";
  }
  return token === "*skipped*" ? "skipped" : "failed";
}

/** Pure parser, kept separate from the `rebar3 eunit` I/O so it's testable against captured output. */
export function parseEunitVerboseOutput(output: string): EunitTestResult[] {
  const results: EunitTestResult[] = [];
  let current:
    | {
        module: string;
        name: string;
        status: EunitTestResult["status"];
        detailLines: string[];
      }
    | undefined;

  const flush = (): void => {
    if (!current) {
      return;
    }
    let file: string | undefined;
    let line: number | undefined;
    for (const detailLine of current.detailLines) {
      const location = FAILURE_LOCATION.exec(detailLine);
      if (location?.[1] !== undefined && location[2] !== undefined) {
        file = location[1];
        line = Number(location[2]);
        break;
      }
    }
    const detail = current.detailLines.join("\n").trim();
    results.push({
      module: current.module,
      name: current.name,
      status: current.status,
      detail: detail || undefined,
      file,
      line,
    });
    current = undefined;
  };

  for (const rawLine of output.split(/\r?\n/)) {
    const generatorMatch = GENERATOR_LINE.exec(rawLine);
    const testMatch = generatorMatch ?? TEST_LINE.exec(rawLine);
    if (testMatch?.[1] !== undefined && testMatch[2] !== undefined && testMatch[3] !== undefined) {
      flush();
      current = {
        module: testMatch[1],
        name: testMatch[2],
        status: statusFromToken(testMatch[3]),
        detailLines: [],
      };
      continue;
    }
    if (/^=+$/.test(rawLine.trim())) {
      flush();
      continue;
    }
    current?.detailLines.push(rawLine);
  }
  flush();
  return results;
}

export async function runEunit(deps: {
  rebar3Path: string;
  cwd: string;
  request: EunitRunRequest;
  logger: LoggerLike;
}): Promise<{ results: EunitTestResult[]; raw: string }> {
  const args = buildEunitArgs(deps.request);
  const result = await runProcess(deps.rebar3Path, args, {
    cwd: deps.cwd,
    logger: deps.logger,
    timeoutMs: 120_000,
  });
  return { results: parseEunitVerboseOutput(result.stdout), raw: result.stdout + result.stderr };
}
