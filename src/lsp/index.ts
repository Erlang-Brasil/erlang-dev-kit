import * as vscode from "vscode";
import { LanguageClient } from "vscode-languageclient/node";
import type { LanguageClientOptions, ServerOptions } from "vscode-languageclient/node";
import type { LoggerLike } from "../core/logger.js";
import type { Diagnosis, Toolchain } from "../toolchain/index.js";
import { warnAboutConflicts } from "./conflictDetection.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  let client: LanguageClient | undefined;
  let hasWarnedAboutConflicts = false;

  async function startIfAvailable(diagnosis: Diagnosis | undefined): Promise<void> {
    if (client || !diagnosis) {
      return;
    }
    const elp = diagnosis.checks.find((check) => check.id === "elp");
    if (!elp?.resolution.found) {
      return;
    }

    if (!hasWarnedAboutConflicts) {
      hasWarnedAboutConflicts = true;
      await warnAboutConflicts(deps.logger);
    }

    // No `transport` here on purpose: vscode-languageclient appends a `--stdio` flag whenever
    // TransportKind.stdio is set explicitly, but `elp server` has no such flag and exits
    // immediately if given one (confirmed against a real `elp server --help`). Omitting
    // `transport` still wires stdin/stdout as the LSP channel, just without that extra arg.
    const serverOptions: ServerOptions = {
      command: elp.resolution.path,
      args: ["server"],
    };
    const clientOptions: LanguageClientOptions = {
      documentSelector: [{ scheme: "file", language: "erlang" }],
      outputChannelName: "Erlang Dev Kit (ELP)",
    };

    const newClient = new LanguageClient(
      "erlangDevKitElp",
      "Erlang Dev Kit (ELP)",
      serverOptions,
      clientOptions,
    );
    try {
      await newClient.start();
      client = newClient;
      deps.logger.info("ELP language server started.");
    } catch (error) {
      deps.logger.error("Failed to start the ELP language server", error);
    }
  }

  const subscription = deps.toolchain.onDidChangeDiagnosis((diagnosis) => {
    void startIfAvailable(diagnosis);
  });
  void startIfAvailable(deps.toolchain.getDiagnosis());

  const disposable = vscode.Disposable.from(subscription, {
    dispose: () => {
      void client?.stop();
      client = undefined;
    },
  });
  context.subscriptions.push(disposable);
  return disposable;
}
