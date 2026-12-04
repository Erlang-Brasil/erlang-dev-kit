import * as vscode from "vscode";
import type { LoggerLike } from "./logger.js";

export interface ActionableErrorAction {
  readonly label: string;
  readonly run: () => void | Thenable<void>;
}

/**
 * An error meant to reach the user. `reason` and `actions` are shown verbatim in a
 * notification instead of a raw stack trace (AGENTS.md §1.4).
 */
export class ActionableError extends Error {
  readonly reason: string;
  readonly actions: readonly ActionableErrorAction[];

  constructor(message: string, reason: string, actions: readonly ActionableErrorAction[] = []) {
    super(message);
    this.name = "ActionableError";
    this.reason = reason;
    this.actions = actions;
  }
}

export async function showActionableError(
  error: ActionableError,
  logger: LoggerLike,
): Promise<void> {
  logger.error(`${error.message} — ${error.reason}`);

  const labels = error.actions.map((action) => action.label);
  const choice = await vscode.window.showErrorMessage(
    `${error.message} ${error.reason}`,
    ...labels,
  );
  const action = error.actions.find((candidate) => candidate.label === choice);
  if (action) {
    await action.run();
  }
}
