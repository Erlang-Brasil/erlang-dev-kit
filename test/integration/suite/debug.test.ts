import * as assert from "node:assert";
import * as path from "node:path";
import * as vscode from "vscode";

const EDB_DEBUG_TYPE = "erlang-edb";

suite("debug (edb)", () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension("erlang-dev-kit.erlang-dev-kit");
    await extension?.activate();
  });

  test("contributes the erlang-edb debugger and breakpoint support", () => {
    const extension = vscode.extensions.getExtension("erlang-dev-kit.erlang-dev-kit");
    assert.ok(extension, "extension should be discoverable by id");

    const debuggers = extension.packageJSON.contributes?.debuggers as
      Array<{ type: string; label: string; languages?: string[] }> | undefined;
    const edbDebugger = debuggers?.find((debugger_) => debugger_.type === EDB_DEBUG_TYPE);
    assert.ok(edbDebugger, "erlang-edb debugger should be contributed");
    assert.ok(edbDebugger.languages?.includes("erlang"));

    const breakpoints = extension.packageJSON.contributes?.breakpoints as
      Array<{ language: string }> | undefined;
    assert.ok(
      breakpoints?.some((bp) => bp.language === "erlang"),
      "erlang breakpoints should be contributed",
    );
  });

  test("registers the edb install command", async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(
      commands.includes("erlangDevKit.edb.install"),
      "erlangDevKit.edb.install should be registered",
    );
  });

  test("lets the user set a breakpoint in an .erl file via the public breakpoints API", async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspaceFolder, "the hello_app fixture should be open");

    const fileUri = vscode.Uri.file(
      path.join(workspaceFolder.uri.fsPath, "src", "hello_app_app.erl"),
    );
    const breakpoint = new vscode.SourceBreakpoint(
      new vscode.Location(fileUri, new vscode.Position(0, 0)),
    );

    vscode.debug.addBreakpoints([breakpoint]);
    try {
      assert.ok(
        vscode.debug.breakpoints.some((bp) => bp.id === breakpoint.id),
        "the breakpoint set through the gutter's API should be tracked",
      );
    } finally {
      vscode.debug.removeBreakpoints([breakpoint]);
    }
  });

  test("the F5/attach pipeline reaches our resolver and aborts cleanly without edb installed", async () => {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(workspaceFolder, "the hello_app fixture should be open");

    // edb isn't installed in this environment; resolveDebugConfiguration shows an
    // ActionableError and aborts instead of letting VS Code try (and fail loudly) to spawn an
    // adapter. Stub the notification so the headless test doesn't wait on a user click.
    const original = vscode.window.showErrorMessage;
    (vscode.window as { showErrorMessage: typeof original }).showErrorMessage = (async () =>
      undefined) as typeof original;

    try {
      const started = await vscode.debug.startDebugging(workspaceFolder, {
        type: EDB_DEBUG_TYPE,
        request: "attach",
        name: "Integration test attach",
        config: {
          node: "devel@localhost",
          cookie: "test-cookie",
          cwd: workspaceFolder.uri.fsPath,
        },
      });
      assert.strictEqual(
        started,
        false,
        "starting a session should fail cleanly when edb isn't installed",
      );
    } finally {
      (vscode.window as { showErrorMessage: typeof original }).showErrorMessage = original;
    }
  });
});
