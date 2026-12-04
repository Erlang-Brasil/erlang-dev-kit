import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";

/**
 * Other extensions that also speak Erlang over LSP/DAP. AGENTS.md §6: never run two language
 * servers on the same file — the editor can't tell which one should win, so both just end up
 * fighting over diagnostics and completion.
 */
const CONFLICTING_EXTENSION_IDS = [
  "erlang-language-platform.erlang-language-platform",
  "erlang-ls.erlang-ls",
  "pgourlain.erlang",
];

export function findActiveConflictingExtensions(): string[] {
  return CONFLICTING_EXTENSION_IDS.filter((id) => vscode.extensions.getExtension(id)?.isActive);
}

/** Warns if another Erlang extension is already active. Never blocks startup. */
export async function warnAboutConflicts(logger: LoggerLike): Promise<void> {
  const active = findActiveConflictingExtensions();
  if (active.length === 0) {
    return;
  }
  logger.warn(`Potentially conflicting Erlang extensions are active: ${active.join(", ")}`);

  await showConflictWarning(
    vscode.l10n.t(
      "Erlang Dev Kit's language features may conflict with other active Erlang extensions ({0}). For the best experience, disable one of them.",
      active.join(", "),
    ),
    active,
  );
}

/**
 * Same conflict, debugging-specific wording: `pgourlain.erlang` contributes its own `"erlang"`
 * debugger with a *static* `initialConfigurations` entry ("Launch erlang"), so it shows up
 * alongside our "Erlang (edb)" entries in the F5 debugger picker the moment both extensions are
 * active — confirmed against a real install. Picking theirs silently runs its old bridge
 * debugger instead of edb, which looks from the outside like "F5 did nothing."
 */
export async function warnAboutDebugConflicts(logger: LoggerLike): Promise<void> {
  const active = findActiveConflictingExtensions();
  if (active.length === 0) {
    return;
  }
  logger.warn(`Potentially conflicting Erlang debuggers are active: ${active.join(", ")}`);

  await showConflictWarning(
    vscode.l10n.t(
      'Another active Erlang extension ({0}) also provides an Erlang debugger. When the debug picker shows more than one "Erlang" entry, pick "Erlang (edb)" — the other one uses a different debugger entirely.',
      active.join(", "),
    ),
    active,
  );
}

async function showConflictWarning(message: string, active: readonly string[]): Promise<void> {
  const show = vscode.l10n.t("Show Conflicting Extensions");
  const choice = await vscode.window.showWarningMessage(message, show);
  if (choice === show) {
    await vscode.commands.executeCommand(
      "workbench.extensions.action.showExtensionsWithIds",
      active,
    );
  }
}
