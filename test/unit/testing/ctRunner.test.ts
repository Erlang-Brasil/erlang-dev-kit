import { describe, expect, it } from "vitest";
import {
  buildCtArgs,
  buildCtResults,
  parseCtVerboseOutcomes,
} from "../../../src/testing/ctRunner.js";

describe("buildCtArgs", () => {
  it("scopes to a subset of cases with --case", () => {
    expect(
      buildCtArgs({
        suitePath: "/abs/test/hello_app_SUITE.erl",
        allCases: ["passing_case", "failing_case", "skipped_case"],
        cases: ["passing_case", "failing_case"],
      }),
    ).toEqual([
      "ct",
      "--suite=/abs/test/hello_app_SUITE.erl",
      "--verbose",
      "--case=passing_case,failing_case",
    ]);
  });

  it("adds --cover right after --verbose when requested", () => {
    expect(
      buildCtArgs({
        suitePath: "/abs/test/hello_app_SUITE.erl",
        allCases: ["passing_case"],
        cover: true,
      }),
    ).toEqual(["ct", "--suite=/abs/test/hello_app_SUITE.erl", "--verbose", "--cover"]);
  });

  it("omits --case when running every discovered case", () => {
    expect(
      buildCtArgs({
        suitePath: "/abs/test/hello_app_SUITE.erl",
        allCases: ["passing_case", "failing_case"],
        cases: ["passing_case", "failing_case"],
      }),
    ).toEqual(["ct", "--suite=/abs/test/hello_app_SUITE.erl", "--verbose"]);
  });
});

describe("parseCtVerboseOutcomes", () => {
  // Captured from a real `rebar3 ct --suite=... --case=passing_case,failing_case,skipped_case
  // --verbose` run against a scratch hello_app_SUITE fixture (AGENTS.md §2).
  const realOutput = `Testing lib.hello_app.hello_app_SUITE: Starting test, 3 test cases
%%% hello_app_SUITE: .
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -
hello_app_SUITE:failing_case at /home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/test/hello_app_SUITE.erl:15 failed
Reason: {badmatch,2}
- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

Testing lib.hello_app.hello_app_SUITE: *** FAILED test case 2 of 3 ***

%%% hello_app_SUITE ==> failing_case: FAILED
%%% hello_app_SUITE ==> {{badmatch,2},[]}
Testing lib.hello_app.hello_app_SUITE: *** SKIPPED test case 3 of 3 ***

%%% hello_app_SUITE ==> skipped_case: SKIPPED
%%% hello_app_SUITE ==> {tc_user_skip,"not ready"}

Testing lib.hello_app.hello_app_SUITE: TEST COMPLETE, 1 ok, 1 failed, 1 skipped of 3 test cases`;

  it("finds the failing case with its file, line and reason", () => {
    const outcomes = parseCtVerboseOutcomes(realOutput);
    expect(outcomes.get("failing_case")).toEqual({
      status: "failed",
      file: "/home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/test/hello_app_SUITE.erl",
      line: 15,
      detail: "{badmatch,2}",
    });
  });

  it("finds the skipped case with its reason", () => {
    const outcomes = parseCtVerboseOutcomes(realOutput);
    expect(outcomes.get("skipped_case")).toEqual({ status: "skipped", detail: "not ready" });
  });

  it("says nothing about a passing case — CT never names those in stdout", () => {
    const outcomes = parseCtVerboseOutcomes(realOutput);
    expect(outcomes.has("passing_case")).toBe(false);
  });
});

describe("buildCtResults", () => {
  it("treats any discovered case missing from the outcomes as passed", () => {
    const outcomes = parseCtVerboseOutcomes(
      "hello_app_SUITE:failing_case at /f.erl:1 failed\nReason: boom",
    );
    const results = buildCtResults("hello_app_SUITE", ["passing_case", "failing_case"], outcomes);
    expect(results).toEqual([
      { module: "hello_app_SUITE", name: "passing_case", status: "passed" },
      {
        module: "hello_app_SUITE",
        name: "failing_case",
        status: "failed",
        file: "/f.erl",
        line: 1,
        detail: "boom",
      },
    ]);
  });
});
