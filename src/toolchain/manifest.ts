import manifestJson from "./manifest.json";

export interface ElpArtifact {
  readonly platform: "linux" | "darwin" | "win32";
  readonly arch: "x64" | "arm64";
  readonly otpMajor: string;
  readonly url: string;
  readonly sha256: string;
  readonly size: number;
}

export interface EdbArtifact {
  readonly platforms: readonly ("linux" | "darwin")[];
  readonly url: string;
  readonly sha256: string;
  readonly size: number;
}

interface Manifest {
  readonly elp: {
    readonly version: string;
    readonly artifacts: readonly ElpArtifact[];
  };
  readonly edb: {
    readonly version: string;
    readonly artifacts: readonly EdbArtifact[];
  };
}

const manifest = manifestJson as Manifest;

export function findElpArtifact(
  platform: string,
  arch: string,
  otpMajor: string,
): ElpArtifact | undefined {
  return manifest.elp.artifacts.find(
    (artifact) =>
      artifact.platform === platform && artifact.arch === arch && artifact.otpMajor === otpMajor,
  );
}

export const ELP_VERSION = manifest.elp.version;

/**
 * edb ships one universal tarball (a bash launcher plus per-OTP escripts) rather than one build
 * per platform/arch like ELP, so this only ever filters by `platform` — confirmed by downloading
 * the real release asset and inspecting its contents. There is no Windows build: the launcher is
 * a bash script.
 */
export function findEdbArtifact(platform: string): EdbArtifact | undefined {
  return manifest.edb.artifacts.find((artifact) =>
    (artifact.platforms as readonly string[]).includes(platform),
  );
}

export const EDB_VERSION = manifest.edb.version;
