import * as path from "node:path";
import { EDB_VERSION } from "./manifest.js";

export function getEdbInstallDir(storageDir: string, platform: string): string {
  return path.join(storageDir, "edb", EDB_VERSION, platform);
}

/** The extracted tarball's top-level launcher script — there is no `.exe` variant (no Windows build). */
export function getEdbBinaryPath(installDir: string): string {
  return path.join(installDir, `edb-${EDB_VERSION}`, "edb");
}
