import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import { pickWorkspaceFolder } from "../core/workspace.js";
import type { Toolchain } from "../toolchain/index.js";
import { searchPackages, type HexPackage } from "./hex.js";
import { addDependency, listDependencies, removeDependency } from "./rebarConfigDeps.js";

export class DepsViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "erlangDevKit.depsView";

  private view: vscode.WebviewView | undefined;
  private query = "";
  private searchResults: HexPackage[] = [];
  private installedDeps: string[] = [];
  private searching = false;

  constructor(
    private readonly toolchain: Toolchain,
    private readonly logger: LoggerLike,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    void this.refreshInstalled();

    webviewView.webview.onDidReceiveMessage((message: unknown) => {
      void this.handleMessage(message);
    });
    webviewView.onDidDispose(() => {
      if (this.view === webviewView) {
        this.view = undefined;
      }
    });
  }

  private async currentFolder(): Promise<vscode.WorkspaceFolder | undefined> {
    return pickWorkspaceFolder();
  }

  private async refreshInstalled(): Promise<void> {
    const folder = await this.currentFolder();
    this.installedDeps = folder
      ? (await listDependencies(folder, this.toolchain, this.logger)).map((dep) => dep.text)
      : [];
    this.render();
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (!isRecord(message) || typeof message.type !== "string") {
      return;
    }
    switch (message.type) {
      case "search": {
        const query = typeof message.query === "string" ? message.query : "";
        this.query = query;
        if (!query) {
          this.searchResults = [];
          this.render();
          return;
        }
        this.searching = true;
        this.render();
        this.searchResults = await searchPackages(query, this.logger);
        this.searching = false;
        this.render();
        return;
      }
      case "add": {
        if (typeof message.rebarConfigText !== "string") {
          return;
        }
        const folder = await this.currentFolder();
        if (!folder) {
          return;
        }
        await addDependency(folder, message.rebarConfigText, this.toolchain, this.logger);
        await this.refreshInstalled();
        return;
      }
      case "remove": {
        if (typeof message.name !== "string") {
          return;
        }
        const folder = await this.currentFolder();
        if (!folder) {
          return;
        }
        await removeDependency(folder, message.name, this.toolchain, this.logger);
        await this.refreshInstalled();
        return;
      }
      case "refresh":
        await this.refreshInstalled();
        return;
      default:
        this.logger.warn(`Dependencies view received unknown message type: "${message.type}"`);
    }
  }

  private render(): void {
    if (!this.view) {
      return;
    }
    this.view.webview.html = renderHtml({
      query: this.query,
      searching: this.searching,
      searchResults: this.searchResults,
      installedDeps: this.installedDeps,
    });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getNonce(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let nonce = "";
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

interface ViewState {
  readonly query: string;
  readonly searching: boolean;
  readonly searchResults: readonly HexPackage[];
  readonly installedDeps: readonly string[];
}

function renderHtml(state: ViewState): string {
  const nonce = getNonce();
  const csp = [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    "connect-src 'none'",
  ].join("; ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style nonce="${nonce}">
  body {
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-foreground);
    padding: 8px 12px;
  }
  input[type="text"] {
    width: 100%;
    box-sizing: border-box;
    padding: 4px 6px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
  }
  .section-title {
    font-size: 0.85em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--vscode-descriptionForeground);
    margin: 14px 0 6px;
  }
  .pkg-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
  }
  .pkg-name { font-weight: 600; }
  .pkg-version { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  .pkg-desc { color: var(--vscode-descriptionForeground); font-size: 0.9em; margin-top: 2px; }
  .pkg-info { flex-grow: 1; min-width: 0; }
  button {
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 2px;
    padding: 3px 10px;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
    flex-shrink: 0;
  }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .empty { color: var(--vscode-descriptionForeground); padding: 6px 0; font-size: 0.9em; }
  code { font-family: var(--vscode-editor-font-family); }
</style>
</head>
<body>
<input type="text" id="search" placeholder="${escapeHtml(vscode.l10n.t("Search Hex.pm…"))}" value="${escapeHtml(state.query)}" />
<div class="section-title">${escapeHtml(vscode.l10n.t("Search Results"))}</div>
${renderSearchResults(state)}
<div class="section-title">${escapeHtml(vscode.l10n.t("Current Dependencies"))}</div>
${renderInstalled(state.installedDeps)}
<script nonce="${nonce}">
  const vscodeApi = acquireVsCodeApi();
  let debounceTimer;
  document.getElementById("search")?.addEventListener("input", (event) => {
    clearTimeout(debounceTimer);
    const query = event.target.value;
    debounceTimer = setTimeout(() => {
      vscodeApi.postMessage({ type: "search", query });
    }, 400);
  });
  for (const button of document.querySelectorAll("[data-add]")) {
    button.addEventListener("click", () => {
      vscodeApi.postMessage({ type: "add", rebarConfigText: button.dataset.add });
    });
  }
  for (const button of document.querySelectorAll("[data-remove]")) {
    button.addEventListener("click", () => {
      vscodeApi.postMessage({ type: "remove", name: button.dataset.remove });
    });
  }
</script>
</body>
</html>`;
}

function renderSearchResults(state: ViewState): string {
  if (state.searching) {
    return `<p class="empty">${escapeHtml(vscode.l10n.t("Searching…"))}</p>`;
  }
  if (!state.query) {
    return `<p class="empty">${escapeHtml(vscode.l10n.t("Type a package name above."))}</p>`;
  }
  if (state.searchResults.length === 0) {
    return `<p class="empty">${escapeHtml(vscode.l10n.t("No packages found."))}</p>`;
  }
  return state.searchResults
    .map(
      (pkg) => `<div class="pkg-row">
  <div class="pkg-info">
    <div><span class="pkg-name">${escapeHtml(pkg.name)}</span> <span class="pkg-version">${escapeHtml(pkg.latestVersion)}</span></div>
    ${pkg.description ? `<div class="pkg-desc">${escapeHtml(pkg.description)}</div>` : ""}
  </div>
  <button class="primary" data-add="${escapeHtml(pkg.rebarConfigText)}">${escapeHtml(vscode.l10n.t("Add"))}</button>
</div>`,
    )
    .join("\n");
}

function renderInstalled(deps: readonly string[]): string {
  if (deps.length === 0) {
    return `<p class="empty">${escapeHtml(vscode.l10n.t("No dependencies in rebar.config yet."))}</p>`;
  }
  return deps
    .map((depText) => {
      const name = /^\{?\s*(\w+)/.exec(depText)?.[1] ?? depText;
      return `<div class="pkg-row">
  <code>${escapeHtml(depText)}</code>
  <button class="secondary" data-remove="${escapeHtml(name)}">${escapeHtml(vscode.l10n.t("Remove"))}</button>
</div>`;
    })
    .join("\n");
}
