import * as vscode from "vscode";

export interface ToolchainConfig {
  readonly erlPath: string;
  readonly rebar3Path: string;
  readonly elpPath: string;
  readonly erlfmtPath: string;
  readonly edbPath: string;
}

/** Reads `erlangDevKit.toolchain.*` fresh on every call — never cache config in module state. */
export function getToolchainConfig(scope?: vscode.ConfigurationScope): ToolchainConfig {
  const config = vscode.workspace.getConfiguration("erlangDevKit.toolchain", scope);
  return {
    erlPath: config.get<string>("erlPath", ""),
    rebar3Path: config.get<string>("rebar3Path", ""),
    elpPath: config.get<string>("elpPath", ""),
    erlfmtPath: config.get<string>("erlfmtPath", ""),
    edbPath: config.get<string>("edbPath", ""),
  };
}
