import { spawn } from "node:child_process";
import type * as vscode from "vscode";
import type { LoggerLike } from "./logger.js";

export interface RunProcessOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs?: number;
  readonly cancellationToken?: vscode.CancellationToken;
  readonly logger?: LoggerLike;
  /** Written to the process's stdin, which is then closed. Omit to close stdin immediately. */
  readonly input?: string;
}

export interface ProcessResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
}

export class ProcessCancelledError extends Error {
  constructor() {
    super("Process was cancelled");
    this.name = "ProcessCancelledError";
  }
}

export class ProcessTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Process timed out after ${timeoutMs}ms`);
    this.name = "ProcessTimeoutError";
  }
}

/**
 * Runs a command through a single codepath so every module gets cancellation,
 * timeouts, logging and encoding handled the same way (AGENTS.md §3).
 */
export function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions = {},
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    options.logger?.debug(`$ ${command} ${args.join(" ")}`);

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      shell: false,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = options.timeoutMs
      ? setTimeout(() => {
          settled = true;
          child.kill();
          reject(new ProcessTimeoutError(options.timeoutMs!));
        }, options.timeoutMs)
      : undefined;

    const cancelListener = options.cancellationToken?.onCancellationRequested(() => {
      settled = true;
      child.kill();
      reject(new ProcessCancelledError());
    });

    if (options.input !== undefined) {
      child.stdin.end(options.input, "utf8");
    } else {
      child.stdin.end();
    }

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      cancelListener?.dispose();
      reject(err);
    });

    child.on("close", (exitCode) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      cancelListener?.dispose();
      options.logger?.debug(`${command} exited with code ${String(exitCode)}`);
      resolve({ stdout, stderr, exitCode });
    });
  });
}
