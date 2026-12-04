import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import { listUmbrellaApps } from "../rebar/umbrella.js";

const PROFILE_PRESETS = ["dev", "hml", "prd"];

export interface ShellPreset {
  /** `undefined` means "all applications". Ignored outside an umbrella project. */
  readonly appName?: string;
  /** `undefined` runs plain `rebar3 shell`, with no `rebar3 as <profile>` wrapper. */
  readonly profile?: string;
}

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const disposable = vscode.commands.registerCommand(
    "erlangDevKit.shell.open",
    (preset?: ShellPreset) => openShell(deps.toolchain, deps.logger, preset),
  );
  context.subscriptions.push(disposable);
  return disposable;
}

/**
 * Opens (or reuses) a terminal running `rebar3 shell`.
 *
 * With no `preset`, this is the command-palette entry point: plain projects just get
 * `rebar3 shell`; umbrella projects (an `apps/` folder) are asked which app(s) and profile to
 * use. The sidebar instead already shows that choice persistently and passes it as `preset`,
 * skipping the prompts entirely.
 */
async function openShell(
  toolchain: Toolchain,
  logger: LoggerLike,
  preset?: ShellPreset,
): Promise<void> {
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
        vscode.l10n.t("Open the folder with your rebar3 project first."),
      ),
      logger,
    );
    return;
  }

  let appName: string | undefined;
  let profile: string | undefined;

  if (preset) {
    appName = preset.appName;
    profile = preset.profile;
  } else {
    // Plain (non-umbrella) projects keep today's zero-friction behaviour: just `rebar3 shell`.
    // Umbrella projects (an `apps/` folder, from the "release" template) get asked what to run.
    const apps = await listUmbrellaApps(folder.uri);
    if (apps && apps.length > 0) {
      if (apps.length > 1) {
        const allApps = vscode.l10n.t("All applications");
        const picked = await vscode.window.showQuickPick([allApps, ...apps], {
          placeHolder: vscode.l10n.t("Which applications should the shell start?"),
        });
        if (!picked) {
          return;
        }
        appName = picked === allApps ? undefined : picked;
      }

      profile = await pickProfile();
      if (!profile) {
        return;
      }
    }
  }

  const args = profile ? ["as", profile, "shell"] : ["shell"];
  if (appName) {
    args.push("--apps", appName);
  }

  const terminalName = profile
    ? `rebar3 shell (${profile}${appName ? `, ${appName}` : ""})`
    : "rebar3 shell";

  const existing = vscode.window.terminals.find((terminal) => terminal.name === terminalName);
  if (existing) {
    existing.show();
    return;
  }

  const terminal = vscode.window.createTerminal({
    name: terminalName,
    shellPath: rebar3.path,
    shellArgs: args,
    cwd: folder.uri,
  });
  terminal.show();
}

async function pickProfile(): Promise<string | undefined> {
  const custom = vscode.l10n.t("Custom…");
  const picked = await vscode.window.showQuickPick([...PROFILE_PRESETS, custom], {
    placeHolder: vscode.l10n.t("Which profile should rebar3 use?"),
  });
  if (!picked) {
    return undefined;
  }
  if (picked !== custom) {
    return picked;
  }
  return vscode.window.showInputBox({
    prompt: vscode.l10n.t("Profile name"),
    placeHolder: "staging",
  });
}
