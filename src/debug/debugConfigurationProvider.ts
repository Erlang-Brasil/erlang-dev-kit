import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireEdb, requireTrustedWorkspace } from "../toolchain/guards.js";
import { warnAboutDebugConflicts } from "../lsp/conflictDetection.js";
import { warnAboutNodeFreeze } from "./freezeWarning.js";
import { isOtpCompatibleWithEdb } from "./otpCompatibility.js";

export const EDB_DEBUG_TYPE = "erlang-edb";

/**
 * Best-effort, read-only heuristic — a plain substring check, not a real rebar.config parse (that
 * belongs to a proper term-preserving parser, not here; AGENTS.md §6 forbids regex-*editing*
 * rebar.config, but this never writes to it). Confirmed against a real build: without
 * `beam_debug_info`/`beam_debug_stack` in the `test` profile, edb's own server throws trying to
 * set a breakpoint at all, so this is worth a warning even though it can false-negative (e.g. the
 * flags set some other way) or false-positive (the substring present but on an unrelated line).
 */
async function rebarConfigHasEdbDebugFlags(rebarConfigUri: vscode.Uri): Promise<boolean> {
  try {
    const document = await vscode.workspace.openTextDocument(rebarConfigUri);
    return document.getText().includes("beam_debug_info");
  } catch {
    return true; // no rebar.config here (e.g. an umbrella app subfolder) — don't block on a guess.
  }
}

/**
 * Default debug configurations, in the exact shape edb's own README documents under
 * "Add a launch configuration" (https://github.com/WhatsApp/edb) — `sh -c` re-execs the resolved
 * rebar3 binary with an extra `--eval` carrying the init code edb stores in
 * `EDB_DAP_DEBUGGEE_INIT`, since `ERL_AFLAGS` alone doesn't reach the node `rebar3 shell` starts.
 */
export function createEdbDebugConfigurationProvider(deps: {
  toolchain: Toolchain;
  logger: LoggerLike;
  context: vscode.ExtensionContext;
}): vscode.DebugConfigurationProvider {
  let hasWarnedAboutConflicts = false;

  return {
    async provideDebugConfigurations(): Promise<vscode.DebugConfiguration[]> {
      if (!hasWarnedAboutConflicts) {
        hasWarnedAboutConflicts = true;
        void warnAboutDebugConflicts(deps.logger);
      }

      const rebar3 = await deps.toolchain.resolve("rebar3");
      const rebar3Command = rebar3.found ? rebar3.path : "rebar3";
      return [
        {
          type: EDB_DEBUG_TYPE,
          request: "launch",
          name: vscode.l10n.t("Launch rebar3 shell"),
          runInTerminal: {
            kind: "integrated",
            title: "rebar3 shell",
            cwd: "${workspaceFolder}",
            args: [
              "sh",
              "-c",
              'exec $0 "$@" --eval="$EDB_DAP_DEBUGGEE_INIT"',
              rebar3Command,
              "as",
              "test",
              "shell",
            ],
          },
          config: {
            nameDomain: "shortnames",
            nodeInitCodeInEnvVar: "EDB_DAP_DEBUGGEE_INIT",
            timeout: 300,
          },
        },
        {
          type: EDB_DEBUG_TYPE,
          request: "attach",
          name: vscode.l10n.t("Attach to node devel@localhost"),
          config: {
            node: "devel@localhost",
            cookie: "my-cookie",
            cwd: "${workspaceFolder}",
          },
        },
      ];
    },

    async resolveDebugConfiguration(
      folder: vscode.WorkspaceFolder | undefined,
      config: vscode.DebugConfiguration,
    ): Promise<vscode.DebugConfiguration | undefined> {
      if (!(await requireTrustedWorkspace(deps.logger))) {
        return undefined;
      }
      if (!(await requireEdb(deps.toolchain, deps.logger))) {
        return undefined;
      }

      const erl = await deps.toolchain.resolve("erl");
      const otpVersion = erl.found ? erl.version : undefined;
      if (!isOtpCompatibleWithEdb(otpVersion)) {
        await showActionableError(
          new ActionableError(
            vscode.l10n.t("edb requires Erlang/OTP 28 or later."),
            vscode.l10n.t(
              "The detected Erlang/OTP version ({0}) is too old for edb.",
              otpVersion ?? vscode.l10n.t("not found"),
            ),
            [
              {
                label: vscode.l10n.t("Run Doctor"),
                run: () => vscode.commands.executeCommand("erlangDevKit.toolchain.runDoctor"),
              },
            ],
          ),
          deps.logger,
        );
        return undefined;
      }

      if (config.request === "launch" && folder) {
        const rebarConfigUri = vscode.Uri.joinPath(folder.uri, "rebar.config");
        if (!(await rebarConfigHasEdbDebugFlags(rebarConfigUri))) {
          const openFile = vscode.l10n.t("Open rebar.config");
          const continueAnyway = vscode.l10n.t("Continue Anyway");
          const choice = await vscode.window.showWarningMessage(
            vscode.l10n.t(
              "rebar.config's test profile may be missing the erl_opts edb needs (beam_debug_info, beam_debug_stack) — without them, edb can fail to set breakpoints at all.",
            ),
            openFile,
            continueAnyway,
          );
          if (choice === openFile) {
            await vscode.window.showTextDocument(rebarConfigUri);
            return undefined;
          }
        }
      }

      await warnAboutNodeFreeze(deps.context, deps.logger);
      return config;
    },
  };
}
