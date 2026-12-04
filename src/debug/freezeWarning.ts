import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";

const FREEZE_WARNING_SHOWN_KEY = "erlangDevKit.debug.freezeWarningShown";

/**
 * edb freezes the whole node — every process, not just the one that hit the breakpoint — until
 * you resume (AGENTS.md §2). Shown once per installation so users with timers or external
 * connections on the debuggee node aren't surprised the first time they hit a breakpoint.
 */
export async function warnAboutNodeFreeze(
  context: vscode.ExtensionContext,
  logger: LoggerLike,
): Promise<void> {
  if (context.globalState.get<boolean>(FREEZE_WARNING_SHOWN_KEY)) {
    return;
  }

  const dontShowAgain = vscode.l10n.t("Don't Show Again");
  const choice = await vscode.window.showInformationMessage(
    vscode.l10n.t(
      "edb pauses the whole Erlang node at a breakpoint, not just the process that hit it — timers and external connections on that node pause too until you resume.",
    ),
    dontShowAgain,
  );
  if (choice === dontShowAgain) {
    await context.globalState.update(FREEZE_WARNING_SHOWN_KEY, true);
  }
  logger.debug("Shown the edb node-freeze warning.");
}
