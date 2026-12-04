import { runProcess } from "../../core/process.js";
import type { LoggerLike } from "../../core/logger.js";
import type { ToolchainConfig } from "../../core/config.js";
import { findOnPath, guessSource } from "../pathLookup.js";
import type { ToolProvider, ToolResolution } from "../types.js";

/**
 * erlfmt ships no prebuilt binaries (confirmed against its README): it's normally added as a
 * rebar3 project plugin, or built from source as a standalone escript. We only detect it — on
 * PATH, or wherever the user points us — we never try to download or manage it ourselves.
 */
export function createErlfmtProvider(deps: {
  getConfig: () => ToolchainConfig;
  logger: LoggerLike;
}): ToolProvider {
  return {
    id: "erlfmt",
    displayName: "erlfmt",
    async resolve(): Promise<ToolResolution> {
      const configured = deps.getConfig().erlfmtPath;
      const candidate = configured || (await findOnPath("erlfmt", deps.logger));
      if (!candidate) {
        return { found: false };
      }

      const version = await readVersion(candidate, deps.logger);
      return {
        found: true,
        path: candidate,
        version,
        source: configured ? "config" : guessSource(candidate),
      };
    },
  };
}

async function readVersion(erlfmtPath: string, logger: LoggerLike): Promise<string | undefined> {
  const result = await runProcess(erlfmtPath, ["--version"], { logger, timeoutMs: 10_000 }).catch(
    () => undefined,
  );
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  return result.stdout.trim() || undefined;
}
