import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import { listUmbrellaApps } from "../rebar/umbrella.js";
import type { Diagnosis } from "../toolchain/types.js";
import type { Toolchain } from "../toolchain/index.js";

interface RunConfig {
  readonly apps: readonly string[] | undefined;
  readonly selectedApp: string | undefined;
  readonly profile: string;
}

export class SidebarViewProvider implements vscode.WebviewViewProvider {
  static readonly viewType = "erlangDevKit.sidebar";

  private view: vscode.WebviewView | undefined;
  private umbrellaApps: readonly string[] | undefined;
  private selectedApp: string | undefined;
  private profile = "dev";

  constructor(
    private readonly toolchain: Toolchain,
    private readonly logger: LoggerLike,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    void this.refreshAndRender();

    webviewView.webview.onDidReceiveMessage((message: unknown) => {
      void this.handleMessage(message);
    });
    webviewView.onDidDispose(() => {
      if (this.view === webviewView) {
        this.view = undefined;
      }
    });
  }

  update(diagnosis: Diagnosis): void {
    void this.render(diagnosis);
  }

  private async refreshAndRender(): Promise<void> {
    await this.refreshUmbrellaInfo();
    await this.render(this.toolchain.getDiagnosis());
  }

  private async refreshUmbrellaInfo(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    this.umbrellaApps = folder ? await listUmbrellaApps(folder.uri) : undefined;
    if (this.selectedApp && !this.umbrellaApps?.includes(this.selectedApp)) {
      this.selectedApp = undefined;
    }
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (!isRecord(message) || typeof message.type !== "string") {
      return;
    }
    switch (message.type) {
      case "refresh":
        await this.toolchain.refreshDiagnosis();
        return;
      case "newProject":
        await vscode.commands.executeCommand("erlangDevKit.project.new");
        await this.refreshAndRender();
        return;
      case "addApp":
        await vscode.commands.executeCommand("erlangDevKit.project.addApp");
        await this.refreshAndRender();
        return;
      case "compile":
        await vscode.commands.executeCommand(
          "erlangDevKit.rebar.compile",
          this.umbrellaApps?.length ? this.selectedApp : undefined,
        );
        return;
      case "openShell":
        await vscode.commands.executeCommand(
          "erlangDevKit.shell.open",
          this.umbrellaApps?.length
            ? { appName: this.selectedApp, profile: this.profile }
            : undefined,
        );
        return;
      case "pickApp":
        await this.pickApp();
        return;
      case "pickProfile":
        await this.pickProfile();
        return;
      case "openSettings":
        await vscode.commands.executeCommand(
          "workbench.action.openSettings",
          typeof message.settingKey === "string" ? message.settingKey : "erlangDevKit.toolchain",
        );
        return;
      case "runCommand":
        if (typeof message.command === "string") {
          await vscode.commands.executeCommand(message.command);
        }
        return;
      default:
        this.logger.warn(`Sidebar received unknown message type: "${message.type}"`);
    }
  }

  private async pickApp(): Promise<void> {
    if (!this.umbrellaApps || this.umbrellaApps.length === 0) {
      return;
    }
    const allApps = vscode.l10n.t("All applications");
    const picked = await vscode.window.showQuickPick([allApps, ...this.umbrellaApps], {
      placeHolder: vscode.l10n.t("Which applications should the shell start?"),
    });
    if (picked === undefined) {
      return;
    }
    this.selectedApp = picked === allApps ? undefined : picked;
    await this.render(this.toolchain.getDiagnosis());
  }

  private async pickProfile(): Promise<void> {
    const custom = vscode.l10n.t("Custom…");
    const picked = await vscode.window.showQuickPick(["dev", "hml", "prd", custom], {
      placeHolder: vscode.l10n.t("Which profile should rebar3 use?"),
    });
    if (picked === undefined) {
      return;
    }
    if (picked === custom) {
      const typed = await vscode.window.showInputBox({
        prompt: vscode.l10n.t("Profile name"),
        placeHolder: "staging",
      });
      if (!typed) {
        return;
      }
      this.profile = typed;
    } else {
      this.profile = picked;
    }
    await this.render(this.toolchain.getDiagnosis());
  }

  private async render(diagnosis: Diagnosis | undefined): Promise<void> {
    if (!this.view) {
      return;
    }
    this.view.webview.html = renderHtml(diagnosis, {
      apps: this.umbrellaApps,
      selectedApp: this.selectedApp,
      profile: this.profile,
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

function renderHtml(diagnosis: Diagnosis | undefined, run: RunConfig): string {
  const nonce = getNonce();
  const csp = [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");

  const body = diagnosis ? renderChecks(diagnosis) : renderChecking();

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
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0;
  }
  .icon { width: 1.2em; text-align: center; flex-shrink: 0; }
  .icon.ok { color: var(--vscode-testing-iconPassed, #73c991); }
  .icon.warn { color: var(--vscode-editorWarning-foreground, #cca700); }
  .name { flex-grow: 1; }
  .detail { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  .checking { color: var(--vscode-descriptionForeground); padding: 6px 0; }
  button {
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 2px;
    padding: 4px 10px;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
  }
  button.primary {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
  }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.full { width: 100%; padding: 6px 10px; }
  .actions-row { display: flex; gap: 8px; margin-top: 12px; }
  .actions-row button { flex: 1; }
  .footer { margin-top: 10px; display: flex; justify-content: flex-end; }
  hr { border: none; border-top: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); margin: 12px 0; }
  .section-title {
    font-size: 0.85em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--vscode-descriptionForeground);
    margin: 14px 0 6px;
  }
  .run-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 3px 0; }
  .run-row .run-label { color: var(--vscode-descriptionForeground); }
  button.pick { padding: 2px 10px; font-size: 0.9em; min-width: 7em; }
</style>
</head>
<body>
<button class="primary full" id="newProject">${escapeHtml(vscode.l10n.t("New Project…"))}</button>
<hr />
${body}
${renderRunConfig(run)}
<div class="actions-row">
  <button class="secondary" id="compile">${escapeHtml(vscode.l10n.t("Compile"))}</button>
  <button class="secondary" id="openShell">${escapeHtml(vscode.l10n.t("Shell"))}</button>
  <button class="secondary" data-command="erlangDevKit.observer.open">${escapeHtml(vscode.l10n.t("Observer"))}</button>
  <button class="secondary" data-command="erlangDevKit.release.run">${escapeHtml(vscode.l10n.t("Release"))}</button>
</div>
<div class="footer">
  <button class="secondary" id="refresh">${escapeHtml(vscode.l10n.t("Run Doctor"))}</button>
</div>
<script nonce="${nonce}">
  const vscodeApi = acquireVsCodeApi();
  document.getElementById("newProject")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "newProject" });
  });
  document.getElementById("addApp")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "addApp" });
  });
  document.getElementById("pickApp")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "pickApp" });
  });
  document.getElementById("pickProfile")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "pickProfile" });
  });
  document.getElementById("compile")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "compile" });
  });
  document.getElementById("openShell")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "openShell" });
  });
  document.getElementById("refresh")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "refresh" });
  });
  for (const button of document.querySelectorAll("[data-setting-key]")) {
    button.addEventListener("click", () => {
      vscodeApi.postMessage({ type: "openSettings", settingKey: button.dataset.settingKey });
    });
  }
  for (const button of document.querySelectorAll("[data-command]")) {
    button.addEventListener("click", () => {
      vscodeApi.postMessage({ type: "runCommand", command: button.dataset.command });
    });
  }
</script>
</body>
</html>`;
}

function renderRunConfig(run: RunConfig): string {
  const hasApps = (run.apps?.length ?? 0) > 0;
  if (!hasApps) {
    return "";
  }

  const appRow =
    (run.apps?.length ?? 0) > 1
      ? `<div class="run-row">
  <span class="run-label">${escapeHtml(vscode.l10n.t("Applications"))}</span>
  <button class="secondary pick" id="pickApp">${escapeHtml(run.selectedApp ?? vscode.l10n.t("All applications"))}</button>
</div>`
      : "";

  return `<div class="section-title">${escapeHtml(vscode.l10n.t("Scope (Compile & Shell)"))}</div>
${appRow}
<div class="run-row">
  <span class="run-label">${escapeHtml(vscode.l10n.t("Profile"))}</span>
  <button class="secondary pick" id="pickProfile">${escapeHtml(run.profile)}</button>
</div>
<button class="secondary full" id="addApp">${escapeHtml(vscode.l10n.t("Add Application…"))}</button>`;
}

function renderChecking(): string {
  return `<p class="checking">${escapeHtml(vscode.l10n.t("Checking Erlang toolchain…"))}</p>`;
}

function renderChecks(diagnosis: Diagnosis): string {
  return diagnosis.checks
    .map((check) => {
      if (check.resolution.found) {
        const version = check.resolution.version ? escapeHtml(check.resolution.version) : "";
        return `<div class="check">
  <span class="icon ok">✓</span>
  <span class="name">${escapeHtml(check.displayName)}</span>
  <span class="detail">${version}</span>
</div>`;
      }
      let fixButton = "";
      if (check.fixCommand) {
        fixButton = `<button class="primary" data-command="${escapeHtml(check.fixCommand)}">${escapeHtml(vscode.l10n.t("Install"))}</button>`;
      } else if (check.settingKey) {
        fixButton = `<button class="primary" data-setting-key="${escapeHtml(check.settingKey)}">${escapeHtml(vscode.l10n.t("Fix…"))}</button>`;
      }
      return `<div class="check">
  <span class="icon warn">⚠</span>
  <span class="name">${escapeHtml(vscode.l10n.t("{0} not found", check.displayName))}</span>
  ${fixButton}
</div>`;
    })
    .join("\n");
}
