import * as path from "node:path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const extensionDevelopmentPath = path.resolve(__dirname, "../../..");
  const extensionTestsPath = path.resolve(__dirname, "./suite/index.js");
  const workspacePath = path.resolve(extensionDevelopmentPath, "test/fixtures/hello_app");

  await runTests({
    extensionDevelopmentPath,
    extensionTestsPath,
    launchArgs: [workspacePath, "--disable-extensions"],
  });
}

main().catch((err: unknown) => {
  process.stderr.write(`Failed to run integration tests: ${String(err)}\n`);
  process.exitCode = 1;
});
