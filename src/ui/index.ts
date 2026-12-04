import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { SidebarViewProvider } from "./sidebarViewProvider.js";
import { createStatusBarItem, updateStatusBarItem } from "./statusBar.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const sidebar = new SidebarViewProvider(deps.toolchain, deps.logger);
  const statusBarItem = createStatusBarItem();

  const disposables: vscode.Disposable[] = [
    vscode.window.registerWebviewViewProvider(SidebarViewProvider.viewType, sidebar),
    statusBarItem,
    deps.toolchain.onDidChangeDiagnosis((diagnosis) => {
      sidebar.update(diagnosis);
      updateStatusBarItem(statusBarItem, diagnosis);
    }),
  ];

  const existingDiagnosis = deps.toolchain.getDiagnosis();
  if (existingDiagnosis) {
    updateStatusBarItem(statusBarItem, existingDiagnosis);
  }

  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}
