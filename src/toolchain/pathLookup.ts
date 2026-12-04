import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";
import type { ToolSource } from "./types.js";

/** Finds `binaryName` on PATH using the platform's own lookup (`where`/`which`). */
export async function findOnPath(
  binaryName: string,
  logger?: LoggerLike,
): Promise<string | undefined> {
  const isWindows = process.platform === "win32";
  const command = isWindows ? "where" : "which";
  const result = await runProcess(command, [binaryName], { logger }).catch(() => undefined);
  if (!result || result.exitCode !== 0) {
    return undefined;
  }
  // `where` can list multiple matches, one per line; the first is what the shell would run.
  const firstLine = result.stdout.split(/\r?\n/).find((line) => line.trim().length > 0);
  return firstLine?.trim();
}

export function guessSource(resolvedPath: string): ToolSource {
  if (resolvedPath.includes(`${sep()}.asdf${sep()}`)) {
    return "asdf";
  }
  if (resolvedPath.includes(`${sep()}mise${sep()}`)) {
    return "mise";
  }
  return "path";
}

function sep(): string {
  return process.platform === "win32" ? "\\" : "/";
}
