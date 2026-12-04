import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "./index.js";
import type { ToolResolution } from "./types.js";

/** Shows the standard "untrusted workspace" error and returns whether it's safe to proceed. */
export async function requireTrustedWorkspace(logger: LoggerLike): Promise<boolean> {
  if (vscode.workspace.isTrusted) {
    return true;
  }
  await showActionableError(
    new ActionableError(
      vscode.l10n.t("Can't run rebar3 in an untrusted workspace."),
      vscode.l10n.t("Erlang Dev Kit does not run rebar3 until you trust this workspace."),
      [
        {
          label: vscode.l10n.t("Manage Workspace Trust"),
          run: () => vscode.commands.executeCommand("workbench.trust.manage"),
        },
      ],
    ),
    logger,
  );
  return false;
}

/** Resolves rebar3, or shows the standard "not found" error and returns `undefined`. */
export async function requireRebar3(
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<Extract<ToolResolution, { found: true }> | undefined> {
  const rebar3 = await toolchain.resolve("rebar3");
  if (rebar3.found) {
    return rebar3;
  }
  await showActionableError(
    new ActionableError(
      vscode.l10n.t("rebar3 was not found."),
      vscode.l10n.t("Install it or point to it in Settings, then try again."),
      [
        {
          label: vscode.l10n.t("Open Settings"),
          run: () =>
            vscode.commands.executeCommand(
              "workbench.action.openSettings",
              "erlangDevKit.toolchain.rebar3Path",
            ),
        },
      ],
    ),
    logger,
  );
  return undefined;
}

/** Resolves erl, or shows the standard "not found" error and returns `undefined`. */
export async function requireErl(
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<Extract<ToolResolution, { found: true }> | undefined> {
  const erl = await toolchain.resolve("erl");
  if (erl.found) {
    return erl;
  }
  await showActionableError(
    new ActionableError(
      vscode.l10n.t("Erlang/OTP was not found."),
      vscode.l10n.t("Install it or point to it in Settings, then try again."),
      [
        {
          label: vscode.l10n.t("Open Settings"),
          run: () =>
            vscode.commands.executeCommand(
              "workbench.action.openSettings",
              "erlangDevKit.toolchain.erlPath",
            ),
        },
      ],
    ),
    logger,
  );
  return undefined;
}

/** Resolves edb, or shows the standard "not found" error (offering the installer) and returns `undefined`. */
export async function requireEdb(
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<Extract<ToolResolution, { found: true }> | undefined> {
  const edb = await toolchain.resolve("edb");
  if (edb.found) {
    return edb;
  }
  await showActionableError(
    new ActionableError(
      vscode.l10n.t("edb was not found."),
      vscode.l10n.t("Install it or point to it in Settings, then try again."),
      [
        {
          label: vscode.l10n.t("Install"),
          run: () => vscode.commands.executeCommand("erlangDevKit.edb.install"),
        },
      ],
    ),
    logger,
  );
  return undefined;
}
