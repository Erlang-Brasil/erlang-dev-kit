import { runProcess } from "../../core/process.js";
import type { LoggerLike } from "../../core/logger.js";
import type { ToolchainConfig } from "../../core/config.js";
import { findOnPath, guessSource } from "../pathLookup.js";
import type { ToolProvider, ToolResolution } from "../types.js";

export function createRebar3Provider(deps: {
  getConfig: () => ToolchainConfig;
  logger: LoggerLike;
}): ToolProvider {
  return {
    id: "rebar3",
    displayName: "rebar3",
    async resolve(): Promise<ToolResolution> {
      const configured = deps.getConfig().rebar3Path;
      const candidate = configured || (await findOnPath("rebar3", deps.logger));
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

async function readVersion(rebar3Path: string, logger: LoggerLike): Promise<string | undefined> {
  const result = await runProcess(rebar3Path, ["version"], { logger, timeoutMs: 15_000 }).catch(
    () => undefined,
  );
  if (!result) {
    return undefined;
  }
  // rebar3 prints its banner to stdout on success; be lenient about exit code since
  // some builds exit non-zero on a mismatched OTP while still printing something useful.
  const output = (result.stdout || result.stderr)
    .split(/\r?\n/)
    .find((line) => line.trim().length > 0);
  return output?.trim();
}
