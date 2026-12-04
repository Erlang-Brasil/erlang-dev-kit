import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { downloadAndVerify, extractTarGz } from "./download.js";
import { getEdbBinaryPath, getEdbInstallDir } from "./edbPaths.js";
import { findEdbArtifact } from "./manifest.js";
import type { Toolchain } from "./index.js";
import type { ToolResolution } from "./types.js";

/**
 * Resolves `edb`, offering to download it when it's missing — same shape as
 * `ensureElpInstalled`. Unlike `Toolchain.resolve`, this can prompt the user and perform I/O, so
 * call it only from an explicit user action, never from background diagnosis.
 */
export async function ensureEdbInstalled(
  toolchain: Toolchain,
  storageDir: string,
  logger: LoggerLike,
): Promise<ToolResolution> {
  const existing = await toolchain.resolve("edb");
  if (existing.found) {
    return existing;
  }

  const artifact = findEdbArtifact(process.platform);
  if (!artifact) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("edb has no official build for {0}.", process.platform),
        process.platform === "win32"
          ? vscode.l10n.t(
              "edb's prebuilt release only covers Linux and macOS (its launcher is a bash script). On Windows, build it yourself (e.g. under WSL) and point erlangDevKit.toolchain.edbPath at it.",
            )
          : vscode.l10n.t(
              "Check the edb releases for a compatible build, install it manually, and point erlangDevKit.toolchain.edbPath at it.",
            ),
        [
          {
            label: vscode.l10n.t("Open edb Releases"),
            run: async () => {
              await vscode.env.openExternal(
                vscode.Uri.parse("https://github.com/WhatsApp/edb/releases"),
              );
            },
          },
        ],
      ),
      logger,
    );
    return { found: false };
  }

  const sizeMb = Math.max(1, Math.round(artifact.size / (1024 * 1024)));
  const install = vscode.l10n.t("Install");
  const choice = await vscode.window.showInformationMessage(
    vscode.l10n.t(
      "Erlang Dev Kit needs edb (the Erlang debugger) to debug your project. Download it now (~{0} MB)?",
      sizeMb,
    ),
    install,
  );
  if (choice !== install) {
    return { found: false };
  }

  const installDir = getEdbInstallDir(storageDir, process.platform);
  const binaryPath = getEdbBinaryPath(installDir);

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: vscode.l10n.t("Downloading edb…"),
        cancellable: false,
      },
      async (progress) => {
        const tmpArchive = path.join(
          await fs.promises.mkdtemp(path.join(os.tmpdir(), "edb-")),
          "edb.tar.gz",
        );
        let lastPercent = 0;
        await downloadAndVerify(artifact.url, artifact.sha256, tmpArchive, {
          logger,
          onProgress: (received, total) => {
            if (!total) {
              return;
            }
            const percent = Math.floor((received / total) * 100);
            if (percent > lastPercent) {
              progress.report({ increment: percent - lastPercent });
              lastPercent = percent;
            }
          },
        });
        progress.report({ message: vscode.l10n.t("Extracting…") });
        await extractTarGz(tmpArchive, installDir, logger);
        await fs.promises.chmod(binaryPath, 0o755);
        await fs.promises.rm(path.dirname(tmpArchive), { recursive: true, force: true });
      },
    );
  } catch (error) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("Failed to install edb."),
        error instanceof Error ? error.message : String(error),
      ),
      logger,
    );
    return { found: false };
  }

  return toolchain.resolve("edb");
}
