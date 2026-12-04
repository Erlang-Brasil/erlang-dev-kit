import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { runAddAppCommand } from "./addApp.js";
import { runNewProjectCommand } from "./newProject.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const disposables: vscode.Disposable[] = [
    vscode.commands.registerCommand("erlangDevKit.project.new", () =>
      runNewProjectCommand(deps.toolchain, deps.logger),
    ),
    vscode.commands.registerCommand("erlangDevKit.project.addApp", () =>
      runAddAppCommand(deps.toolchain, deps.logger),
    ),
  ];
  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}
