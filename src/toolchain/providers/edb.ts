import * as fs from "node:fs";
import { runProcess } from "../../core/process.js";
import type { LoggerLike } from "../../core/logger.js";
import type { ToolchainConfig } from "../../core/config.js";
import { findOnPath, guessSource } from "../pathLookup.js";
import { getEdbBinaryPath, getEdbInstallDir } from "../edbPaths.js";
import type { ToolProvider, ToolResolution } from "../types.js";

export function createEdbProvider(deps: {
  getConfig: () => ToolchainConfig;
  logger: LoggerLike;
  storageDir: string;
}): ToolProvider {
  return {
    id: "edb",
    displayName: "edb (Erlang debugger)",
    async resolve(): Promise<ToolResolution> {
      const configured = deps.getConfig().edbPath;
      if (configured) {
        return {
          found: true,
          path: configured,
          version: await readVersion(configured, deps.logger),
          source: "config",
        };
      }

      const installDir = getEdbInstallDir(deps.storageDir, process.platform);
      const binaryPath = getEdbBinaryPath(installDir);
      if (await isExecutable(binaryPath)) {
        return {
          found: true,
          path: binaryPath,
          version: await readVersion(binaryPath, deps.logger),
          source: "managed",
        };
      }

      const onPath = await findOnPath("edb", deps.logger);
      if (onPath) {
        return {
          found: true,
          path: onPath,
          version: await readVersion(onPath, deps.logger),
          source: guessSource(onPath),
        };
      }

      return { found: false };
    },
  };
}

/**
 * `edb dap` is the only CLI usage the docs describe (docs/DAP.md) — there's no documented
 * `--version` flag, so this is best-effort and simply leaves `version` undefined on failure,
 * same as every other optional-version read in this codebase.
 */
async function readVersion(edbPath: string, logger: LoggerLike): Promise<string | undefined> {
  const result = await runProcess(edbPath, ["--version"], { logger, timeoutMs: 10_000 }).catch(
    () => undefined,
  );
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  return result.stdout.trim() || undefined;
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    await fs.promises.access(path, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
