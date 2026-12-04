import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireErl, requireTrustedWorkspace } from "../toolchain/guards.js";
import { looksLikeLongname } from "./observerBackend.js";
import { ObserverPanel } from "./observerPanel.js";

const NODE_STATE_KEY = "erlangDevKit.observer.lastNode";
const COOKIE_STATE_KEY = "erlangDevKit.observer.lastCookie";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const command = vscode.commands.registerCommand("erlangDevKit.observer.open", () =>
    openObserver(context, deps),
  );
  context.subscriptions.push(command);
  return command;
}

async function openObserver(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): Promise<void> {
  if (!(await requireTrustedWorkspace(deps.logger))) {
    return;
  }
  if (!(await requireErl(deps.toolchain, deps.logger))) {
    return;
  }

  const lastNode = context.workspaceState.get<string>(NODE_STATE_KEY, "devel@localhost");
  const nodeName = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("Node to observe (shortname only, e.g. devel@localhost)"),
    value: lastNode,
  });
  if (!nodeName) {
    return;
  }
  if (looksLikeLongname(nodeName)) {
    void vscode.window.showErrorMessage(
      vscode.l10n.t("This node name looks like a longname — only shortnames are supported."),
    );
    return;
  }

  const lastCookie = context.workspaceState.get<string>(COOKIE_STATE_KEY, "my-cookie");
  const cookie = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("The node's cookie"),
    value: lastCookie,
    password: false,
  });
  if (!cookie) {
    return;
  }

  await context.workspaceState.update(NODE_STATE_KEY, nodeName);
  await context.workspaceState.update(COOKIE_STATE_KEY, cookie);

  await ObserverPanel.open(nodeName, cookie, deps.toolchain, deps.logger);
}
