import { runProcess } from "../../core/process.js";
import type { LoggerLike } from "../../core/logger.js";
import type { ToolchainConfig } from "../../core/config.js";
import { findOnPath, guessSource } from "../pathLookup.js";
import type { ToolProvider, ToolResolution } from "../types.js";

const OTP_RELEASE_SCRIPT = 'io:format("~s", [erlang:system_info(otp_release)]), halt().';

export function createErlProvider(deps: {
  getConfig: () => ToolchainConfig;
  logger: LoggerLike;
}): ToolProvider {
  return {
    id: "erl",
    displayName: "Erlang/OTP",
    async resolve(): Promise<ToolResolution> {
      const configured = deps.getConfig().erlPath;
      const candidate = configured || (await findOnPath("erl", deps.logger));
      if (!candidate) {
        return { found: false };
      }

      const version = await readOtpRelease(candidate, deps.logger);
      return {
        found: true,
        path: candidate,
        version,
        source: configured ? "config" : guessSource(candidate),
      };
    },
  };
}

async function readOtpRelease(erlPath: string, logger: LoggerLike): Promise<string | undefined> {
  const result = await runProcess(erlPath, ["-noshell", "-eval", OTP_RELEASE_SCRIPT], {
    logger,
    timeoutMs: 10_000,
  }).catch(() => undefined);
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  return result.stdout.trim() || undefined;
}
