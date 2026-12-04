import { describe, expect, it } from "vitest";
import { parseCoverageOutput } from "../../../src/testing/coverage.js";

describe("parseCoverageOutput", () => {
  // Captured from a real `erl -eval` run doing `cover:import/1` + `cover:analyse/2` against a
  // `.coverdata` file written by `rebar3 eunit --cover` (AGENTS.md §2). cover:analyse prints its
  // own "Analysis includes data from imported files" notice on stdout — this must be ignored.
  const realOutput = `Analysis includes data from imported files
["/home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/_build/test/cover/eunit.coverdata"]
hello_app_app:[{{hello_app_app,13},0},{{hello_app_app,16},0}]
Analysis includes data from imported files
["/home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/_build/test/cover/eunit.coverdata"]
hello_app_sup:[{{hello_app_sup,16},0},{{hello_app_sup,19},1},{{hello_app_sup,24},1},{{hello_app_sup,25},1}]`;

  it("ignores cover's own diagnostic lines", () => {
    const result = parseCoverageOutput(realOutput);
    expect(result.size).toBe(2);
  });

  it("parses per-line hit counts for each module", () => {
    const result = parseCoverageOutput(realOutput);
    expect(result.get("hello_app_app")).toEqual([
      { line: 13, calls: 0 },
      { line: 16, calls: 0 },
    ]);
    expect(result.get("hello_app_sup")).toEqual([
      { line: 16, calls: 0 },
      { line: 19, calls: 1 },
      { line: 24, calls: 1 },
      { line: 25, calls: 1 },
    ]);
  });

  it("returns an empty map for output with no module lines", () => {
    expect(parseCoverageOutput("").size).toBe(0);
  });
});
