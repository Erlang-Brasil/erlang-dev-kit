import * as fs from "node:fs";
import { runProcess } from "../../core/process.js";
import type { LoggerLike } from "../../core/logger.js";
import type { ToolchainConfig } from "../../core/config.js";
import { findOnPath, guessSource } from "../pathLookup.js";
import { getElpBinaryPath, getElpInstallDir } from "../elpPaths.js";
import type { ToolProvider, ToolResolution } from "../types.js";

export function createElpProvider(deps: {
  getConfig: () => ToolchainConfig;
  logger: LoggerLike;
  storageDir: string;
  /** The installed Erlang/OTP major version (e.g. "29"), used to pick a matching managed build. */
  getOtpMajor: () => Promise<string | undefined>;
}): ToolProvider {
  return {
    id: "elp",
    displayName: "ELP (Erlang Language Platform)",
    async resolve(): Promise<ToolResolution> {
      const configured = deps.getConfig().elpPath;
      if (configured) {
        return {
          found: true,
          path: configured,
          version: await readVersion(configured, deps.logger),
          source: "config",
        };
      }

      const otpMajor = await deps.getOtpMajor();
      if (otpMajor) {
        const installDir = getElpInstallDir(
          deps.storageDir,
          process.platform,
          process.arch,
          otpMajor,
        );
        const binaryPath = getElpBinaryPath(installDir);
        if (await isExecutable(binaryPath)) {
          return {
            found: true,
            path: binaryPath,
            version: await readVersion(binaryPath, deps.logger),
            source: "managed",
          };
        }
      }

      const onPath = await findOnPath(
        process.platform === "win32" ? "elp.exe" : "elp",
        deps.logger,
      );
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

async function readVersion(elpPath: string, logger: LoggerLike): Promise<string | undefined> {
  const result = await runProcess(elpPath, ["version"], { logger, timeoutMs: 10_000 }).catch(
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
