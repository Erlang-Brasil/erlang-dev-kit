import * as assert from "node:assert";
import * as path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import * as vscode from "vscode";
import { discoverModuleTests } from "../../../src/testing/eunitDiscovery.js";
import { runEunit } from "../../../src/testing/eunitRunner.js";
import { discoverSuiteCases } from "../../../src/testing/ctDiscovery.js";
import { runCt } from "../../../src/testing/ctRunner.js";
import { readCoverage } from "../../../src/testing/coverage.js";

const run = promisify(execFile);

suite("testing (EUnit)", () => {
  let workspaceFolder: vscode.WorkspaceFolder;

  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension("erlang-dev-kit.erlang-dev-kit");
    await extension?.activate();

    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, "the hello_app fixture should be open");
    workspaceFolder = folder;

    // erl/rebar3 are on PATH in the test environment (fetchTasks already relies on this in
    // extension.test.ts); compile the test profile so the real exports/beam exist to discover.
    await run("rebar3", ["as", "test", "compile"], { cwd: workspaceFolder.uri.fsPath });
  });

  test("discovers the real EUnit tests in hello_app_tests.erl via module introspection", async () => {
    const testBeamDir = path.join(
      workspaceFolder.uri.fsPath,
      "_build",
      "test",
      "lib",
      "hello_app",
      "test",
    );
    const sourcePath = path.join(workspaceFolder.uri.fsPath, "test", "hello_app_tests.erl");

    const tests = await discoverModuleTests({
      erlPath: "erl",
      testBeamDir,
      moduleName: "hello_app_tests",
      sourcePath,
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });

    const names = tests.map((t) => t.name).sort();
    assert.deepStrictEqual(names, ["failing_test", "passing_test"]);
    assert.ok(
      tests.every((t) => t.line !== undefined),
      "each discovered test should have a source line for its gutter range",
    );
  });

  test("running the real rebar3 eunit reports pass/fail correctly", async () => {
    const { results } = await runEunit({
      rebar3Path: "rebar3",
      cwd: workspaceFolder.uri.fsPath,
      request: { module: "hello_app_tests" },
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });

    const passing = results.find((r) => r.name === "passing_test");
    const failing = results.find((r) => r.name === "failing_test");
    assert.strictEqual(passing?.status, "passed");
    assert.strictEqual(failing?.status, "failed");
    assert.ok(failing?.file?.endsWith("hello_app_tests.erl"));
    assert.strictEqual(failing?.line, 9);
  });

  test("discovers the real CT cases in hello_app_SUITE.erl via all/0 introspection", async () => {
    const testBeamDir = path.join(
      workspaceFolder.uri.fsPath,
      "_build",
      "test",
      "lib",
      "hello_app",
      "test",
    );
    const sourcePath = path.join(workspaceFolder.uri.fsPath, "test", "hello_app_SUITE.erl");

    const cases = await discoverSuiteCases({
      erlPath: "erl",
      testBeamDir,
      moduleName: "hello_app_SUITE",
      sourcePath,
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });

    const names = cases.map((c) => c.name).sort();
    assert.deepStrictEqual(names, ["failing_case", "passing_case", "skipped_case"]);
    assert.ok(
      cases.every((c) => c.line !== undefined),
      "each discovered case should have a source line for its gutter range",
    );
  });

  test("running the real rebar3 ct reports pass/fail/skip correctly", async () => {
    const suitePath = path.join(workspaceFolder.uri.fsPath, "test", "hello_app_SUITE.erl");
    const { results } = await runCt({
      rebar3Path: "rebar3",
      cwd: workspaceFolder.uri.fsPath,
      suiteModule: "hello_app_SUITE",
      request: {
        suitePath,
        allCases: ["passing_case", "failing_case", "skipped_case"],
      },
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });

    const passing = results.find((r) => r.name === "passing_case");
    const failing = results.find((r) => r.name === "failing_case");
    const skipped = results.find((r) => r.name === "skipped_case");
    assert.strictEqual(passing?.status, "passed");
    assert.strictEqual(failing?.status, "failed");
    assert.ok(failing?.file?.endsWith("hello_app_SUITE.erl"));
    assert.strictEqual(failing?.line, 15);
    assert.strictEqual(skipped?.status, "skipped");
  });

  test("running with --cover and reading it back via cover:import/analyse reports real per-line hits", async () => {
    await run("rebar3", ["eunit", "--module=hello_app_tests", "--cover"], {
      cwd: workspaceFolder.uri.fsPath,
    }).catch(() => undefined); // exits non-zero because failing_test fails; coverdata is still written.

    const coverDataFile = path.join(
      workspaceFolder.uri.fsPath,
      "_build",
      "test",
      "cover",
      "eunit.coverdata",
    );
    const byModule = await readCoverage({
      erlPath: "erl",
      coverDataFile,
      moduleNames: ["hello_app_sup"],
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    });

    const lines = byModule.get("hello_app_sup");
    assert.ok(lines && lines.length > 0, "hello_app_sup should have real per-line coverage data");
  });
});
