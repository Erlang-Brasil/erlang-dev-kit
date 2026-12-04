import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireErl, requireTrustedWorkspace } from "../toolchain/guards.js";
import { findDepsSpan } from "./rebarConfigSpan.js";
import {
  computeInsertionEdit,
  computeRemovalRange,
  type SourcePosition,
} from "./rebarConfigEdit.js";

export interface InstalledDependency {
  readonly name: string;
  /** The dependency's exact original source text, e.g. `{cowboy, "2.21.0"}`. */
  readonly text: string;
}

function toVscodePosition(point: SourcePosition): vscode.Position {
  return new vscode.Position(point.line - 1, point.column - 1);
}

async function openRebarConfig(
  folder: vscode.WorkspaceFolder,
): Promise<{ uri: vscode.Uri; document: vscode.TextDocument } | undefined> {
  const uri = vscode.Uri.joinPath(folder.uri, "rebar.config");
  try {
    const document = await vscode.workspace.openTextDocument(uri);
    return { uri, document };
  } catch {
    return undefined;
  }
}

async function reportNoDepsForm(folder: vscode.WorkspaceFolder, logger: LoggerLike): Promise<void> {
  await showActionableError(
    new ActionableError(
      vscode.l10n.t("Couldn't find a deps list in rebar.config."),
      vscode.l10n.t(
        "This can happen with a rebar.config.script or an unusual layout — open the file and edit it by hand.",
      ),
      [
        {
          label: vscode.l10n.t("Open rebar.config"),
          run: async () => {
            await vscode.window.showTextDocument(vscode.Uri.joinPath(folder.uri, "rebar.config"));
          },
        },
      ],
    ),
    logger,
  );
}

/** Lists the current deps, via their exact original source text — for display only, no parsing of their meaning. */
export async function listDependencies(
  folder: vscode.WorkspaceFolder,
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<InstalledDependency[]> {
  const erl = await toolchain.resolve("erl");
  if (!erl.found) {
    return [];
  }
  const rebarConfig = await openRebarConfig(folder);
  if (!rebarConfig) {
    return [];
  }
  const span = await findDepsSpan(erl.path, rebarConfig.uri.fsPath, logger);
  if (!span.hasForm) {
    return [];
  }
  return span.elements.map((element) => ({
    name: element.name,
    text: rebarConfig.document.getText(
      new vscode.Range(toVscodePosition(element.start), toVscodePosition(element.end)),
    ),
  }));
}

/** Adds a dependency to rebar.config's `deps` list via a surgical `WorkspaceEdit` — see rebarConfigSpan.ts for how the span is found. */
export async function addDependency(
  folder: vscode.WorkspaceFolder,
  depText: string,
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<boolean> {
  if (!(await requireTrustedWorkspace(logger))) {
    return false;
  }
  const erl = await requireErl(toolchain, logger);
  if (!erl) {
    return false;
  }
  const rebarConfig = await openRebarConfig(folder);
  if (!rebarConfig) {
    await reportNoDepsForm(folder, logger);
    return false;
  }

  const span = await findDepsSpan(erl.path, rebarConfig.uri.fsPath, logger);
  const edit = new vscode.WorkspaceEdit();

  if (!span.hasForm) {
    const lastLine = rebarConfig.document.lineAt(rebarConfig.document.lineCount - 1);
    edit.insert(rebarConfig.uri, lastLine.range.end, `\n{deps, [${depText}]}.\n`);
  } else {
    const firstElement = span.elements[0];
    const indent = firstElement
      ? (/^\s*/.exec(rebarConfig.document.lineAt(firstElement.start.line - 1).text)?.[0] ?? "")
      : "    ";
    const insertion = computeInsertionEdit(span, depText, indent);
    if (!insertion) {
      await reportNoDepsForm(folder, logger);
      return false;
    }
    edit.insert(rebarConfig.uri, toVscodePosition(insertion.position), insertion.text);
  }

  const applied = await vscode.workspace.applyEdit(edit);
  if (applied) {
    await rebarConfig.document.save();
    await vscode.window.showTextDocument(rebarConfig.uri);
  }
  return applied;
}

/** Removes a dependency from rebar.config's `deps` list, by name, via a surgical `WorkspaceEdit`. */
export async function removeDependency(
  folder: vscode.WorkspaceFolder,
  depName: string,
  toolchain: Toolchain,
  logger: LoggerLike,
): Promise<boolean> {
  if (!(await requireTrustedWorkspace(logger))) {
    return false;
  }
  const erl = await requireErl(toolchain, logger);
  if (!erl) {
    return false;
  }
  const rebarConfig = await openRebarConfig(folder);
  if (!rebarConfig) {
    await reportNoDepsForm(folder, logger);
    return false;
  }

  const span = await findDepsSpan(erl.path, rebarConfig.uri.fsPath, logger);
  if (!span.hasForm) {
    await reportNoDepsForm(folder, logger);
    return false;
  }
  const range = computeRemovalRange(span.elements, depName, span);
  if (!range) {
    logger.warn(`"${depName}" not found in rebar.config's deps list.`);
    return false;
  }

  const edit = new vscode.WorkspaceEdit();
  edit.delete(
    rebarConfig.uri,
    new vscode.Range(toVscodePosition(range.start), toVscodePosition(range.end)),
  );
  const applied = await vscode.workspace.applyEdit(edit);
  if (applied) {
    await rebarConfig.document.save();
  }
  return applied;
}
