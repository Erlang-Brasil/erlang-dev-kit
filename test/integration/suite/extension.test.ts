import * as assert from "node:assert";
import * as vscode from "vscode";

suite("extension activation", () => {
  test("registers the Run Doctor command and the sidebar view", async () => {
    const extension = vscode.extensions.getExtension("erlang-dev-kit.erlang-dev-kit");
    assert.ok(extension, "extension should be discoverable by id");

    await extension.activate();

    const commands = await vscode.commands.getCommands(true);
    assert.ok(
      commands.includes("erlangDevKit.toolchain.runDoctor"),
      "erlangDevKit.toolchain.runDoctor should be registered",
    );
    assert.ok(
      commands.includes("erlangDevKit.project.new"),
      "erlangDevKit.project.new should be registered",
    );

    assert.ok(
      commands.includes("erlangDevKit.shell.open"),
      "erlangDevKit.shell.open should be registered",
    );
    assert.ok(
      commands.includes("erlangDevKit.rebar.compile"),
      "erlangDevKit.rebar.compile should be registered",
    );
    assert.ok(
      commands.includes("erlangDevKit.project.addApp"),
      "erlangDevKit.project.addApp should be registered",
    );

    const views = extension.packageJSON.contributes?.views?.erlangDevKit as
      Array<{ id: string }> | undefined;
    assert.ok(
      views?.some((view) => view.id === "erlangDevKit.sidebar"),
      "erlangDevKit.sidebar view should be contributed",
    );

    const walkthroughs = extension.packageJSON.contributes?.walkthroughs as
      Array<{ id: string; steps: Array<{ id: string }> }> | undefined;
    const gettingStarted = walkthroughs?.find(
      (walkthrough) => walkthrough.id === "erlangDevKit.gettingStarted",
    );
    assert.ok(gettingStarted, "erlangDevKit.gettingStarted walkthrough should be contributed");
    assert.ok(
      (gettingStarted?.steps.length ?? 0) >= 5,
      "the getting-started walkthrough should have its steps",
    );
  });

  test("provides rebar3 tasks for a workspace with a rebar.config", async () => {
    const tasks = await vscode.tasks.fetchTasks({ type: "erlangDevKit.rebar3" });
    const taskIds = tasks.map((task) => (task.definition as { task?: string }).task);
    for (const expected of ["compile", "eunit", "ct", "dialyzer", "release"]) {
      assert.ok(taskIds.includes(expected), `rebar3 ${expected} task should be provided`);
    }
  });
});
