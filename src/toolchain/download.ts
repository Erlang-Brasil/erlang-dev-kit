import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as https from "node:https";
import type { IncomingMessage } from "node:http";
import * as path from "node:path";
import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export class ChecksumMismatchError extends Error {
  constructor(expected: string, actual: string) {
    super(`Checksum mismatch: expected ${expected}, got ${actual}`);
    this.name = "ChecksumMismatchError";
  }
}

export interface DownloadOptions {
  readonly logger?: LoggerLike;
  readonly onProgress?: (receivedBytes: number, totalBytes: number | undefined) => void;
}

/**
 * Downloads `url` to `destPath`, verifying its sha256 before the file is considered valid
 * (AGENTS.md §6: downloaded binaries must come from fixed URLs with a mandatory sha256).
 * Follows redirects, since GitHub release assets 302 to object storage.
 */
export async function downloadAndVerify(
  url: string,
  sha256: string,
  destPath: string,
  options: DownloadOptions = {},
): Promise<void> {
  const tmpPath = `${destPath}.download`;
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

  options.logger?.debug(`Downloading ${url}`);
  const response = await getFollowingRedirects(url);
  const totalBytes = response.headers["content-length"]
    ? Number(response.headers["content-length"])
    : undefined;

  const hash = crypto.createHash("sha256");
  let receivedBytes = 0;
  const fileStream = fs.createWriteStream(tmpPath);

  await new Promise<void>((resolve, reject) => {
    response.on("data", (chunk: Buffer) => {
      hash.update(chunk);
      receivedBytes += chunk.length;
      options.onProgress?.(receivedBytes, totalBytes);
    });
    response.on("error", reject);
    fileStream.on("error", reject);
    fileStream.on("finish", resolve);
    response.pipe(fileStream);
  });

  const actualSha256 = hash.digest("hex");
  if (actualSha256 !== sha256) {
    await fs.promises.unlink(tmpPath).catch(() => undefined);
    throw new ChecksumMismatchError(sha256, actualSha256);
  }

  await fs.promises.rename(tmpPath, destPath);
  options.logger?.debug(`Downloaded and verified ${destPath}`);
}

function getFollowingRedirects(url: string, redirectsLeft = 5): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "erlang-dev-kit-vscode-extension" } }, (response) => {
        const { statusCode, headers } = response;
        if (statusCode && statusCode >= 300 && statusCode < 400 && headers.location) {
          response.resume();
          if (redirectsLeft <= 0) {
            reject(new Error("Too many redirects while downloading"));
            return;
          }
          getFollowingRedirects(new URL(headers.location, url).toString(), redirectsLeft - 1).then(
            resolve,
            reject,
          );
          return;
        }
        if (statusCode !== 200) {
          response.resume();
          reject(new Error(`Download failed with HTTP ${String(statusCode)}`));
          return;
        }
        resolve(response);
      })
      .on("error", reject);
  });
}

/** Extracts a `.tar.gz` using the platform's own `tar` (bundled on Linux, macOS, and Windows 10+). */
export async function extractTarGz(
  archivePath: string,
  destDir: string,
  logger?: LoggerLike,
): Promise<void> {
  await fs.promises.mkdir(destDir, { recursive: true });
  const result = await runProcess("tar", ["xzf", archivePath, "-C", destDir], {
    logger,
    timeoutMs: 120_000,
  });
  if (result.exitCode !== 0) {
    throw new Error(`tar extraction failed (exit ${String(result.exitCode)}): ${result.stderr}`);
  }
}
