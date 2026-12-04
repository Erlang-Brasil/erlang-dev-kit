import * as vscode from "vscode";

const SHOWN_STATE_KEY = "erlangDevKit.walkthrough.shown";

/**
 * Opens the "Get Started with Erlang" walkthrough once, the first time the extension ever
 * activates on this machine (AGENTS.md §4 item 1) — tracked in `globalState` so it doesn't come
 * back on every workspace, only the very first one.
 */
export function showOnFirstActivation(context: vscode.ExtensionContext): void {
  if (context.globalState.get<boolean>(SHOWN_STATE_KEY, false)) {
    return;
  }
  void context.globalState.update(SHOWN_STATE_KEY, true);
  void vscode.commands.executeCommand(
    "workbench.action.openWalkthrough",
    `${context.extension.id}#erlangDevKit.gettingStarted`,
  );
}
