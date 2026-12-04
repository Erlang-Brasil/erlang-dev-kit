import * as assert from "node:assert";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { addStarterTest } from "../../../src/project/newProject.js";
import { runProcess } from "../../../src/core/process.js";

const logger = { debug() {}, info() {}, warn() {}, error() {} };

suite("project (New Project starter test)", () => {
  let scratchDir: string;

  setup(async () => {
    scratchDir = await fs.mkdtemp(path.join(os.tmpdir(), "erlang-dev-kit-new-project-"));
  });

  teardown(async () => {
    await fs.rm(scratchDir, { recursive: true, force: true });
  });

  test("a freshly scaffolded app project's starter test compiles and passes via a real rebar3 eunit", async () => {
    const newResult = await runProcess("rebar3", ["new", "app", "name=starter_app"], {
      cwd: scratchDir,
      logger,
      timeoutMs: 60_000,
    });
    assert.strictEqual(newResult.exitCode, 0, `rebar3 new failed: ${newResult.stderr}`);

    const projectUri = vscode.Uri.file(path.join(scratchDir, "starter_app"));
    await addStarterTest(projectUri, "app", "starter_app", logger);

    const eunitResult = await runProcess("rebar3", ["eunit"], {
      cwd: projectUri.fsPath,
      logger,
      timeoutMs: 60_000,
    });
    assert.strictEqual(eunitResult.exitCode, 0, `rebar3 eunit failed: ${eunitResult.stderr}`);
    assert.match(eunitResult.stdout, /1 tests, 0 failures/);
  });

  test("a freshly scaffolded release project's starter test lands under apps/<name>/test", async () => {
    const newResult = await runProcess("rebar3", ["new", "release", "name=starter_rel"], {
      cwd: scratchDir,
      logger,
      timeoutMs: 60_000,
    });
    assert.strictEqual(newResult.exitCode, 0, `rebar3 new failed: ${newResult.stderr}`);

    const projectUri = vscode.Uri.file(path.join(scratchDir, "starter_rel"));
    await addStarterTest(projectUri, "release", "starter_rel", logger);

    const testUri = vscode.Uri.joinPath(
      projectUri,
      "apps",
      "starter_rel",
      "test",
      "starter_rel_tests.erl",
    );
    await vscode.workspace.fs.stat(testUri); // throws if missing

    const eunitResult = await runProcess("rebar3", ["eunit"], {
      cwd: projectUri.fsPath,
      logger,
      timeoutMs: 60_000,
    });
    assert.strictEqual(eunitResult.exitCode, 0, `rebar3 eunit failed: ${eunitResult.stderr}`);
    assert.match(eunitResult.stdout, /1 tests, 0 failures/);
  });
});
