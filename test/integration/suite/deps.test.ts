import * as assert from "node:assert";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { createToolchain } from "../../../src/toolchain/index.js";
import {
  addDependency,
  listDependencies,
  removeDependency,
} from "../../../src/deps/rebarConfigDeps.js";

suite("deps (rebar.config editing)", () => {
  let tempDir: string;
  let folder: vscode.WorkspaceFolder;
  let originalConfig: string;
  const toolchain = createToolchain(
    { debug() {}, info() {}, warn() {}, error() {} },
    path.join(os.tmpdir(), "erlang-dev-kit-deps-test-storage"),
  );

  suiteSetup(async () => {
    const fixtureUri = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(fixtureUri, "the hello_app fixture should be open");

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "erlang-dev-kit-deps-"));
    const sourceConfigPath = path.join(fixtureUri.fsPath, "rebar.config");
    originalConfig = await fs.readFile(sourceConfigPath, "utf8");
    await fs.writeFile(path.join(tempDir, "rebar.config"), originalConfig, "utf8");

    folder = {
      uri: vscode.Uri.file(tempDir),
      name: "deps-test",
      index: 0,
    };
  });

  suiteTeardown(async () => {
    toolchain.dispose();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  test("adding then removing a dependency round-trips the file back to its original state", async () => {
    const logger = { debug() {}, info() {}, warn() {}, error() {} };

    const before = await listDependencies(folder, toolchain, logger);
    assert.deepStrictEqual(before, []);

    const added = await addDependency(folder, '{sync, "0.4.0"}', toolchain, logger);
    assert.strictEqual(added, true);

    const afterAdd = await fs.readFile(path.join(tempDir, "rebar.config"), "utf8");
    assert.ok(afterAdd.includes('{sync, "0.4.0"}'), "the new dependency should be in the file");
    // Everything besides the deps list itself is untouched.
    assert.ok(afterAdd.includes("{erl_opts, [debug_info]}."));
    assert.ok(afterAdd.includes("{shell, [\n    {apps, [hello_app]}\n]}."));
    assert.ok(
      afterAdd.includes(
        "{profiles, [\n    {test, [\n        {erl_opts, [debug_info, beam_debug_info, beam_debug_stack]}\n    ]}\n]}.",
      ),
    );

    const listed = await listDependencies(folder, toolchain, logger);
    assert.deepStrictEqual(
      listed.map((d) => d.name),
      ["sync"],
    );

    const removed = await removeDependency(folder, "sync", toolchain, logger);
    assert.strictEqual(removed, true);

    const afterRemove = await fs.readFile(path.join(tempDir, "rebar.config"), "utf8");
    assert.strictEqual(afterRemove, originalConfig);
  });
});
