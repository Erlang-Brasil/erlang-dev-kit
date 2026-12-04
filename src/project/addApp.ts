import * as vscode from "vscode";
import { runProcess } from "../core/process.js";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import { validateProjectName } from "./validateProjectName.js";

/**
 * Adds a new OTP application under `<project>/apps/<name>` — the umbrella layout rebar3's
 * "release" template creates. `rebar3 new app` always writes to the current directory (there's
 * no flag to target a subfolder directly), so this runs it with `cwd` set to `apps/`.
 */
export async function runAddAppCommand(toolchain: Toolchain, logger: LoggerLike): Promise<void> {
  if (!(await requireTrustedWorkspace(logger))) {
    return;
  }
  const rebar3 = await requireRebar3(toolchain, logger);
  if (!rebar3) {
    return;
  }

  const folder = await pickWorkspaceFolder();
  if (!folder) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("No folder is open."),
        vscode.l10n.t("Open the umbrella project's folder first."),
      ),
      logger,
    );
    return;
  }

  const name = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("New application name"),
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

  const appsUri = vscode.Uri.joinPath(folder.uri, "apps");
  const appUri = vscode.Uri.joinPath(appsUri, name);
  if (await exists(appUri)) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("A folder named {0} already exists there.", name),
        vscode.l10n.t("Choose a different name."),
      ),
      logger,
    );
    return;
  }

  await vscode.workspace.fs.createDirectory(appsUri);

  const result = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t("Creating application: {0}", name),
    },
    () =>
      runProcess(rebar3.path, ["new", "app", `name=${name}`], {
        cwd: appsUri.fsPath,
        logger,
        timeoutMs: 60_000,
      }),
  );

  if (result.exitCode !== 0) {
    logger.error(`rebar3 new app failed (exit ${String(result.exitCode)}): ${result.stderr}`);
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("Could not create the application."),
        result.stderr.trim() ||
          vscode.l10n.t("rebar3 exited with an error; see the Erlang Dev Kit output channel."),
      ),
      logger,
    );
    return;
  }

  logger.info(`Created app "${name}" at ${appUri.fsPath}`);

  const rootConfigUri = vscode.Uri.joinPath(folder.uri, "rebar.config");
  if (await exists(rootConfigUri)) {
    const document = await vscode.workspace.openTextDocument(rootConfigUri);
    await vscode.window.showTextDocument(document);
  }
  await vscode.window.showInformationMessage(
    vscode.l10n.t(
      "Created {0} under apps/. Add it to the relx release's app list in rebar.config if it should be part of a release.",
      name,
    ),
  );
}

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}
