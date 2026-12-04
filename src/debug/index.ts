import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { createEdbDebugAdapterDescriptorFactory } from "./debugAdapterDescriptorFactory.js";
import {
  EDB_DEBUG_TYPE,
  createEdbDebugConfigurationProvider,
} from "./debugConfigurationProvider.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const configurationProvider = createEdbDebugConfigurationProvider({ ...deps, context });
  const descriptorFactory = createEdbDebugAdapterDescriptorFactory(deps);

  const disposables: vscode.Disposable[] = [
    // Default trigger: seeds a brand-new launch.json when the workspace has none yet.
    vscode.debug.registerDebugConfigurationProvider(EDB_DEBUG_TYPE, configurationProvider),
    // Dynamic trigger: surfaces the same configurations in the F5 quick pick without requiring
    // a launch.json at all — the happy path from AGENTS.md §4 ("F5 sem launch.json").
    vscode.debug.registerDebugConfigurationProvider(
      EDB_DEBUG_TYPE,
      configurationProvider,
      vscode.DebugConfigurationProviderTriggerKind.Dynamic,
    ),
    vscode.debug.registerDebugAdapterDescriptorFactory(EDB_DEBUG_TYPE, descriptorFactory),
  ];
  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}
