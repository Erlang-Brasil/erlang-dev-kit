import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import {
  REBAR3_TASK_TYPE,
  Rebar3TaskProvider,
  hasRebarConfig,
  type Rebar3TaskDefinition,
} from "./taskProvider.js";
import { register as registerRelease } from "./release.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const disposables: vscode.Disposable[] = [
    vscode.tasks.registerTaskProvider(
      REBAR3_TASK_TYPE,
      new Rebar3TaskProvider(deps.toolchain, deps.logger),
    ),
    vscode.commands.registerCommand("erlangDevKit.rebar.compile", (appName?: string) =>
      runCompile(deps.toolchain, deps.logger, appName),
    ),
    registerRelease(deps),
  ];
  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}

/**
 * Compiles the whole project (`appName` omitted/undefined), or just one umbrella app.
 *
 * rebar3's `compile` has no `--app` flag to scope it (unlike `shell`'s `--apps`), but running it
 * with `cwd` inside `apps/<name>` does the same thing in practice — confirmed against a real
 * umbrella: it only touches that app, in its own separate `_build`. That separate build means
 * it's a fast local check of that app's code, not a step that feeds the umbrella's shared build —
 * worth knowing, but still what you want when you're iterating on one app in isolation.
 */
async function runCompile(
  toolchain: Toolchain,
  logger: LoggerLike,
  appName?: string,
): Promise<void> {
  if (!appName) {
    await runRebarTask("compile", toolchain, logger);
    return;
  }

  if (!(await requireTrustedWorkspace(logger))) {
    return;
  }
  const rebar3 = await requireRebar3(toolchain, logger);
  if (!rebar3) {
    return;
  }
  const folder = await pickWorkspaceFolder();
  if (!folder) {
    return;
  }

  const definition: Rebar3TaskDefinition = {
    type: REBAR3_TASK_TYPE,
    task: "compile",
    args: ["compile"],
  };
  const execution = new vscode.ProcessExecution(rebar3.path, ["compile"], {
    cwd: vscode.Uri.joinPath(folder.uri, "apps", appName).fsPath,
  });
  const task = new vscode.Task(
    definition,
    folder,
    `rebar3 compile (${appName})`,
    "rebar3",
    execution,
    ["$rebar3-compile"],
  );
  task.group = vscode.TaskGroup.Build;
  await vscode.tasks.executeTask(task);
}

/**
 * Runs one of the tasks {@link Rebar3TaskProvider} provides, found by its `task` id.
 * Checks each precondition itself instead of reporting `provideTasks`'s empty result generically,
 * so the user sees exactly which of trust / rebar3 / rebar.config is missing (AGENTS.md §1.4).
 */
export async function runRebarTask(
  task: string,
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<void> {
  if (!(await requireTrustedWorkspace(logger))) {
    return;
  }
  if (!(await requireRebar3(toolchain, logger))) {
    return;
  }

  const folders = vscode.workspace.workspaceFolders ?? [];
  const hasAnyRebarConfig = (await Promise.all(folders.map(hasRebarConfig))).some(Boolean);
  if (!hasAnyRebarConfig) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No rebar.config was found in this workspace."),
        vscode.l10n.t("Open the folder that contains your rebar3 project."),
      ),
      logger,
    );
    return;
  }

  const tasks = await vscode.tasks.fetchTasks({ type: REBAR3_TASK_TYPE });
  const match = tasks.find(
    (candidate) => (candidate.definition as Rebar3TaskDefinition).task === task,
  );
  if (!match) {
    logger.warn(
      `rebar3 ${task} task unavailable even though trust, rebar3 and rebar.config all check out.`,
    );
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No rebar3 {0} task is available.", task),
        vscode.l10n.t("See the Erlang Dev Kit output channel for details."),
      ),
      logger,
    );
    return;
  }
  await vscode.tasks.executeTask(match);
}
