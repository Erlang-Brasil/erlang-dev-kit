import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { runProcess } from "../core/process.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireErl, requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import { hasRebarConfig, REBAR3_TASK_TYPE, type Rebar3TaskDefinition } from "./taskProvider.js";

export function register(deps: { toolchain: Toolchain; logger: LoggerLike }): vscode.Disposable {
  return vscode.commands.registerCommand("erlangDevKit.release.run", () =>
    runRelease(deps.toolchain, deps.logger),
  );
}

function escapeErlangString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Reads the release name from `rebar.config`'s `{relx, [{release, {Name, Vsn}, Apps}, ...]}`
 * form via a real `file:consult/1` — never regex a rebar.config (AGENTS.md §6). Returns
 * `undefined` both when there's no `relx`/`release` form and when the file isn't a plain
 * consultable term list (e.g. a `rebar.config.script`), since either way there's nothing safe
 * to read a release name from.
 */
function buildReleaseNameScript(rebarConfigPath: string): string {
  const path = escapeErlangString(rebarConfigPath);
  return `
    Name = try
      {ok, Terms} = file:consult("${path}"),
      Relx = proplists:get_value(relx, Terms, []),
      case lists:keyfind(release, 1, Relx) of
        {release, {N, _Vsn}, _Apps} -> atom_to_list(N);
        _ -> ""
      end
    catch _:_ -> ""
    end,
    io:format("~s", [Name]),
    halt().
  `;
}

export async function findReleaseName(
  erlPath: string,
  rebarConfigPath: string,
  logger: LoggerLike,
): Promise<string | undefined> {
  const result = await runProcess(
    erlPath,
    ["-noshell", "-eval", buildReleaseNameScript(rebarConfigPath)],
    { logger, timeoutMs: 10_000 },
  );
  const name = result.stdout.trim();
  return name.length > 0 ? name : undefined;
}

async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

/** Runs a task to completion and resolves its exit code, instead of the fire-and-forget default. */
function runTaskAndWaitForExit(task: vscode.Task): Promise<number | undefined> {
  return new Promise((resolve) => {
    const subscription = vscode.tasks.onDidEndTaskProcess((event) => {
      if (event.execution.task === task) {
        subscription.dispose();
        resolve(event.exitCode);
      }
    });
    void vscode.tasks.executeTask(task);
  });
}

/**
 * Runs `rebar3 release`'s own task (so build errors still land in the Problems panel, same as
 * `Ctrl+Shift+B`) and waits for it to finish, instead of a parallel `runProcess` call.
 */
async function buildRelease(folder: vscode.WorkspaceFolder, logger: LoggerLike): Promise<boolean> {
  const tasks = await vscode.tasks.fetchTasks({ type: REBAR3_TASK_TYPE });
  const match = tasks.find(
    (candidate) =>
      (candidate.definition as Rebar3TaskDefinition).task === "release" &&
      candidate.scope === folder,
  );
  if (!match) {
    logger.warn("rebar3 release task unavailable even though trust and rebar3 both check out.");
    return false;
  }
  const exitCode = await runTaskAndWaitForExit(match);
  return exitCode === 0;
}

async function runRelease(toolchain: Toolchain, logger: LoggerLike): Promise<void> {
  if (!(await requireTrustedWorkspace(logger))) {
    return;
  }
  const rebar3 = await requireRebar3(toolchain, logger);
  if (!rebar3) {
    return;
  }
  const erl = await requireErl(toolchain, logger);
  if (!erl) {
    return;
  }

  const folder = await pickWorkspaceFolder();
  if (!folder) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No folder is open."),
        vscode.l10n.t("Open the folder with your rebar3 project first."),
      ),
      logger,
    );
    return;
  }
  if (!(await hasRebarConfig(folder))) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No rebar.config was found in this workspace."),
        vscode.l10n.t("Open the folder that contains your rebar3 project."),
      ),
      logger,
    );
    return;
  }

  const rebarConfigPath = vscode.Uri.joinPath(folder.uri, "rebar.config").fsPath;
  const releaseName = await findReleaseName(erl.path, rebarConfigPath, logger);
  if (!releaseName) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No relx release was found in rebar.config."),
        vscode.l10n.t(
          "Add a {relx, [{release, {name, vsn}, Apps}]} section, or start a project from the Umbrella / Release template.",
        ),
      ),
      logger,
    );
    return;
  }

  const relDir = vscode.Uri.joinPath(folder.uri, "_build", "default", "rel", releaseName);
  const binName = process.platform === "win32" ? `${releaseName}.cmd` : releaseName;
  const binUri = vscode.Uri.joinPath(relDir, "bin", binName);

  if (!(await fileExists(binUri))) {
    const built = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: vscode.l10n.t("Building release {0}…", releaseName),
      },
      () => buildRelease(folder, logger),
    );
    if (!built || !(await fileExists(binUri))) {
      await showActionableError(
        new ActionableError(
          vscode.l10n.t("Could not build the release."),
          vscode.l10n.t(
            "rebar3 release exited with an error; see the Erlang Dev Kit output channel.",
          ),
        ),
        logger,
      );
      return;
    }
  }

  const terminalName = `release ${releaseName}`;
  const existing = vscode.window.terminals.find((terminal) => terminal.name === terminalName);
  if (existing) {
    existing.show();
    return;
  }

  const terminal = vscode.window.createTerminal({
    name: terminalName,
    shellPath: binUri.fsPath,
    shellArgs: ["console"],
    cwd: folder.uri,
  });
  terminal.show();
}
