import * as vscode from "vscode";
import type { Diagnosis } from "../toolchain/types.js";

export function createStatusBarItem(): vscode.StatusBarItem {
  const item = vscode.window.createStatusBarItem(
    "erlangDevKit.toolchainStatus",
    vscode.StatusBarAlignment.Right,
    100,
  );
  item.name = "Erlang Dev Kit";
  item.command = "erlangDevKit.toolchain.runDoctor";
  renderUnknown(item);
  item.show();
  return item;
}

export function updateStatusBarItem(item: vscode.StatusBarItem, diagnosis: Diagnosis): void {
  if (diagnosis.allFound) {
    item.text = "$(check) Erlang";
    item.tooltip = vscode.l10n.t("Erlang toolchain ready");
    item.backgroundColor = undefined;
  } else {
    item.text = "$(warning) Erlang";
    item.tooltip = vscode.l10n.t("Erlang toolchain needs attention");
    item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  }
}

function renderUnknown(item: vscode.StatusBarItem): void {
  item.text = "$(sync~spin) Erlang";
  item.tooltip = vscode.l10n.t("Checking Erlang toolchain…");
}
