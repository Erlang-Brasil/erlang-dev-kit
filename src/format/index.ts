import * as path from "node:path";
import * as vscode from "vscode";
import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";

const DOCUMENT_SELECTOR: vscode.DocumentSelector = [{ scheme: "file", language: "erlang" }];

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const provider: vscode.DocumentFormattingEditProvider = {
    provideDocumentFormattingEdits: (document, _options, token) =>
      formatWithErlfmt(document, token, deps.toolchain, deps.logger),
  };

  const disposable = vscode.languages.registerDocumentFormattingEditProvider(
    DOCUMENT_SELECTOR,
    provider,
  );
  context.subscriptions.push(disposable);
  return disposable;
}

/**
 * erlfmt has no LSP formatting support (confirmed against a real `elp server` initialize
 * response: no `documentFormattingProvider` capability), so we shell out to it directly,
 * feeding it the document over stdin — `erlfmt -` prints the formatted result to stdout
 * without touching disk (confirmed against erlfmt's CLI option spec).
 */
async function formatWithErlfmt(
  document: vscode.TextDocument,
  token: vscode.CancellationToken,
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<vscode.TextEdit[] | undefined> {
  const erlfmt = await toolchain.resolve("erlfmt");
  if (!erlfmt.found) {
    return undefined;
  }

  const result = await runProcess(erlfmt.path, ["-"], {
    input: document.getText(),
    cwd: path.dirname(document.uri.fsPath),
    cancellationToken: token,
    logger,
    timeoutMs: 15_000,
  }).catch((error: unknown) => {
    logger.error("erlfmt failed to run", error);
    return undefined;
  });

  if (!result) {
    return undefined;
  }
  if (result.exitCode !== 0) {
    logger.warn(`erlfmt exited with code ${String(result.exitCode)}: ${result.stderr}`);
    return undefined;
  }

  const fullRange = new vscode.Range(
    document.positionAt(0),
    document.positionAt(document.getText().length),
  );
  return [vscode.TextEdit.replace(fullRange, result.stdout)];
}
