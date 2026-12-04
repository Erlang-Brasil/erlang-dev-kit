import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import { getToolchainConfig } from "../core/config.js";
import { createErlProvider } from "./providers/erl.js";
import { createRebar3Provider } from "./providers/rebar3.js";
import { createElpProvider } from "./providers/elp.js";
import { createErlfmtProvider } from "./providers/erlfmt.js";
import { createEdbProvider } from "./providers/edb.js";
import { ensureElpInstalled } from "./elpInstaller.js";
import { ensureEdbInstalled } from "./edbInstaller.js";
import { runDoctorCommand } from "./doctor.js";
import type {
  Diagnosis,
  DoctorCheckResult,
  ToolId,
  ToolProvider,
  ToolResolution,
} from "./types.js";

export type {
  Diagnosis,
  DoctorCheckResult,
  ToolId,
  ToolProvider,
  ToolResolution,
} from "./types.js";

export interface Toolchain extends vscode.Disposable {
  /** The single place every module resolves a tool's path through (AGENTS.md §3). */
  resolve(id: ToolId): Promise<ToolResolution>;
  /** Resolves every known tool, remembers the result, and fires {@link onDidChangeDiagnosis}. */
  refreshDiagnosis(): Promise<Diagnosis>;
  /** The last computed diagnosis, if `refreshDiagnosis` has run at least once. */
  getDiagnosis(): Diagnosis | undefined;
  readonly onDidChangeDiagnosis: vscode.Event<Diagnosis>;
}

interface CheckDefinition {
  readonly id: ToolId;
  readonly settingKey?: string;
  readonly fixCommand?: string;
}

const CHECK_DEFINITIONS: readonly CheckDefinition[] = [
  { id: "erl", settingKey: "erlangDevKit.toolchain.erlPath" },
  { id: "rebar3", settingKey: "erlangDevKit.toolchain.rebar3Path" },
  {
    id: "elp",
    settingKey: "erlangDevKit.toolchain.elpPath",
    fixCommand: "erlangDevKit.elp.install",
  },
  {
    id: "edb",
    settingKey: "erlangDevKit.toolchain.edbPath",
    fixCommand: "erlangDevKit.edb.install",
  },
];

export function createToolchain(logger: LoggerLike, storageDir: string): Toolchain {
  const providers = new Map<ToolId, ToolProvider>();
  providers.set("erl", createErlProvider({ getConfig: getToolchainConfig, logger }));
  providers.set("rebar3", createRebar3Provider({ getConfig: getToolchainConfig, logger }));
  providers.set(
    "elp",
    createElpProvider({
      getConfig: getToolchainConfig,
      logger,
      storageDir,
      getOtpMajor: async () => {
        const erl = await providers.get("erl")?.resolve();
        return erl?.found ? erl.version : undefined;
      },
    }),
  );
  providers.set("erlfmt", createErlfmtProvider({ getConfig: getToolchainConfig, logger }));
  providers.set("edb", createEdbProvider({ getConfig: getToolchainConfig, logger, storageDir }));

  const changeEmitter = new vscode.EventEmitter<Diagnosis>();
  let lastDiagnosis: Diagnosis | undefined;

  async function resolve(id: ToolId): Promise<ToolResolution> {
    const provider = providers.get(id);
    if (!provider) {
      logger.warn(`No toolchain provider registered for "${id}".`);
      return { found: false };
    }
    return provider.resolve();
  }

  async function refreshDiagnosis(): Promise<Diagnosis> {
    const checks: DoctorCheckResult[] = [];
    for (const definition of CHECK_DEFINITIONS) {
      const provider = providers.get(definition.id);
      const resolution = await resolve(definition.id);
      checks.push({
        id: definition.id,
        displayName: provider?.displayName ?? definition.id,
        settingKey: definition.settingKey,
        fixCommand: definition.fixCommand,
        resolution,
      });
    }

    const diagnosis: Diagnosis = {
      checks,
      allFound: checks.every((check) => check.resolution.found),
    };
    lastDiagnosis = diagnosis;
    changeEmitter.fire(diagnosis);
    return diagnosis;
  }

  return {
    resolve,
    refreshDiagnosis,
    getDiagnosis: () => lastDiagnosis,
    onDidChangeDiagnosis: changeEmitter.event,
    dispose: () => changeEmitter.dispose(),
  };
}

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  const disposables: vscode.Disposable[] = [
    vscode.commands.registerCommand("erlangDevKit.toolchain.runDoctor", () =>
      runDoctorCommand(deps.toolchain, deps.logger),
    ),
    vscode.commands.registerCommand("erlangDevKit.elp.install", async () => {
      await ensureElpInstalled(deps.toolchain, context.globalStorageUri.fsPath, deps.logger);
      await deps.toolchain.refreshDiagnosis();
    }),
    vscode.commands.registerCommand("erlangDevKit.edb.install", async () => {
      await ensureEdbInstalled(deps.toolchain, context.globalStorageUri.fsPath, deps.logger);
      await deps.toolchain.refreshDiagnosis();
    }),
  ];
  context.subscriptions.push(...disposables);
  return vscode.Disposable.from(...disposables);
}
