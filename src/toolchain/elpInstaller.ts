import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { ActionableError, showActionableError } from "../core/errors.js";
import type { LoggerLike } from "../core/logger.js";
import { downloadAndVerify, extractTarGz } from "./download.js";
import { getElpBinaryPath, getElpInstallDir } from "./elpPaths.js";
import { findElpArtifact } from "./manifest.js";
import type { Toolchain } from "./index.js";
import type { ToolResolution } from "./types.js";

/**
 * Resolves `elp`, offering to download it (matching the installed OTP major version) when it's
 * missing. Unlike `Toolchain.resolve`, this can prompt the user and perform I/O — call it only
 * from an explicit user action (a command, a button), never from background diagnosis.
 */
export async function ensureElpInstalled(
  toolchain: Toolchain,
  storageDir: string,
  logger: LoggerLike,
): Promise<ToolResolution> {
  const existing = await toolchain.resolve("elp");
  if (existing.found) {
    return existing;
  }

  const erl = await toolchain.resolve("erl");
  if (!erl.found || !erl.version) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("Can't install ELP without Erlang/OTP."),
        vscode.l10n.t("Erlang/OTP was not found. Run the Doctor first."),
      ),
      logger,
    );
    return { found: false };
  }

  const artifact = findElpArtifact(process.platform, process.arch, erl.version);
  if (!artifact) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t(
          "ELP has no build for {0}/{1} on Erlang/OTP {2}.",
          process.platform,
          process.arch,
          erl.version,
        ),
        vscode.l10n.t(
          "Check the ELP releases for a compatible build, install it manually, and point erlangDevKit.toolchain.elpPath at it.",
        ),
        [
          {
            label: vscode.l10n.t("Open ELP Releases"),
            run: async () => {
              await vscode.env.openExternal(
                vscode.Uri.parse("https://github.com/WhatsApp/erlang-language-platform/releases"),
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
      "Erlang Dev Kit needs ELP (the Erlang language server) for completion, diagnostics and formatting. Download it now (~{0} MB)?",
      sizeMb,
    ),
    install,
  );
  if (choice !== install) {
    return { found: false };
  }

  const installDir = getElpInstallDir(
    storageDir,
    artifact.platform,
    artifact.arch,
    artifact.otpMajor,
  );
  const binaryPath = getElpBinaryPath(installDir);

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: vscode.l10n.t("Downloading ELP…"),
        cancellable: false,
      },
      async (progress) => {
        const tmpArchive = path.join(
          await fs.promises.mkdtemp(path.join(os.tmpdir(), "elp-")),
          "elp.tar.gz",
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
        if (process.platform !== "win32") {
          await fs.promises.chmod(binaryPath, 0o755);
        }
        await fs.promises.rm(path.dirname(tmpArchive), { recursive: true, force: true });
      },
    );
  } catch (error) {
    await showActionableError(
      new ActionableError(
        vscode.l10n.t("Failed to install ELP."),
        error instanceof Error ? error.message : String(error),
      ),
      logger,
    );
    return { found: false };
  }

  return toolchain.resolve("elp");
}
