import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { createEunitTestController } from "./testController.js";

export function register(
  context: vscode.ExtensionContext,
  deps: { toolchain: Toolchain; logger: LoggerLike },
): vscode.Disposable {
  return createEunitTestController({ ...deps, context });
}
