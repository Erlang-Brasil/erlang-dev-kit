import type { LoggerLike } from "../core/logger.js";

export interface HexPackage {
  readonly name: string;
  readonly description: string | undefined;
  readonly licenses: readonly string[];
  readonly latestVersion: string;
  readonly downloads: number;
  readonly htmlUrl: string;
  /** The ready-made `rebar.config` dependency snippet Hex itself returns, e.g. `{cowboy, "2.21.0"}` — confirmed via a real `curl`. */
  readonly rebarConfigText: string;
}

interface HexApiPackage {
  readonly name?: string;
  readonly meta?: { readonly description?: string; readonly licenses?: readonly string[] };
  readonly latest_stable_version?: string;
  readonly latest_version?: string;
  readonly downloads?: { readonly all?: number };
  readonly html_url?: string;
  readonly configs?: { readonly "rebar.config"?: string };
}

function toHexPackage(raw: HexApiPackage): HexPackage | undefined {
  const name = raw.name;
  const latestVersion = raw.latest_stable_version ?? raw.latest_version;
  const rebarConfigText = raw.configs?.["rebar.config"];
  if (!name || !latestVersion || !rebarConfigText) {
    return undefined;
  }
  return {
    name,
    description: raw.meta?.description,
    licenses: raw.meta?.licenses ?? [],
    latestVersion,
    downloads: raw.downloads?.all ?? 0,
    htmlUrl: raw.html_url ?? `https://hex.pm/packages/${name}`,
    rebarConfigText,
  };
}

/** Confirmed via a real `curl` against `GET https://hex.pm/api/packages?search=<query>&sort=downloads`. */
export async function searchPackages(query: string, logger: LoggerLike): Promise<HexPackage[]> {
  const url = `https://hex.pm/api/packages?search=${encodeURIComponent(query)}&sort=downloads`;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      logger.warn(`Hex search failed: ${response.status} ${response.statusText}`);
      return [];
    }
    const raw = (await response.json()) as HexApiPackage[];
    return raw.map(toHexPackage).filter((pkg): pkg is HexPackage => pkg !== undefined);
  } catch (error) {
    logger.warn(`Hex search failed: ${String(error)}`);
    return [];
  }
}
