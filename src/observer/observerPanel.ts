import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import {
  fetchApplicationTree,
  fetchObserverSnapshot,
  fetchTrace,
  MAX_TRACE_DURATION_MS,
  MAX_TRACE_EVENTS,
  type ApplicationTreeResult,
  type ObserverSnapshot,
  type TraceResult,
} from "./observerBackend.js";

export class ObserverPanel {
  private readonly panel: vscode.WebviewPanel;
  private snapshot: ObserverSnapshot | undefined;
  private loading = true;
  private traceResult: TraceResult | undefined;
  private tracing = false;
  private selectedApp: string | undefined;
  private applicationTree: ApplicationTreeResult | undefined;
  private loadingTree = false;
  private activeTab: TabId = "system";

  private constructor(
    private readonly nodeName: string,
    private readonly cookie: string,
    private readonly toolchain: Toolchain,
    private readonly logger: LoggerLike,
  ) {
    this.panel = vscode.window.createWebviewPanel(
      "erlangDevKit.observer",
      vscode.l10n.t("Erlang Observer: {0}", nodeName),
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.webview.onDidReceiveMessage((message: unknown) => {
      if (!isRecord(message) || typeof message.type !== "string") {
        return;
      }
      if (message.type === "refresh") {
        void this.refresh();
      } else if (message.type === "trace") {
        void this.startTrace(message);
      } else if (message.type === "selectApplication") {
        void this.selectApplication(message);
      } else if (message.type === "selectTab" && isTabId(message.tab)) {
        this.activeTab = message.tab;
        this.render();
      }
    });
    this.render();
  }

  static async open(
    nodeName: string,
    cookie: string,
    toolchain: Toolchain,
    logger: LoggerLike,
  ): Promise<ObserverPanel> {
    const panel = new ObserverPanel(nodeName, cookie, toolchain, logger);
    await panel.refresh();
    return panel;
  }

  private async refresh(): Promise<void> {
    this.loading = true;
    this.render();
    const erl = await this.toolchain.resolve("erl");
    if (!erl.found) {
      this.snapshot = { ok: false, reason: "erl_not_found" };
      this.loading = false;
      this.render();
      return;
    }
    this.snapshot = await fetchObserverSnapshot(erl.path, this.nodeName, this.cookie, this.logger);
    this.loading = false;
    this.render();
  }

  private async startTrace(message: Record<string, unknown>): Promise<void> {
    const module = typeof message.module === "string" ? message.module : "";
    const func = typeof message.func === "string" ? message.func : "";
    const arity = typeof message.arity === "number" ? message.arity : undefined;
    const durationMs = typeof message.durationMs === "number" ? message.durationMs : 5_000;
    const maxEvents = typeof message.maxEvents === "number" ? message.maxEvents : 200;
    if (!module || !func) {
      return;
    }

    const startTrace = vscode.l10n.t("Start Trace");
    const choice = await vscode.window.showWarningMessage(
      vscode.l10n.t(
        "Tracing a frequently-called function can flood the node with trace events and slow it down. Only trace functions you expect to be called a bounded number of times.",
      ),
      startTrace,
      vscode.l10n.t("Cancel"),
    );
    if (choice !== startTrace) {
      return;
    }

    this.tracing = true;
    this.traceResult = undefined;
    this.render();

    const erl = await this.toolchain.resolve("erl");
    if (!erl.found) {
      this.traceResult = { ok: false, reason: "erl_not_found" };
      this.tracing = false;
      this.render();
      return;
    }
    this.traceResult = await fetchTrace(
      erl.path,
      this.nodeName,
      this.cookie,
      {
        module,
        func,
        arity,
        durationMs: Math.min(durationMs, MAX_TRACE_DURATION_MS),
        maxEvents: Math.min(maxEvents, MAX_TRACE_EVENTS),
      },
      this.logger,
    );
    this.tracing = false;
    this.render();
  }

  private async selectApplication(message: Record<string, unknown>): Promise<void> {
    const app = typeof message.app === "string" ? message.app : "";
    if (!app) {
      return;
    }

    this.selectedApp = app;
    this.applicationTree = undefined;
    this.loadingTree = true;
    this.render();

    const erl = await this.toolchain.resolve("erl");
    if (!erl.found) {
      this.applicationTree = { ok: false, reason: "erl_not_found" };
      this.loadingTree = false;
      this.render();
      return;
    }
    this.applicationTree = await fetchApplicationTree(
      erl.path,
      this.nodeName,
      this.cookie,
      app,
      this.logger,
    );
    this.loadingTree = false;
    this.render();
  }

  private render(): void {
    this.panel.webview.html = renderHtml(
      this.nodeName,
      this.loading,
      this.snapshot,
      this.tracing,
      this.traceResult,
      this.selectedApp,
      this.loadingTree,
      this.applicationTree,
      this.activeTab,
    );
  }
}

type TabId = "system" | "processes" | "ports" | "ets" | "applications" | "trace";

function isTabId(value: unknown): value is TabId {
  return (
    value === "system" ||
    value === "processes" ||
    value === "ports" ||
    value === "ets" ||
    value === "applications" ||
    value === "trace"
  );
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

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

function errorMessage(reason: string): string {
  switch (reason) {
    case "connect_failed":
      return vscode.l10n.t("Couldn't connect — check the node is running and the cookie matches.");
    case "longname_unsupported":
      return vscode.l10n.t("This node name looks like a longname — only shortnames are supported.");
    case "erl_not_found":
      return vscode.l10n.t("Erlang/OTP was not found.");
    case "limit_exceeded":
      return vscode.l10n.t("Duration/event limits exceeded.");
    default:
      return vscode.l10n.t("Couldn't read data from the node.");
  }
}

function renderHtml(
  nodeName: string,
  loading: boolean,
  snapshot: ObserverSnapshot | undefined,
  tracing: boolean,
  traceResult: TraceResult | undefined,
  selectedApp: string | undefined,
  loadingTree: boolean,
  applicationTree: ApplicationTreeResult | undefined,
  activeTab: TabId,
): string {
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
  * { box-sizing: border-box; }
  body {
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-foreground);
    margin: 0;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground));
  }
  h1 { font-size: 1.05em; margin: 0; white-space: nowrap; }
  .node-name {
    font-family: var(--vscode-editor-font-family);
    color: var(--vscode-descriptionForeground);
    font-size: 0.9em;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .header-spacer { flex: 1; }
  button {
    border: 1px solid var(--vscode-button-border, transparent);
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    border-radius: 2px;
    padding: 4px 12px;
    cursor: pointer;
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: 0.6; cursor: default; }
  .tabs {
    display: flex;
    gap: 2px;
    padding: 0 16px;
    border-bottom: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground));
  }
  .tab-btn {
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--vscode-descriptionForeground);
    padding: 8px 14px;
    font-size: 0.95em;
  }
  .tab-btn:hover { background: var(--vscode-list-hoverBackground); color: var(--vscode-foreground); }
  .tab-btn.active {
    color: var(--vscode-foreground);
    border-bottom-color: var(--vscode-focusBorder, var(--vscode-button-background));
  }
  .tab-panel { display: none; padding: 16px; }
  .tab-panel.active { display: block; }
  .section-title {
    font-size: 0.85em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--vscode-descriptionForeground);
    margin: 0 0 8px;
  }
  table { border-collapse: collapse; width: 100%; font-size: 0.9em; }
  th, td { text-align: left; padding: 3px 10px 3px 0; white-space: nowrap; }
  th { color: var(--vscode-descriptionForeground); font-weight: 600; cursor: pointer; user-select: none; }
  th:hover { color: var(--vscode-foreground); }
  tr:hover td { background: var(--vscode-list-hoverBackground); }
  code { font-family: var(--vscode-editor-font-family); }
  .error { color: var(--vscode-errorForeground); padding: 8px 0; }
  .loading { color: var(--vscode-descriptionForeground); padding: 8px 0; }
  .trace-form { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; margin-bottom: 14px; }
  .trace-form label { font-size: 0.85em; color: var(--vscode-descriptionForeground); }
  .trace-form input {
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
    padding: 3px 6px;
    width: 90px;
  }
  select {
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, transparent);
    border-radius: 2px;
    padding: 3px 6px;
    margin-bottom: 12px;
  }
  .tree { margin-top: 10px; }
  .tree ul {
    list-style: none;
    margin: 0;
    padding-left: 24px;
    border-left: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground));
  }
  .tree li {
    position: relative;
    padding: 5px 0 5px 16px;
  }
  .tree li::before {
    content: "";
    position: absolute;
    left: 0;
    top: 16px;
    width: 14px;
    border-top: 1px solid var(--vscode-widget-border, var(--vscode-descriptionForeground));
  }
  .tree-node {
    display: inline-block;
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-widget-border, transparent);
    border-radius: 3px;
    padding: 2px 8px;
    font-size: 0.85em;
  }
  .tree-node code { color: var(--vscode-descriptionForeground); margin-left: 6px; }
</style>
</head>
<body>
<div class="header">
  <h1>${escapeHtml(vscode.l10n.t("Erlang Observer"))}</h1>
  <div class="node-name">${escapeHtml(nodeName)}</div>
  <div class="header-spacer"></div>
  <button id="refresh">${escapeHtml(vscode.l10n.t("Refresh"))}</button>
</div>
<div class="tabs">
  ${renderTabButton("system", vscode.l10n.t("System"), activeTab)}
  ${renderTabButton(
    "processes",
    `${vscode.l10n.t("Processes")}${snapshot?.ok ? ` (${snapshot.processes.length})` : ""}`,
    activeTab,
  )}
  ${renderTabButton(
    "ports",
    `${vscode.l10n.t("Ports")}${snapshot?.ok ? ` (${snapshot.ports.length})` : ""}`,
    activeTab,
  )}
  ${renderTabButton(
    "ets",
    `${vscode.l10n.t("ETS")}${snapshot?.ok ? ` (${snapshot.etsTables.length})` : ""}`,
    activeTab,
  )}
  ${renderTabButton("applications", vscode.l10n.t("Applications"), activeTab)}
  ${renderTabButton("trace", vscode.l10n.t("Trace"), activeTab)}
</div>
<div class="tab-panel ${activeTab === "system" ? "active" : ""}" data-tab="system">
${renderSystemSection(loading, snapshot)}
</div>
<div class="tab-panel ${activeTab === "processes" ? "active" : ""}" data-tab="processes">
${renderProcessesSection(loading, snapshot)}
</div>
<div class="tab-panel ${activeTab === "ports" ? "active" : ""}" data-tab="ports">
${renderPortsSection(loading, snapshot)}
</div>
<div class="tab-panel ${activeTab === "ets" ? "active" : ""}" data-tab="ets">
${renderEtsSection(loading, snapshot)}
</div>
<div class="tab-panel ${activeTab === "applications" ? "active" : ""}" data-tab="applications">
${renderApplicationsSection(snapshot, selectedApp, loadingTree, applicationTree)}
</div>
<div class="tab-panel ${activeTab === "trace" ? "active" : ""}" data-tab="trace">
${renderTraceSection(tracing, traceResult)}
</div>
<script nonce="${nonce}">
  const vscodeApi = acquireVsCodeApi();
  document.getElementById("refresh")?.addEventListener("click", () => {
    vscodeApi.postMessage({ type: "refresh" });
  });
  for (const tabBtn of document.querySelectorAll(".tab-btn")) {
    tabBtn.addEventListener("click", () => {
      vscodeApi.postMessage({ type: "selectTab", tab: tabBtn.dataset.tab });
    });
  }
  document.getElementById("appSelect")?.addEventListener("change", (event) => {
    vscodeApi.postMessage({ type: "selectApplication", app: event.target.value });
  });
  document.getElementById("startTrace")?.addEventListener("click", () => {
    const module = document.getElementById("traceModule").value.trim();
    const func = document.getElementById("traceFunc").value.trim();
    const arityRaw = document.getElementById("traceArity").value.trim();
    const durationS = Number(document.getElementById("traceDuration").value) || 5;
    const maxEvents = Number(document.getElementById("traceMaxEvents").value) || 200;
    vscodeApi.postMessage({
      type: "trace",
      module,
      func,
      arity: arityRaw === "" ? undefined : Number(arityRaw),
      durationMs: durationS * 1000,
      maxEvents,
    });
  });
  const headers = document.querySelectorAll("th[data-sort]");
  for (const header of headers) {
    header.addEventListener("click", () => {
      const table = header.closest("table");
      const index = Array.from(header.parentElement.children).indexOf(header);
      const numeric = header.dataset.sort === "number";
      const rows = Array.from(table.querySelectorAll("tbody tr"));
      const ascending = header.dataset.asc !== "true";
      rows.sort((a, b) => {
        const av = a.children[index].textContent, bv = b.children[index].textContent;
        const cmp = numeric ? Number(av) - Number(bv) : av.localeCompare(bv);
        return ascending ? cmp : -cmp;
      });
      header.dataset.asc = String(ascending);
      table.querySelector("tbody").append(...rows);
    });
  }
</script>
</body>
</html>`;
}

function renderTabButton(tab: TabId, label: string, activeTab: TabId): string {
  return `<button class="tab-btn ${tab === activeTab ? "active" : ""}" data-tab="${tab}">${escapeHtml(label)}</button>`;
}

function renderSystemSection(loading: boolean, snapshot: ObserverSnapshot | undefined): string {
  if (loading) {
    return `<p class="loading">${escapeHtml(vscode.l10n.t("Loading…"))}</p>`;
  }
  if (!snapshot) {
    return "";
  }
  if (!snapshot.ok) {
    return `<p class="error">${escapeHtml(errorMessage(snapshot.reason))}</p>`;
  }

  const sys = snapshot.sysInfo;
  const sysRows: Array<[string, string]> = [
    [vscode.l10n.t("OTP release"), sys.otpRelease],
    [vscode.l10n.t("Process count"), String(sys.processCount)],
    [vscode.l10n.t("Port count"), String(sys.portCount)],
    [vscode.l10n.t("Schedulers"), String(sys.schedulers)],
    [vscode.l10n.t("Uptime"), `${sys.uptimeSeconds}s`],
    [vscode.l10n.t("Memory (total)"), formatBytes(sys.memoryTotal)],
    [vscode.l10n.t("Memory (processes)"), formatBytes(sys.memoryProcesses)],
    [vscode.l10n.t("Memory (ets)"), formatBytes(sys.memoryEts)],
    [vscode.l10n.t("Memory (atom)"), formatBytes(sys.memoryAtom)],
    [vscode.l10n.t("Memory (binary)"), formatBytes(sys.memoryBinary)],
    [vscode.l10n.t("Memory (code)"), formatBytes(sys.memoryCode)],
  ];

  return `<table>
<tbody>
${sysRows.map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`).join("\n")}
</tbody>
</table>`;
}

function renderProcessesSection(loading: boolean, snapshot: ObserverSnapshot | undefined): string {
  if (loading) {
    return `<p class="loading">${escapeHtml(vscode.l10n.t("Loading…"))}</p>`;
  }
  if (!snapshot) {
    return "";
  }
  if (!snapshot.ok) {
    return `<p class="error">${escapeHtml(errorMessage(snapshot.reason))}</p>`;
  }

  const processRows = [...snapshot.processes]
    .sort((a, b) => b.memory - a.memory)
    .map(
      (proc) => `<tr>
  <td><code>${escapeHtml(proc.pid)}</code></td>
  <td>${escapeHtml(proc.registeredName)}</td>
  <td>${proc.memory}</td>
  <td>${proc.messageQueueLen}</td>
  <td>${proc.reductions}</td>
  <td><code>${escapeHtml(proc.currentFunction)}</code></td>
  <td>${escapeHtml(proc.status)}</td>
</tr>`,
    )
    .join("\n");

  return `<table>
<thead>
<tr>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Pid"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Name"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Memory"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Msg Queue"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Reductions"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Current Function"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Status"))}</th>
</tr>
</thead>
<tbody>
${processRows}
</tbody>
</table>`;
}

function renderPortsSection(loading: boolean, snapshot: ObserverSnapshot | undefined): string {
  if (loading) {
    return `<p class="loading">${escapeHtml(vscode.l10n.t("Loading…"))}</p>`;
  }
  if (!snapshot) {
    return "";
  }
  if (!snapshot.ok) {
    return `<p class="error">${escapeHtml(errorMessage(snapshot.reason))}</p>`;
  }

  const rows = [...snapshot.ports]
    .sort((a, b) => b.input + b.output - (a.input + a.output))
    .map(
      (port) => `<tr>
  <td><code>${escapeHtml(port.id)}</code></td>
  <td>${escapeHtml(port.name)}</td>
  <td><code>${escapeHtml(port.connected)}</code></td>
  <td>${port.input}</td>
  <td>${port.output}</td>
  <td>${escapeHtml(port.osPid)}</td>
</tr>`,
    )
    .join("\n");

  return `<table>
<thead>
<tr>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Id"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Name"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Connected"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Input"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Output"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("OS Pid"))}</th>
</tr>
</thead>
<tbody>
${rows}
</tbody>
</table>`;
}

function renderEtsSection(loading: boolean, snapshot: ObserverSnapshot | undefined): string {
  if (loading) {
    return `<p class="loading">${escapeHtml(vscode.l10n.t("Loading…"))}</p>`;
  }
  if (!snapshot) {
    return "";
  }
  if (!snapshot.ok) {
    return `<p class="error">${escapeHtml(errorMessage(snapshot.reason))}</p>`;
  }

  const rows = [...snapshot.etsTables]
    .sort((a, b) => b.memoryWords - a.memoryWords)
    .map(
      (table) => `<tr>
  <td>${escapeHtml(table.name)}</td>
  <td><code>${escapeHtml(table.id)}</code></td>
  <td>${escapeHtml(table.type)}</td>
  <td>${escapeHtml(table.protection)}</td>
  <td>${table.size}</td>
  <td>${table.memoryWords}</td>
  <td><code>${escapeHtml(table.owner)}</code></td>
</tr>`,
    )
    .join("\n");

  return `<table>
<thead>
<tr>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Name"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Table"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Type"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Protection"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Size"))}</th>
  <th data-sort="number">${escapeHtml(vscode.l10n.t("Memory (words)"))}</th>
  <th data-sort="text">${escapeHtml(vscode.l10n.t("Owner"))}</th>
</tr>
</thead>
<tbody>
${rows}
</tbody>
</table>`;
}

interface TreeNode {
  readonly id: string;
  readonly pid: string;
  readonly children: readonly TreeNode[];
}

function buildTreeNode(
  id: string,
  processes: readonly { readonly pid: string; readonly name: string }[],
  childrenByParent: ReadonlyMap<string, readonly string[]>,
  visited: Set<string>,
): TreeNode {
  visited.add(id);
  const pid = processes.find((proc) => proc.name === id)?.pid ?? "";
  const children = (childrenByParent.get(id) ?? [])
    .filter((childId) => !visited.has(childId))
    .map((childId) => buildTreeNode(childId, processes, childrenByParent, visited));
  return { id, pid, children };
}

function renderTreeNode(node: TreeNode): string {
  const label = `<span class="tree-node">${escapeHtml(node.id)}${
    node.pid && node.pid !== node.id ? `<code>${escapeHtml(node.pid)}</code>` : ""
  }</span>`;
  if (node.children.length === 0) {
    return `<li>${label}</li>`;
  }
  return `<li>${label}
<ul>
${node.children.map((child) => renderTreeNode(child)).join("\n")}
</ul>
</li>`;
}

function renderApplicationsSection(
  snapshot: ObserverSnapshot | undefined,
  selectedApp: string | undefined,
  loadingTree: boolean,
  applicationTree: ApplicationTreeResult | undefined,
): string {
  if (!snapshot || !snapshot.ok) {
    return "";
  }

  const options = snapshot.applications
    .map(
      (app) =>
        `<option value="${escapeHtml(app)}" ${app === selectedApp ? "selected" : ""}>${escapeHtml(app)}</option>`,
    )
    .join("\n");

  const picker = `<select id="appSelect">
<option value="">${escapeHtml(vscode.l10n.t("Select an application…"))}</option>
${options}
</select>`;

  let content = "";
  if (!selectedApp) {
    content = "";
  } else if (loadingTree) {
    content = `<p class="loading">${escapeHtml(vscode.l10n.t("Loading…"))}</p>`;
  } else if (!applicationTree) {
    content = "";
  } else if (!applicationTree.ok) {
    content = `<p class="error">${escapeHtml(errorMessage(applicationTree.reason))}</p>`;
  } else if (!applicationTree.tree.rootPid) {
    content = `<p class="loading">${escapeHtml(vscode.l10n.t("This application has no supervision tree."))}</p>`;
  } else {
    const tree = applicationTree.tree;
    const childrenByParent = new Map<string, string[]>();
    for (const link of tree.links) {
      const children = childrenByParent.get(link.parent) ?? [];
      children.push(link.child);
      childrenByParent.set(link.parent, children);
    }
    const root = buildTreeNode(tree.rootPid, tree.processes, childrenByParent, new Set());
    content = `<div class="tree"><ul>
${renderTreeNode(root)}
</ul></div>`;
  }

  return `${picker}
${content}`;
}

function renderTraceSection(tracing: boolean, traceResult: TraceResult | undefined): string {
  const form = `<div class="trace-form">
  <label>${escapeHtml(vscode.l10n.t("Module"))} <input id="traceModule" type="text" placeholder="lists" /></label>
  <label>${escapeHtml(vscode.l10n.t("Function"))} <input id="traceFunc" type="text" placeholder="seq" /></label>
  <label>${escapeHtml(vscode.l10n.t("Arity (optional)"))} <input id="traceArity" type="text" /></label>
  <label>${escapeHtml(vscode.l10n.t("Duration (s)"))} <input id="traceDuration" type="number" value="5" min="1" max="20" /></label>
  <label>${escapeHtml(vscode.l10n.t("Max events"))} <input id="traceMaxEvents" type="number" value="200" min="1" max="1000" /></label>
  <button id="startTrace" ${tracing ? "disabled" : ""}>${escapeHtml(vscode.l10n.t("Start Trace"))}</button>
</div>`;

  if (tracing) {
    return `${form}
<p class="loading">${escapeHtml(vscode.l10n.t("Tracing…"))}</p>`;
  }

  if (!traceResult) {
    return form;
  }

  if (!traceResult.ok) {
    return `${form}
<p class="error">${escapeHtml(errorMessage(traceResult.reason))}</p>`;
  }

  const rows = [...traceResult.events]
    .reverse()
    .map(
      (event) => `<tr>
  <td>${new Date(event.timestampMs).toLocaleTimeString()}</td>
  <td><code>${escapeHtml(event.pid)}</code></td>
  <td><code>${escapeHtml(event.mfa)}</code></td>
  <td><code>${escapeHtml(event.args)}</code></td>
</tr>`,
    )
    .join("\n");

  return `${form}
<div class="section-title">${escapeHtml(vscode.l10n.t("Events"))} (${traceResult.events.length})</div>
<table>
<thead>
<tr>
  <th>${escapeHtml(vscode.l10n.t("Time"))}</th>
  <th>${escapeHtml(vscode.l10n.t("Pid"))}</th>
  <th>${escapeHtml(vscode.l10n.t("MFA"))}</th>
  <th>${escapeHtml(vscode.l10n.t("Args"))}</th>
</tr>
</thead>
<tbody>
${rows}
</tbody>
</table>`;
}
