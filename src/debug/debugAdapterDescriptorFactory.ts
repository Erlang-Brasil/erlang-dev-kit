import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireEdb } from "../toolchain/guards.js";

/** Starts `edb dap` (docs/DAP.md: "Run $PATH_TO_EDB/edb dap") as the debug adapter process. */
export function createEdbDebugAdapterDescriptorFactory(deps: {
  toolchain: Toolchain;
  logger: LoggerLike;
}): vscode.DebugAdapterDescriptorFactory {
  return {
    async createDebugAdapterDescriptor(): Promise<vscode.DebugAdapterDescriptor | undefined> {
      const edb = await requireEdb(deps.toolchain, deps.logger);
      if (!edb) {
        return undefined;
      }
      return new vscode.DebugAdapterExecutable(edb.path, ["dap"]);
    },
  };
}
