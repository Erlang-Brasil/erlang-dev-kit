import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "./index.js";
import type { Diagnosis } from "./types.js";

/** Runs from the command palette: refreshes the diagnosis and always tells the user the result. */
export async function runDoctorCommand(toolchain: Toolchain, logger: LoggerLike): Promise<void> {
  const diagnosis = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t("Checking Erlang toolchain…"),
    },
    () => toolchain.refreshDiagnosis(),
  );

  logDiagnosis(diagnosis, logger);
  await showDoctorNotification(diagnosis);
}

export function logDiagnosis(diagnosis: Diagnosis, logger: LoggerLike): void {
  for (const check of diagnosis.checks) {
    if (check.resolution.found) {
      logger.info(
        `${check.displayName}: ${check.resolution.path}${check.resolution.version ? ` (${check.resolution.version})` : ""}`,
      );
    } else {
      logger.warn(`${check.displayName}: not found`);
    }
  }
}

async function showDoctorNotification(diagnosis: Diagnosis): Promise<void> {
  if (diagnosis.allFound) {
    const summary = diagnosis.checks
      .map((check) =>
        check.resolution.found
          ? `${check.displayName} ${check.resolution.version ?? ""}`.trim()
          : check.displayName,
      )
      .join(", ");
    await vscode.window.showInformationMessage(vscode.l10n.t("All good: {0}.", summary));
    return;
  }

  const missing = diagnosis.checks.filter((check) => !check.resolution.found);
  const missingNames = missing.map((check) => check.displayName).join(", ");
  const firstMissing = missing[0];
  const actionLabel = firstMissing?.fixCommand
    ? vscode.l10n.t("Install")
    : vscode.l10n.t("Open Settings");
  const choice = await vscode.window.showWarningMessage(
    vscode.l10n.t(
      "Erlang Dev Kit could not find: {0}. Install it or point to it in Settings.",
      missingNames,
    ),
    actionLabel,
  );
  if (choice !== actionLabel) {
    return;
  }
  if (firstMissing?.fixCommand) {
    await vscode.commands.executeCommand(firstMissing.fixCommand);
  } else {
    await vscode.commands.executeCommand(
      "workbench.action.openSettings",
      firstMissing?.settingKey ?? "erlangDevKit.toolchain",
    );
  }
}
