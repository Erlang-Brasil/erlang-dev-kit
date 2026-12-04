import { describe, expect, it } from "vitest";
import { buildEunitArgs, parseEunitVerboseOutput } from "../../../src/testing/eunitRunner.js";

describe("buildEunitArgs", () => {
  it("scopes to specific tests, grouped by module", () => {
    expect(
      buildEunitArgs({
        tests: [
          { module: "a_tests", name: "one_test" },
          { module: "a_tests", name: "two_test" },
          { module: "b_tests", name: "three_test" },
        ],
      }),
    ).toEqual(["eunit", "--verbose", "--test=a_tests:one_test+two_test,b_tests:three_test"]);
  });

  it("scopes to a module when no specific tests are given", () => {
    expect(buildEunitArgs({ module: "a_tests" })).toEqual([
      "eunit",
      "--verbose",
      "--module=a_tests",
    ]);
  });

  it("scopes to an application when neither tests nor module are given", () => {
    expect(buildEunitArgs({ application: "hello_app" })).toEqual([
      "eunit",
      "--verbose",
      "--application=hello_app",
    ]);
  });

  it("runs everything when nothing is given", () => {
    expect(buildEunitArgs({})).toEqual(["eunit", "--verbose"]);
  });

  it("adds --cover right after --verbose when requested", () => {
    expect(buildEunitArgs({ module: "a_tests", cover: true })).toEqual([
      "eunit",
      "--verbose",
      "--cover",
      "--module=a_tests",
    ]);
  });
});

describe("parseEunitVerboseOutput", () => {
  // Captured from a real `rebar3 eunit --module=hello_app_tests --verbose` run against
  // test/fixtures/hello_app (AGENTS.md §2: real tool output, not guessed).
  const realOutput = `===> Verifying dependencies...
===> Analyzing applications...
===> Compiling hello_app
===> Performing EUnit tests...
======================== EUnit ========================
module 'hello_app_tests'
  hello_app_tests: passing_test...ok
  hello_app_tests: failing_test...*failed*
in function hello_app_tests:'-failing_test/0-fun-0-'/0 (/home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/test/hello_app_tests.erl, line 9)
in call from eunit_test:'-mf_wrapper/2-fun-0-'/2 (eunit_test.erl, line 286)
in call from eunit_test:run_testfun/1 (eunit_test.erl, line 83)
in call from eunit_proc:run_test/1 (eunit_proc.erl, line 558)
in call from eunit_proc:with_timeout/3 (eunit_proc.erl, line 382)
in call from eunit_proc:handle_test/2 (eunit_proc.erl, line 541)
in call from eunit_proc:tests_inorder/3 (eunit_proc.erl, line 483)
in call from eunit_proc:with_timeout/3 (eunit_proc.erl, line 372)
**error:{assertEqual,[{module,hello_app_tests},
              {line,9},
              {expression,"1 + 1"},
              {expected,3},
              {value,2}]}
  output:<<"">>

  [done in 0.006 s]
=======================================================
  Failed: 1.  Skipped: 0.  Passed: 1.
===> Error running tests`;

  it("parses a passing test", () => {
    const [passing] = parseEunitVerboseOutput(realOutput);
    expect(passing).toEqual(
      expect.objectContaining({
        module: "hello_app_tests",
        name: "passing_test",
        status: "passed",
      }),
    );
  });

  it("parses a failing test with its file and line", () => {
    const [, failing] = parseEunitVerboseOutput(realOutput);
    if (!failing) {
      throw new Error("expected a second result");
    }
    expect(failing.module).toBe("hello_app_tests");
    expect(failing.name).toBe("failing_test");
    expect(failing.status).toBe("failed");
    expect(failing.file).toBe(
      "/home/areias/dev/opensource/erlang-dev-kit/test/fixtures/hello_app/test/hello_app_tests.erl",
    );
    expect(failing.line).toBe(9);
    expect(failing.detail).toContain("assertEqual");
  });

  // Captured from a real run with an added `generator_test_/0` returning two `?_assertEqual`s.
  const generatorOutput = `  hello_app_tests: passing_test...ok
  hello_app_tests:12: -generator_test_/0-fun-3-...ok
  hello_app_tests:12: -generator_test_/0-fun-1-...ok
  [done in 0.012 s]
=======================================================
  Failed: 0.  Skipped: 0.  Passed: 3.`;

  it("parses generator-produced tests", () => {
    const results = parseEunitVerboseOutput(generatorOutput);
    expect(results).toHaveLength(3);
    expect(results[1]).toEqual(
      expect.objectContaining({
        module: "hello_app_tests",
        name: "generator_test_",
        status: "passed",
      }),
    );
    expect(results[2]).toEqual(
      expect.objectContaining({
        module: "hello_app_tests",
        name: "generator_test_",
        status: "passed",
      }),
    );
  });

  it("parses skipped tests", () => {
    const results = parseEunitVerboseOutput("  m: s_test...*skipped*\n");
    expect(results).toEqual([
      expect.objectContaining({ module: "m", name: "s_test", status: "skipped" }),
    ]);
  });
});
