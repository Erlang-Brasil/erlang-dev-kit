import * as vscode from "vscode";
import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";
import { requireEdb, requireRebar3, requireTrustedWorkspace } from "../toolchain/guards.js";
import { listUmbrellaApps } from "../rebar/umbrella.js";
import { EDB_DEBUG_TYPE } from "../debug/debugConfigurationProvider.js";
import { isOtpCompatibleWithEdb } from "../debug/otpCompatibility.js";
import { warnAboutNodeFreeze } from "../debug/freezeWarning.js";
import { discoverModuleTests } from "./eunitDiscovery.js";
import { runEunit, type EunitTestResult } from "./eunitRunner.js";
import { discoverSuiteCases, isCtSuiteFile } from "./ctDiscovery.js";
import { runCt, type CtTestResult } from "./ctRunner.js";
import { readCoverage } from "./coverage.js";

type RunMode = "run" | "debug" | "coverage";

export const EUNIT_CONTROLLER_ID = "erlangDevKit.eunit";

/** One app's `test/` folder: either the workspace folder itself, or one umbrella `apps/<name>`. */
interface AppRoot {
  readonly appName: string | undefined;
  readonly rootUri: vscode.Uri;
  readonly testDirUri: vscode.Uri;
}

interface TestEntry {
  readonly kind: "eunit" | "ct";
  readonly module: string;
  readonly name: string;
  readonly appRoot: AppRoot;
  readonly folder: vscode.WorkspaceFolder;
  /** CT only: the suite's absolute source path (`rebar3 ct --suite=`) and its full case list. */
  readonly suitePath?: string;
  readonly allCases?: readonly string[];
}

export function createEunitTestController(deps: {
  toolchain: Toolchain;
  logger: LoggerLike;
  context: vscode.ExtensionContext;
}): vscode.Disposable {
  const controller = vscode.tests.createTestController(EUNIT_CONTROLLER_ID, "EUnit");
  const testEntries = new Map<string, TestEntry>();
  const coverageDetails = new Map<string, vscode.FileCoverageDetail[]>();

  const runProfile = controller.createRunProfile(
    vscode.l10n.t("Run"),
    vscode.TestRunProfileKind.Run,
    (request, token) => runHandler(request, token, "run"),
    true,
  );
  const debugProfile = controller.createRunProfile(
    vscode.l10n.t("Debug"),
    vscode.TestRunProfileKind.Debug,
    (request, token) => runHandler(request, token, "debug"),
    true,
  );
  const coverageProfile = controller.createRunProfile(
    vscode.l10n.t("Run with Coverage"),
    vscode.TestRunProfileKind.Coverage,
    (request, token) => runHandler(request, token, "coverage"),
    false,
  );
  coverageProfile.loadDetailedCoverage = async (_run, fileCoverage) =>
    coverageDetails.get(fileCoverage.uri.toString()) ?? [];

  controller.resolveHandler = async (item) => {
    if (!item) {
      await discoverWorkspace();
    }
  };

  const fileWatcher = vscode.workspace.createFileSystemWatcher("**/test/*.erl");
  fileWatcher.onDidChange(() => void discoverWorkspace());
  fileWatcher.onDidCreate(() => void discoverWorkspace());
  fileWatcher.onDidDelete(() => void discoverWorkspace());

  async function discoverWorkspace(): Promise<void> {
    if (!vscode.workspace.isTrusted) {
      return;
    }
    const erl = await deps.toolchain.resolve("erl");
    const rebar3 = await deps.toolchain.resolve("rebar3");
    if (!erl.found || !rebar3.found) {
      return;
    }

    controller.items.replace([]);
    testEntries.clear();

    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const roots = await findAppRoots(folder);
      if (roots.length === 0) {
        continue;
      }
      await compileTests(rebar3.path, folder.uri.fsPath, deps.logger);
      for (const root of roots) {
        await discoverAppRoot(folder, root, erl.path);
      }
    }
  }

  async function discoverAppRoot(
    folder: vscode.WorkspaceFolder,
    root: AppRoot,
    erlPath: string,
  ): Promise<void> {
    let moduleFiles: [string, vscode.FileType][];
    try {
      moduleFiles = await vscode.workspace.fs.readDirectory(root.testDirUri);
    } catch {
      return;
    }

    const appItem = root.appName
      ? getOrCreateItem(
          controller,
          controller.items,
          `app:${root.appName}`,
          root.appName,
          root.rootUri,
        )
      : undefined;
    const targetCollection = appItem ? appItem.children : controller.items;
    const beamDir = testBeamDir(folder, root);

    for (const [fileName, fileType] of moduleFiles) {
      if ((fileType & vscode.FileType.File) === 0 || !fileName.endsWith(".erl")) {
        continue;
      }
      const moduleName = fileName.replace(/\.erl$/, "");
      const sourceUri = vscode.Uri.joinPath(root.testDirUri, fileName);
      const kind: TestEntry["kind"] = isCtSuiteFile(fileName) ? "ct" : "eunit";

      const tests =
        kind === "ct"
          ? await discoverSuiteCases({
              erlPath,
              testBeamDir: beamDir,
              moduleName,
              sourcePath: sourceUri.fsPath,
              logger: deps.logger,
            })
          : await discoverModuleTests({
              erlPath,
              testBeamDir: beamDir,
              moduleName,
              sourcePath: sourceUri.fsPath,
              logger: deps.logger,
            });
      if (tests.length === 0) {
        continue;
      }
      const allCases = tests.map((test) => test.name);

      const moduleItem = getOrCreateItem(
        controller,
        targetCollection,
        `module:${root.appName ?? ""}:${moduleName}`,
        moduleName,
        sourceUri,
      );
      moduleItem.children.replace([]);

      for (const test of tests) {
        const testItem = controller.createTestItem(
          `test:${root.appName ?? ""}:${moduleName}:${test.name}`,
          test.name,
          sourceUri,
        );
        if (test.line !== undefined) {
          testItem.range = new vscode.Range(test.line, 0, test.line, 0);
        }
        moduleItem.children.add(testItem);
        testEntries.set(testItem.id, {
          kind,
          module: moduleName,
          name: test.name,
          appRoot: root,
          folder,
          suitePath: kind === "ct" ? sourceUri.fsPath : undefined,
          allCases: kind === "ct" ? allCases : undefined,
        });
      }
    }
  }

  async function runHandler(
    request: vscode.TestRunRequest,
    token: vscode.CancellationToken,
    mode: RunMode,
  ): Promise<void> {
    if (!(await requireTrustedWorkspace(deps.logger))) {
      return;
    }
    const rebar3 = await requireRebar3(deps.toolchain, deps.logger);
    if (!rebar3) {
      return;
    }
    const erl = await deps.toolchain.resolve("erl");

    const items = collectLeafItems(request, controller);
    const run = controller.createTestRun(request);
    for (const item of items) {
      run.started(item);
    }

    const byRoot = groupByAppRoot(items, testEntries);
    for (const [root, group] of byRoot) {
      if (token.isCancellationRequested) {
        break;
      }
      const eunitGroup = group.filter(({ entry }) => entry.kind === "eunit");
      const ctGroups = groupBySuite(group.filter(({ entry }) => entry.kind === "ct"));
      const cover = mode === "coverage";

      if (mode === "debug") {
        if (eunitGroup.length > 0) {
          await debugEunitTests(root, eunitGroup, run, deps);
        }
        for (const ctGroup of ctGroups.values()) {
          await debugCtTests(root, ctGroup, run, deps);
        }
        continue;
      }
      if (eunitGroup.length > 0) {
        await runEunitTests(rebar3.path, root, eunitGroup, run, deps.logger, cover);
      }
      for (const ctGroup of ctGroups.values()) {
        await runCtTests(rebar3.path, root, ctGroup, run, deps.logger, cover);
      }
      if (cover && erl.found) {
        await collectCoverage(
          root,
          group[0]?.entry.folder,
          erl.path,
          run,
          coverageDetails,
          deps.logger,
        );
      }
    }
    run.end();
  }

  const disposables = [controller, runProfile, debugProfile, coverageProfile, fileWatcher];
  deps.context.subscriptions.push(...disposables);
  void discoverWorkspace();
  return vscode.Disposable.from(...disposables);
}

async function runEunitTests(
  rebar3Path: string,
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  run: vscode.TestRun,
  logger: LoggerLike,
  cover: boolean,
): Promise<void> {
  const { results } = await runEunit({
    rebar3Path,
    cwd: rebar3Cwd(root, group),
    request: {
      tests: group.map(({ entry }) => ({ module: entry.module, name: entry.name })),
      cover,
    },
    logger,
  });
  applyResults(group, results, run);
}

async function runCtTests(
  rebar3Path: string,
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  run: vscode.TestRun,
  logger: LoggerLike,
  cover: boolean,
): Promise<void> {
  const first = group[0]?.entry;
  if (!first?.suitePath || !first.allCases) {
    return;
  }
  const { results } = await runCt({
    rebar3Path,
    cwd: rebar3Cwd(root, group),
    suiteModule: first.module,
    request: {
      suitePath: first.suitePath,
      allCases: first.allCases,
      cases: group.map(({ entry }) => entry.name),
      cover,
    },
    logger,
  });
  applyResults(group, results, run);
}

/**
 * `rebar3 as test compile`/discovery always runs from the workspace folder root, so that's where
 * `_build` lands — confirmed against a real umbrella-shaped layout would otherwise diverge, since
 * an app's own folder (`apps/<name>`) has no `rebar.config` of its own for rebar3 to find.
 */
function rebar3Cwd(
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
): string {
  return group[0]?.entry.folder.uri.fsPath ?? root.rootUri.fsPath;
}

function applyResults(
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  results: readonly (EunitTestResult | CtTestResult)[],
  run: vscode.TestRun,
): void {
  for (const { item, entry } of group) {
    const result = results.find((r) => r.module === entry.module && r.name === entry.name);
    if (!result) {
      run.skipped(item);
      continue;
    }
    if (result.status === "passed") {
      run.passed(item);
    } else if (result.status === "skipped") {
      run.skipped(item);
    } else {
      const message = new vscode.TestMessage(result.detail ?? "Test failed.");
      if (result.file && result.line !== undefined) {
        message.location = new vscode.Location(
          vscode.Uri.file(result.file),
          new vscode.Position(result.line - 1, 0),
        );
      }
      run.failed(item, message);
    }
  }
}

/**
 * Runs `eunit:test/1` inside an `erlang-edb` launch session instead of a plain shell, reusing the
 * exact launch mechanism `debug/debugConfigurationProvider.ts` validated against the real edb
 * binary — breakpoints already set in test or production code trigger naturally.
 */
async function debugEunitTests(
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  run: vscode.TestRun,
  deps: { toolchain: Toolchain; logger: LoggerLike; context: vscode.ExtensionContext },
): Promise<void> {
  const eunitCall = buildEunitEvalCall(group.map(({ entry }) => entry));
  await debugViaEdbShell(root, group, run, eunitCall, "Debug EUnit tests", deps);
}

async function debugCtTests(
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  run: vscode.TestRun,
  deps: { toolchain: Toolchain; logger: LoggerLike; context: vscode.ExtensionContext },
): Promise<void> {
  const first = group[0]?.entry;
  if (!first?.module) {
    return;
  }
  const caseNames = group.map(({ entry }) => entry.name);
  const ctCall = `ct:run_test([{suite, ${first.module}}, {testcase, [${caseNames.join(",")}]}]).`;
  await debugViaEdbShell(root, group, run, ctCall, "Debug Common Test cases", deps);
}

/**
 * Runs `evalCall` inside an `erlang-edb` launch session instead of a plain shell, reusing the
 * exact launch mechanism `debug/debugConfigurationProvider.ts` validated against the real edb
 * binary — breakpoints already set in test or production code trigger naturally.
 */
async function debugViaEdbShell(
  root: AppRoot,
  group: readonly { item: vscode.TestItem; entry: TestEntry }[],
  run: vscode.TestRun,
  evalCall: string,
  sessionName: string,
  deps: { toolchain: Toolchain; logger: LoggerLike; context: vscode.ExtensionContext },
): Promise<void> {
  if (!(await requireEdb(deps.toolchain, deps.logger))) {
    for (const { item } of group) {
      run.skipped(item);
    }
    return;
  }
  const erl = await deps.toolchain.resolve("erl");
  if (!isOtpCompatibleWithEdb(erl.found ? erl.version : undefined)) {
    for (const { item } of group) {
      run.skipped(item);
    }
    return;
  }

  const rebar3 = await deps.toolchain.resolve("rebar3");
  const rebar3Command = rebar3.found ? rebar3.path : "rebar3";

  await warnAboutNodeFreeze(deps.context, deps.logger);
  const folder = group[0]?.entry.folder;
  if (!folder) {
    return;
  }
  const started = await vscode.debug.startDebugging(folder, {
    type: EDB_DEBUG_TYPE,
    request: "launch",
    name: vscode.l10n.t(sessionName),
    runInTerminal: {
      kind: "integrated",
      title: "rebar3 shell (debug)",
      cwd: rebar3Cwd(root, group),
      args: [
        "sh",
        "-c",
        'exec $0 "$@" --eval="$EDB_DAP_DEBUGGEE_INIT"',
        rebar3Command,
        "as",
        "test",
        "shell",
        "--eval",
        evalCall,
      ],
    },
    config: {
      nameDomain: "shortnames",
      nodeInitCodeInEnvVar: "EDB_DAP_DEBUGGEE_INIT",
      timeout: 300,
    },
  });

  if (!started) {
    for (const { item } of group) {
      run.skipped(item);
    }
  }
}

function buildEunitEvalCall(entries: readonly { module: string; name: string }[]): string {
  const byModule = new Map<string, string[]>();
  for (const entry of entries) {
    const names = byModule.get(entry.module) ?? [];
    names.push(entry.name);
    byModule.set(entry.module, names);
  }
  const targets = Array.from(byModule.entries())
    .flatMap(([module, names]) => names.map((name) => `{${module},${name}}`))
    .join(",");
  return `eunit:test([${targets}]).`;
}

function groupByAppRoot(
  items: readonly vscode.TestItem[],
  testEntries: ReadonlyMap<string, TestEntry>,
): Map<AppRoot, Array<{ item: vscode.TestItem; entry: TestEntry }>> {
  const groups = new Map<AppRoot, Array<{ item: vscode.TestItem; entry: TestEntry }>>();
  for (const item of items) {
    const entry = testEntries.get(item.id);
    if (!entry) {
      continue;
    }
    const existing = groups.get(entry.appRoot) ?? [];
    existing.push({ item, entry });
    groups.set(entry.appRoot, existing);
  }
  return groups;
}

/** CT cases must be run per-suite (each `rebar3 ct` call takes one `--suite=`). */
function groupBySuite(
  items: readonly { item: vscode.TestItem; entry: TestEntry }[],
): Map<string, Array<{ item: vscode.TestItem; entry: TestEntry }>> {
  const groups = new Map<string, Array<{ item: vscode.TestItem; entry: TestEntry }>>();
  for (const candidate of items) {
    const key = candidate.entry.suitePath ?? candidate.entry.module;
    const existing = groups.get(key) ?? [];
    existing.push(candidate);
    groups.set(key, existing);
  }
  return groups;
}

function collectLeafItems(
  request: vscode.TestRunRequest,
  controller: vscode.TestController,
): vscode.TestItem[] {
  const roots: vscode.TestItem[] = [];
  if (request.include) {
    roots.push(...request.include);
  } else {
    controller.items.forEach((item) => roots.push(item));
  }

  const excluded = new Set(request.exclude ?? []);
  const leaves: vscode.TestItem[] = [];
  const visit = (item: vscode.TestItem): void => {
    if (excluded.has(item)) {
      return;
    }
    if (item.children.size === 0) {
      leaves.push(item);
      return;
    }
    item.children.forEach(visit);
  };
  roots.forEach(visit);
  return leaves;
}

function getOrCreateItem(
  controller: vscode.TestController,
  collection: vscode.TestItemCollection,
  id: string,
  label: string,
  uri: vscode.Uri,
): vscode.TestItem {
  const existing = collection.get(id);
  if (existing) {
    return existing;
  }
  const item = controller.createTestItem(id, label, uri);
  collection.add(item);
  return item;
}

/**
 * Finds every app's `test/` folder: either `<folder>/test` directly, or `<folder>/apps/<name>/test`
 * for each umbrella app (reusing {@link listUmbrellaApps}, the same detection `rebar/umbrella.ts`
 * uses for the sidebar panel's scope picker).
 */
async function findAppRoots(folder: vscode.WorkspaceFolder): Promise<AppRoot[]> {
  const umbrellaApps = await listUmbrellaApps(folder.uri);
  if (!umbrellaApps) {
    return [
      {
        appName: undefined,
        rootUri: folder.uri,
        testDirUri: vscode.Uri.joinPath(folder.uri, "test"),
      },
    ];
  }
  return umbrellaApps.map((appName) => {
    const rootUri = vscode.Uri.joinPath(folder.uri, "apps", appName);
    return { appName, rootUri, testDirUri: vscode.Uri.joinPath(rootUri, "test") };
  });
}

/**
 * `rebar3 as test compile` places compiled test modules at `_build/test/lib/<app>/test/*.beam`
 * (confirmed against a real compile of test/fixtures/hello_app) — separate from `ebin`, where
 * `src/*.erl` lands.
 */
function testBeamDir(folder: vscode.WorkspaceFolder, root: AppRoot): string {
  const appName = root.appName ?? folder.name;
  return vscode.Uri.joinPath(folder.uri, "_build", "test", "lib", appName, "test").fsPath;
}

/**
 * `rebar3 eunit --cover`/`rebar3 ct --cover` write to `_build/test/cover/eunit.coverdata` and
 * `ct.coverdata` respectively (confirmed against real runs) — both are read if present, since a
 * coverage run can include both EUnit and CT groups for the same app.
 */
async function collectCoverage(
  root: AppRoot,
  folder: vscode.WorkspaceFolder | undefined,
  erlPath: string,
  run: vscode.TestRun,
  coverageDetails: Map<string, vscode.FileCoverageDetail[]>,
  logger: LoggerLike,
): Promise<void> {
  if (!folder) {
    return;
  }
  const coverDir = vscode.Uri.joinPath(folder.uri, "_build", "test", "cover");
  const moduleNames = await listSrcModules(root.rootUri);
  if (moduleNames.length === 0) {
    return;
  }

  for (const coverDataFile of ["eunit.coverdata", "ct.coverdata"]) {
    const coverDataUri = vscode.Uri.joinPath(coverDir, coverDataFile);
    try {
      await vscode.workspace.fs.stat(coverDataUri);
    } catch {
      continue;
    }

    const byModule = await readCoverage({
      erlPath,
      coverDataFile: coverDataUri.fsPath,
      moduleNames,
      logger,
    });
    for (const [moduleName, lines] of byModule) {
      if (lines.length === 0) {
        continue;
      }
      const sourceUri = vscode.Uri.joinPath(root.rootUri, "src", `${moduleName}.erl`);
      const details: vscode.FileCoverageDetail[] = lines.map(
        (line) => new vscode.StatementCoverage(line.calls, new vscode.Position(line.line - 1, 0)),
      );
      coverageDetails.set(sourceUri.toString(), details);
      run.addCoverage(vscode.FileCoverage.fromDetails(sourceUri, details));
    }
  }
}

async function listSrcModules(rootUri: vscode.Uri): Promise<string[]> {
  try {
    const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(rootUri, "src"));
    return entries
      .filter(([name, type]) => (type & vscode.FileType.File) !== 0 && name.endsWith(".erl"))
      .map(([name]) => name.replace(/\.erl$/, ""));
  } catch {
    return [];
  }
}

async function compileTests(rebar3Path: string, cwd: string, logger: LoggerLike): Promise<void> {
  await runProcess(rebar3Path, ["as", "test", "compile"], {
    cwd,
    logger,
    timeoutMs: 120_000,
  }).catch((error: unknown) => logger.warn(`rebar3 as test compile failed: ${String(error)}`));
}
