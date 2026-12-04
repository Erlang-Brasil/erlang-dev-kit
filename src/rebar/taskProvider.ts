import * as vscode from "vscode";
import type { LoggerLike } from "../core/logger.js";
import type { Toolchain } from "../toolchain/index.js";

// Namespaced, not plain "rebar3": pgourlain.erlang registers its own task provider under the
// bare "rebar3" type with an incompatible definition shape, and VS Code happily runs both
// providers for the same type — collide with it and tasks silently go missing.
export const REBAR3_TASK_TYPE = "erlangDevKit.rebar3";

export interface Rebar3TaskDefinition extends vscode.TaskDefinition {
  readonly task: string;
  readonly args?: string[];
}

interface BuiltinTask {
  readonly task: string;
  readonly args: readonly string[];
  readonly group?: vscode.TaskGroup;
  readonly problemMatchers: readonly string[];
}

const BUILTIN_TASKS: readonly BuiltinTask[] = [
  {
    task: "compile",
    args: ["compile"],
    group: vscode.TaskGroup.Build,
    problemMatchers: ["$rebar3-compile"],
  },
  {
    task: "eunit",
    args: ["eunit"],
    group: vscode.TaskGroup.Test,
    problemMatchers: ["$rebar3-compile"],
  },
  { task: "ct", args: ["ct"], group: vscode.TaskGroup.Test, problemMatchers: ["$rebar3-compile"] },
  {
    task: "dialyzer",
    args: ["dialyzer"],
    problemMatchers: ["$rebar3-compile", "$rebar3-dialyzer"],
  },
  {
    task: "release",
    args: ["release"],
    group: vscode.TaskGroup.Build,
    problemMatchers: ["$rebar3-compile"],
  },
];

export class Rebar3TaskProvider implements vscode.TaskProvider<vscode.Task> {
  constructor(
    private readonly toolchain: Toolchain,
    private readonly logger: LoggerLike,
  ) {}

  async provideTasks(): Promise<vscode.Task[]> {
    if (!vscode.workspace.isTrusted) {
      return [];
    }
    const rebar3 = await this.toolchain.resolve("rebar3");
    if (!rebar3.found) {
      return [];
    }

    const tasks: vscode.Task[] = [];
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      if (!(await hasRebarConfig(folder))) {
        continue;
      }
      for (const builtin of BUILTIN_TASKS) {
        tasks.push(
          createTask(
            { type: REBAR3_TASK_TYPE, task: builtin.task, args: [...builtin.args] },
            folder,
            rebar3.path,
            builtin.group,
            builtin.problemMatchers,
          ),
        );
      }
    }
    return tasks;
  }

  async resolveTask(task: vscode.Task): Promise<vscode.Task | undefined> {
    const definition = task.definition as Rebar3TaskDefinition;
    if (!definition.task || task.scope === undefined || task.scope === vscode.TaskScope.Global) {
      return undefined;
    }
    if (!vscode.workspace.isTrusted) {
      this.logger.warn("Skipping rebar3 task: workspace is not trusted.");
      return undefined;
    }
    const rebar3 = await this.toolchain.resolve("rebar3");
    if (!rebar3.found) {
      return undefined;
    }
    const folder = task.scope === vscode.TaskScope.Workspace ? undefined : task.scope;
    if (!folder) {
      return undefined;
    }
    return createTask(definition, folder, rebar3.path, task.group, task.problemMatchers);
  }
}

function createTask(
  definition: Rebar3TaskDefinition,
  folder: vscode.WorkspaceFolder,
  rebar3Path: string,
  group: vscode.TaskGroup | undefined,
  problemMatchers: readonly string[],
): vscode.Task {
  const args = definition.args ?? [definition.task];
  const execution = new vscode.ProcessExecution(rebar3Path, args, { cwd: folder.uri.fsPath });
  const task = new vscode.Task(
    definition,
    folder,
    `rebar3 ${definition.task}`,
    "rebar3",
    execution,
    [...problemMatchers],
  );
  if (group) {
    task.group = group;
  }
  return task;
}

export async function hasRebarConfig(folder: vscode.WorkspaceFolder): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder.uri, "rebar.config"));
    return true;
  } catch {
    return false;
  }
}
