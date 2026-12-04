import * as vscode from "vscode";
import { runProcess } from "../core/process.js";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import { validateProjectName } from "./validateProjectName.js";

export type ProjectTemplate = "app" | "lib" | "release" | "escript";

interface TemplateQuickPickItem extends vscode.QuickPickItem {
  readonly template: ProjectTemplate;
}

function getTemplates(): readonly TemplateQuickPickItem[] {
  return [
    {
      template: "app",
      label: vscode.l10n.t("OTP Application"),
      description: "app",
      detail: vscode.l10n.t("Supervised application with a process tree"),
    },
    {
      template: "lib",
      label: vscode.l10n.t("OTP Library"),
      description: "lib",
      detail: vscode.l10n.t("Plain library, no processes"),
    },
    {
      template: "release",
      label: vscode.l10n.t("Umbrella / Release"),
      description: "release",
      detail: vscode.l10n.t(
        "Executable release with an apps/ folder — add more applications to it later",
      ),
    },
    {
      template: "escript",
      label: vscode.l10n.t("Escript"),
      description: "escript",
      detail: vscode.l10n.t("Single self-contained executable script"),
    },
  ];
}

export async function runNewProjectCommand(
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<void> {
  if (!(await requireTrustedWorkspace(logger))) {
    return;
  }
  const rebar3 = await requireRebar3(toolchain, logger);
  if (!rebar3) {
    return;
  }

  const picked = await vscode.window.showQuickPick(getTemplates(), {
    placeHolder: vscode.l10n.t("Select a project template"),
  });
  if (!picked) {
    return;
  }

  const name = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("Project name"),
    placeHolder: "my_app",
    validateInput: (value) => {
      const error = validateProjectName(value);
      if (error === "empty") {
        return vscode.l10n.t("Name cannot be empty.");
      }
      if (error === "invalid") {
        return vscode.l10n.t(
          "Use lowercase letters, numbers and underscores, starting with a letter.",
        );
      }
      return undefined;
    },
  });
  if (!name) {
    return;
  }

  const parentFolders = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: vscode.l10n.t("Select Folder"),
    title: vscode.l10n.t("Choose where to create the project"),
  });
  const parentUri = parentFolders?.[0];
  if (!parentUri) {
    return;
  }

  const projectUri = vscode.Uri.joinPath(parentUri, name);
  if (await exists(projectUri)) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("A folder named {0} already exists there.", name),
        vscode.l10n.t("Choose a different name or folder."),
      ),
      logger,
    );
    return;
  }

  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t(
        "Creating {0} project: {1}",
        picked.description ?? picked.template,
        name,
      ),
    },
    () =>
      runProcess(rebar3.path, ["new", picked.template, `name=${name}`], {
        cwd: parentUri.fsPath,
        logger,
        timeoutMs: 60_000,
      }),
  );

  if (result.exitCode !== 0) {
    logger.error(`rebar3 new failed (exit ${String(result.exitCode)}): ${result.stderr}`);
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("Could not create the project."),
        result.stderr.trim() ||
          vscode.l10n.t("rebar3 exited with an error; see the Erlang Dev Kit output channel."),
      ),
      logger,
    );
    return;
  }

  logger.info(`Created ${picked.template} project "${name}" at ${projectUri.fsPath}`);

  await addEdbDebugProfile(vscode.Uri.joinPath(projectUri, "rebar.config"), logger);
  await addStarterTest(projectUri, picked.template, name, logger);

  const hasOpenWorkspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
  await vscode.commands.executeCommand("vscode.openFolder", projectUri, {
    forceNewWindow: hasOpenWorkspace,
  });
}

/**
 * edb requires `beam_debug_info` and `beam_debug_stack` in the `test` profile's `erl_opts` to set
 * breakpoints at all — without them, edb's own server crashes trying to set one (confirmed
 * against a real build: a plain `debug_info`-only compile makes `setBreakpoints`/
 * `setFunctionBreakpoints` fail outright). `rebar3 new` never emits a `profiles` block on its
 * own, so appending one here is safe — a hand-written rebar.config that already has one is left
 * untouched, since this only runs right after a fresh scaffold.
 */
async function addEdbDebugProfile(rebarConfigUri: vscode.Uri, logger: LoggerLike): Promise<void> {
  try {
    const document = await vscode.workspace.openTextDocument(rebarConfigUri);
    if (document.getText().includes("profiles")) {
      return;
    }
    const edit = new vscode.WorkspaceEdit();
    edit.insert(
      rebarConfigUri,
      document.lineAt(document.lineCount - 1).range.end,
      "\n\n{profiles, [\n    {test, [\n        {erl_opts, [debug_info, beam_debug_info, beam_debug_stack]}\n    ]}\n]}.\n",
    );
    await vscode.workspace.applyEdit(edit);
    await document.save();
  } catch (error) {
    logger.warn(`Could not add the edb debug profile to rebar.config: ${String(error)}`);
  }
}

/**
 * `rebar3 new` never scaffolds a `test/` folder on its own (confirmed against a real
 * `rebar3 new app|lib|release|escript` run) — without one, the Testing view has nothing to show
 * right after `New Project`, which breaks the happy path's "Testar" step (AGENTS.md §4 item 8).
 * Adds one trivial, always-passing EUnit test so Run/Debug/Coverage have something real to act
 * on immediately; confirmed with a real `rebar3 eunit` that it compiles and passes, for both the
 * plain layout (`test/<name>_tests.erl`) and the umbrella one from the Release template
 * (`apps/<name>/test/<name>_tests.erl`, matching `testing/testController.ts`'s `findAppRoots`).
 */
export async function addStarterTest(
  projectUri: vscode.Uri,
  template: ProjectTemplate,
  name: string,
  logger: LoggerLike,
): Promise<void> {
  const appRoot =
    template === "release" ? vscode.Uri.joinPath(projectUri, "apps", name) : projectUri;
  const testUri = vscode.Uri.joinPath(appRoot, "test", `${name}_tests.erl`);
  const content = `-module(${name}_tests).

-include_lib("eunit/include/eunit.hrl").

sanity_test() ->
    ?assertEqual(2, 1 + 1).
`;
  try {
    await vscode.workspace.fs.writeFile(testUri, Buffer.from(content, "utf8"));
  } catch (error) {
    logger.warn(`Could not write the starter EUnit test: ${String(error)}`);
  }
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
