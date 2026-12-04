export type ToolId = "erl" | "rebar3" | "elp" | "edb" | "erlfmt";

export type ToolSource = "config" | "path" | "asdf" | "mise" | "managed";

export type ToolResolution =
  | {
      readonly found: true;
      readonly path: string;
      readonly version?: string;
      readonly source: ToolSource;
    }
  | { readonly found: false };

export interface ToolProvider {
  readonly id: ToolId;
  readonly displayName: string;
  resolve(): Promise<ToolResolution>;
}

export interface DoctorCheckResult {
  readonly id: ToolId;
  readonly displayName: string;
  /** Setting the user can point at a custom path for this tool, if any. */
  readonly settingKey?: string;
  /** A command that installs this tool, offered instead of `settingKey` when present. */
  readonly fixCommand?: string;
  readonly resolution: ToolResolution;
}

export interface Diagnosis {
  readonly checks: readonly DoctorCheckResult[];
  readonly allFound: boolean;
}
