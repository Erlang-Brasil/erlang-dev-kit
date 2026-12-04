import * as path from "node:path";
import { ELP_VERSION } from "./manifest.js";

export function getElpInstallDir(
  storageDir: string,
  platform: string,
  arch: string,
  otpMajor: string,
): string {
  return path.join(storageDir, "elp", ELP_VERSION, `${platform}-${arch}-otp${otpMajor}`);
}

export function getElpBinaryPath(installDir: string): string {
  return path.join(installDir, process.platform === "win32" ? "elp.exe" : "elp");
}
