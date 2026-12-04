import * as vscode from "vscode";

/** The logging surface most modules depend on, with no `vscode` types — easy to fake in unit tests. */
export interface LoggerLike {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string, err?: unknown): void;
}

export interface Logger extends LoggerLike {
  readonly channel: vscode.LogOutputChannel;
}

export function createLogger(): Logger {
  const channel = vscode.window.createOutputChannel("Erlang Dev Kit", { log: true });

  return {
    channel,
    debug: (message) => channel.debug(message),
    info: (message) => channel.info(message),
    warn: (message) => channel.warn(message),
    error: (message, err) => {
      if (err instanceof Error) {
        channel.error(message, err);
      } else if (err !== undefined) {
        channel.error(`${message}: ${String(err)}`);
      } else {
        channel.error(message);
      }
    },
  };
}
