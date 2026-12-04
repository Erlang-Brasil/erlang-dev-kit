import * as vscode from "vscode";
import { createLogger } from "./core/logger.js";
import { createToolchain, register as registerToolchain } from "./toolchain/index.js";
import { register as registerDebug } from "./debug/index.js";
import { register as registerDeps } from "./deps/index.js";
import { register as registerFormat } from "./format/index.js";
import { register as registerLsp } from "./lsp/index.js";
import { register as registerObserver } from "./observer/index.js";
import { register as registerProject } from "./project/index.js";
import { register as registerRebar } from "./rebar/index.js";
import { register as registerShell } from "./shell/index.js";
import { register as registerTesting } from "./testing/index.js";
import { register as registerUi } from "./ui/index.js";
import { showOnFirstActivation } from "./ui/walkthrough.js";

export function activate(context: vscode.ExtensionContext): void {
  const logger = createLogger();
  context.subscriptions.push(logger.channel);
  logger.info("Erlang Dev Kit is now active.");

  const toolchain = createToolchain(logger, context.globalStorageUri.fsPath);
  context.subscriptions.push(toolchain);

  context.subscriptions.push(registerToolchain(context, { toolchain, logger }));
  context.subscriptions.push(registerDebug(context, { toolchain, logger }));
  context.subscriptions.push(registerDeps(context, { toolchain, logger }));
  context.subscriptions.push(registerFormat(context, { toolchain, logger }));
  context.subscriptions.push(registerLsp(context, { toolchain, logger }));
  context.subscriptions.push(registerObserver(context, { toolchain, logger }));
  context.subscriptions.push(registerProject(context, { toolchain, logger }));
  context.subscriptions.push(registerRebar(context, { toolchain, logger }));
  context.subscriptions.push(registerShell(context, { toolchain, logger }));
  context.subscriptions.push(registerTesting(context, { toolchain, logger }));
  context.subscriptions.push(registerUi(context, { toolchain, logger }));

  showOnFirstActivation(context);

  // Plug and play: check the toolchain in the background on startup, no command needed.
  void toolchain.refreshDiagnosis();
}

export function deactivate(): void {
  // Nothing to tear down: all cleanup happens via context.subscriptions.
}
