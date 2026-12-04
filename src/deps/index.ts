import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { DepsViewProvider } from "./depsViewProvider.js";
import { searchPackages } from "./hex.js";
import { addDependency, listDependencies, removeDependency } from "./rebarConfigDeps.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const provider = new DepsViewProvider(deps.toolchain, deps.logger);

  const disposables: vscode.Disposable[] = [
    vscode.window.registerWebviewViewProvider(DepsViewProvider.viewType, provider),
    vscode.commands.registerCommand("erlangDevKit.deps.add", () => addViaPalette(deps)),
    vscode.commands.registerCommand("erlangDevKit.deps.remove", () => removeViaPalette(deps)),
  ];

  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}

async function addViaPalette(deps: { toolchain: Toolchain; logger: LoggerLike }): Promise<void> {
  const folder = await pickWorkspaceFolder();
  if (!folder) {
    return;
  }
  const query = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("Search Hex.pm for a package to add"),
  });
  if (!query) {
    return;
  }
  const results = await searchPackages(query, deps.logger);
  if (results.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t("No packages found."));
    return;
  }
  const picked = await vscode.window.showQuickPick(
    results.map((pkg) => ({
      label: pkg.name,
      description: pkg.latestVersion,
      detail: pkg.description,
      pkg,
    })),
    { placeHolder: vscode.l10n.t("Select a package to add") },
  );
  if (!picked) {
    return;
  }
  await addDependency(folder, picked.pkg.rebarConfigText, deps.toolchain, deps.logger);
}

async function removeViaPalette(deps: { toolchain: Toolchain; logger: LoggerLike }): Promise<void> {
  const folder = await pickWorkspaceFolder();
  if (!folder) {
    return;
  }
  const installed = await listDependencies(folder, deps.toolchain, deps.logger);
  if (installed.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t("No dependencies to remove."));
    return;
  }
  const picked = await vscode.window.showQuickPick(
    installed.map((dep) => ({ label: dep.name, description: dep.text, dep })),
    { placeHolder: vscode.l10n.t("Select a dependency to remove") },
  );
  if (!picked) {
    return;
  }
  await removeDependency(folder, picked.dep.name, deps.toolchain, deps.logger);
}
