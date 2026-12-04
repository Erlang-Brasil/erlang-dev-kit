import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface CtTestResult {
  readonly module: string;
  readonly name: string;
  readonly status: "passed" | "failed" | "skipped";
  readonly detail?: string;
  readonly file?: string;
  readonly line?: number;
}

export interface CtRunRequest {
  readonly suitePath: string;
  readonly allCases: readonly string[];
  readonly cases?: readonly string[];
  /** `--cover`, confirmed via a real run: writes `_build/test/cover/ct.coverdata`. */
  readonly cover?: boolean;
}

/**
 * `rebar3 ct` takes a suite by path (absolute works, confirmed against a real run) and an
 * optional `--case=Case1,Case2` to scope it — only added for a strict subset, since passing every
 * case is the same as not passing `--case` at all.
 */
export function buildCtArgs(request: CtRunRequest): string[] {
  const args = ["ct", `--suite=${request.suitePath}`, "--verbose"];
  if (request.cover) {
    args.push("--cover");
  }
  if (request.cases && request.cases.length > 0 && request.cases.length < request.allCases.length) {
    args.push(`--case=${request.cases.join(",")}`);
  }
  return args;
}

export interface CtOutcome {
  readonly status: "failed" | "skipped";
  readonly detail?: string;
  readonly file?: string;
  readonly line?: number;
}

// `Suite:Case at File:Line failed` — confirmed against a real failure; unlike EUnit, CT names the
// plain case here, so this is the primary source of both the case name and its file/line.
const LOCATION_LINE = /^\S+:(\S+) at (.+):(\d+) failed\s*$/;
// The very next line, when present.
const REASON_LINE = /^Reason: (.+)$/;
// `%%% Suite ==> Case: SKIPPED` — CT's own verbose marker for a case that returned `{skip, _}`.
const SKIPPED_LINE = /^%%% \S+ ==> (\S+): SKIPPED\s*$/;
const SKIP_REASON_LINE = /^%%% \S+ ==> \{tc_user_skip,"(.*)"\}\s*$/;

/**
 * `rebar3 ct --verbose` never names a *passing* case in stdout (just a per-suite progress dot),
 * so this only returns what it can — failed/skipped outcomes. Passing cases are inferred by the
 * caller as "discovered but not mentioned here" (see {@link buildCtResults}).
 */
export function parseCtVerboseOutcomes(output: string): Map<string, CtOutcome> {
  const outcomes = new Map<string, CtOutcome>();
  const lines = output.split(/\r?\n/);
  let pendingSkipCase: string | undefined;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    const location = LOCATION_LINE.exec(line);
    if (location?.[1] !== undefined && location[2] !== undefined && location[3] !== undefined) {
      const reasonMatch = REASON_LINE.exec(lines[index + 1] ?? "");
      outcomes.set(location[1], {
        status: "failed",
        file: location[2],
        line: Number(location[3]),
        detail: reasonMatch?.[1],
      });
      continue;
    }

    const skipped = SKIPPED_LINE.exec(line);
    if (skipped?.[1] !== undefined) {
      pendingSkipCase = skipped[1];
      outcomes.set(pendingSkipCase, { status: "skipped" });
      continue;
    }

    if (pendingSkipCase) {
      const skipReason = SKIP_REASON_LINE.exec(line);
      if (skipReason?.[1] !== undefined) {
        outcomes.set(pendingSkipCase, { status: "skipped", detail: skipReason[1] });
        pendingSkipCase = undefined;
      }
    }
  }
  return outcomes;
}

/** Pure merge of the discovered case list with what the parser found — testable without I/O. */
export function buildCtResults(
  suiteModule: string,
  cases: readonly string[],
  outcomes: ReadonlyMap<string, CtOutcome>,
): CtTestResult[] {
  return cases.map((name) => {
    const outcome = outcomes.get(name);
    if (!outcome) {
      return { module: suiteModule, name, status: "passed" as const };
    }
    return { module: suiteModule, name, ...outcome };
  });
}

export async function runCt(deps: {
  rebar3Path: string;
  cwd: string;
  suiteModule: string;
  request: CtRunRequest;
  logger: LoggerLike;
}): Promise<{ results: CtTestResult[]; raw: string }> {
  const args = buildCtArgs(deps.request);
  const result = await runProcess(deps.rebar3Path, args, {
    cwd: deps.cwd,
    logger: deps.logger,
    timeoutMs: 180_000,
  });
  const outcomes = parseCtVerboseOutcomes(result.stdout);
  const cases = deps.request.cases ?? deps.request.allCases;
  return {
    results: buildCtResults(deps.suiteModule, cases, outcomes),
    raw: result.stdout + result.stderr,
  };
}
