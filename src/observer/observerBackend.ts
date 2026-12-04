import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface SysInfo {
  readonly processCount: number;
  readonly portCount: number;
  readonly memoryTotal: number;
  readonly memoryProcesses: number;
  readonly memoryEts: number;
  readonly memoryAtom: number;
  readonly memoryBinary: number;
  readonly memoryCode: number;
  readonly uptimeSeconds: number;
  readonly schedulers: number;
  readonly otpRelease: string;
}

export interface ProcessInfo {
  readonly pid: string;
  /** The process's registered name, or `"-"` when it has none. */
  readonly registeredName: string;
  readonly memory: number;
  readonly messageQueueLen: number;
  readonly reductions: number;
  /** `Module:Function/Arity`, or `"undefined"` for a process that hasn't run yet. */
  readonly currentFunction: string;
  readonly status: string;
}

export interface PortInfo {
  readonly id: string;
  readonly name: string;
  readonly connected: string;
  readonly input: number;
  readonly output: number;
  /** The OS process id for ports backed by one (e.g. a spawned external program), or `"-"`. */
  readonly osPid: string;
}

export interface EtsTableInfo {
  /** The table's name, or (for an unnamed table) its `tid()` formatted with `~p`. */
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly protection: string;
  readonly size: number;
  /** In words, as `ets:info/1`'s `memory` key reports it — not bytes. */
  readonly memoryWords: number;
  readonly owner: string;
}

export type ObserverSnapshot =
  | {
      readonly ok: true;
      readonly sysInfo: SysInfo;
      readonly processes: readonly ProcessInfo[];
      readonly applications: readonly string[];
      readonly ports: readonly PortInfo[];
      readonly etsTables: readonly EtsTableInfo[];
    }
  | { readonly ok: false; readonly reason: string };

function escapeErlangString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** A shortname node (`name@host`) has a bare hostname — a dot in the host part means a longname, unsupported in v1. */
export function looksLikeLongname(nodeName: string): boolean {
  const host = nodeName.split("@")[1];
  return host !== undefined && host.includes(".");
}

/**
 * Builds the `-eval` script run by a disposable hidden node to connect to `nodeName` and gather
 * the same data the real Observer GUI shows, via `runtime_tools`' `observer_backend` module (the
 * data-collection backend the official `wx` GUI itself calls over RPC — see
 * `runtime_tools/src/observer_backend.erl`) plus a plain `erlang:processes/0` +
 * `erlang:process_info/2` sweep for the process table.
 *
 * Confirmed against a real running node:
 * - `erlang:process_info/2` does NOT accept `pid` as an info key (raises `badarg` — the pid is
 *   already known from `erlang:processes/0`).
 * - Enumerating processes and fetching their info must happen in the SAME rpc hop (a closure sent
 *   via `rpc:call(Node, erlang, apply, [Fun, []])`); round-tripping pids through a second rpc call
 *   fails with `badarg` once they've been serialized back to the caller and sent again.
 * - Output is printed as plain tab-separated lines (not a `~p` term) so the TS side never has to
 *   parse an Erlang term — easier and more robust than regexing nested tuples/maps.
 */
export function buildObserverScript(nodeName: string, cookie: string): string {
  const node = escapeErlangString(nodeName);
  const escapedCookie = escapeErlangString(cookie);
  return `
    Node = list_to_atom("${node}"),
    erlang:set_cookie(node(), list_to_atom("${escapedCookie}")),
    case net_kernel:connect_node(Node) of
      false ->
        io:format("error\\tconnect_failed~n", []);
      true ->
        FmtFun = fun(undefined) -> "undefined";
                    (F) -> case F of
                      {M, Fn, A} -> io_lib:format("~p:~p/~p", [M, Fn, A]);
                      Other -> io_lib:format("~p", [Other])
                    end
                 end,
        FmtReg = fun([]) -> "-"; (A) -> atom_to_list(A) end,
        Keys = [registered_name, memory, message_queue_len, reductions, current_function, status],
        CollectProcs = fun() ->
          [begin
            RN = proplists:get_value(registered_name, I),
            Mem = proplists:get_value(memory, I),
            Mql = proplists:get_value(message_queue_len, I),
            Red = proplists:get_value(reductions, I),
            CF = proplists:get_value(current_function, I),
            St = proplists:get_value(status, I),
            {io_lib:format("~p", [P]), FmtReg(RN), Mem, Mql, Red, lists:flatten(FmtFun(CF)), St}
          end || P <- erlang:processes(), I <- [erlang:process_info(P, Keys)], I =/= undefined]
        end,
        FmtOsPid = fun(undefined) -> "-"; (N) -> integer_to_list(N) end,
        CollectPorts = fun() ->
          [begin
            PName = proplists:get_value(name, I),
            Connected = proplists:get_value(connected, I),
            Input = proplists:get_value(input, I),
            Output = proplists:get_value(output, I),
            OsPid = proplists:get_value(os_pid, I),
            {io_lib:format("~p", [Prt]), PName, io_lib:format("~p", [Connected]), Input, Output, FmtOsPid(OsPid)}
          end || Prt <- erlang:ports(), I <- [erlang:port_info(Prt)], I =/= undefined]
        end,
        CollectEts = fun() ->
          [begin
            TName = proplists:get_value(name, I2),
            Type = proplists:get_value(type, I2),
            Protection = proplists:get_value(protection, I2),
            Size = proplists:get_value(size, I2),
            Memory = proplists:get_value(memory, I2),
            Owner = proplists:get_value(owner, I2),
            {io_lib:format("~p", [T]), atom_to_list(TName), atom_to_list(Type), atom_to_list(Protection), Size, Memory, io_lib:format("~p", [Owner])}
          end || T <- ets:all(), I2 <- [ets:info(T)], I2 =/= undefined]
        end,
        Procs = rpc:call(Node, erlang, apply, [CollectProcs, []]),
        Ports = rpc:call(Node, erlang, apply, [CollectPorts, []]),
        EtsTables = rpc:call(Node, erlang, apply, [CollectEts, []]),
        SysInfo = rpc:call(Node, observer_backend, sys_info, []),
        Apps = rpc:call(Node, application, which_applications, []),
        Get = fun(K) -> proplists:get_value(K, SysInfo) end,
        io:format("ok~n"),
        io:format("SYSINFO\\tprocess_count\\t~p\\tport_count\\t~p\\tmemory_total\\t~p\\tmemory_processes\\t~p\\tmemory_ets\\t~p\\tmemory_atom\\t~p\\tmemory_binary\\t~p\\tmemory_code\\t~p\\tuptime\\t~p\\tschedulers\\t~p\\totp_release\\t~s~n",
          [Get(process_count), Get(port_count), Get(total), Get(processes), Get(ets), Get(atom), Get(binary), Get(code), Get(uptime), Get(schedulers), Get(otp_release)]),
        io:format("APPLIST\\t~s~n", [string:join([atom_to_list(A) || {A, _, _} <- Apps], ",")]),
        [io:format("PROC\\t~s\\t~s\\t~p\\t~p\\t~p\\t~s\\t~p~n", [Pid, Reg, Mem, Mql, Red, CF, St]) || {Pid, Reg, Mem, Mql, Red, CF, St} <- Procs],
        [io:format("PORT\\t~s\\t~s\\t~s\\t~p\\t~p\\t~s~n", [PortId, PName2, Connected2, Input2, Output2, OsPid2]) || {PortId, PName2, Connected2, Input2, Output2, OsPid2} <- Ports],
        [io:format("ETS\\t~s\\t~s\\t~s\\t~s\\t~p\\t~p\\t~s~n", [Tid, TName2, Type2, Protection2, Size2, Memory2, Owner2]) || {Tid, TName2, Type2, Protection2, Size2, Memory2, Owner2} <- EtsTables]
    end,
    halt().
  `;
}

/** Pure: parses the tab-separated protocol `buildObserverScript` prints. No `vscode` import, so it's unit-testable directly. */
export function parseObserverSnapshot(stdout: string): ObserverSnapshot {
  const lines = stdout.split("\n").filter((line) => line.length > 0);
  const [firstLine, ...rest] = lines;
  if (firstLine === undefined) {
    return { ok: false, reason: "unparseable_output" };
  }
  const [status, ...statusRest] = firstLine.split("\t");

  if (status === "error") {
    return { ok: false, reason: statusRest[0] ?? "connect_failed" };
  }
  if (status !== "ok") {
    return { ok: false, reason: "unparseable_output" };
  }

  const sysInfoLine = rest.find((line) => line.startsWith("SYSINFO\t"));
  if (!sysInfoLine) {
    return { ok: false, reason: "missing_sysinfo" };
  }
  const sysInfoFields = sysInfoLine.split("\t").slice(1);
  const sysInfoMap = new Map<string, string>();
  for (let i = 0; i + 1 < sysInfoFields.length; i += 2) {
    const key = sysInfoFields[i];
    const value = sysInfoFields[i + 1];
    if (key !== undefined && value !== undefined) {
      sysInfoMap.set(key, value);
    }
  }
  const num = (key: string): number => Number(sysInfoMap.get(key) ?? "0");
  const sysInfo: SysInfo = {
    processCount: num("process_count"),
    portCount: num("port_count"),
    memoryTotal: num("memory_total"),
    memoryProcesses: num("memory_processes"),
    memoryEts: num("memory_ets"),
    memoryAtom: num("memory_atom"),
    memoryBinary: num("memory_binary"),
    memoryCode: num("memory_code"),
    uptimeSeconds: num("uptime"),
    schedulers: num("schedulers"),
    otpRelease: sysInfoMap.get("otp_release") ?? "",
  };

  const processes: ProcessInfo[] = [];
  for (const line of rest) {
    if (!line.startsWith("PROC\t")) {
      continue;
    }
    const fields = line.split("\t").slice(1);
    const [pid, registeredName, memory, messageQueueLen, reductions, currentFunction, status2] =
      fields;
    if (
      pid === undefined ||
      registeredName === undefined ||
      memory === undefined ||
      messageQueueLen === undefined ||
      reductions === undefined ||
      currentFunction === undefined ||
      status2 === undefined
    ) {
      continue;
    }
    processes.push({
      pid,
      registeredName,
      memory: Number(memory),
      messageQueueLen: Number(messageQueueLen),
      reductions: Number(reductions),
      currentFunction,
      status: status2,
    });
  }

  const appListLine = rest.find((line) => line.startsWith("APPLIST\t"));
  const applications = appListLine
    ? (appListLine.split("\t")[1] ?? "").split(",").filter((name) => name.length > 0)
    : [];

  const ports: PortInfo[] = [];
  for (const line of rest) {
    if (!line.startsWith("PORT\t")) {
      continue;
    }
    const [id, name, connected, input, output, osPid] = line.split("\t").slice(1);
    if (
      id === undefined ||
      name === undefined ||
      connected === undefined ||
      input === undefined ||
      output === undefined ||
      osPid === undefined
    ) {
      continue;
    }
    ports.push({ id, name, connected, input: Number(input), output: Number(output), osPid });
  }

  const etsTables: EtsTableInfo[] = [];
  for (const line of rest) {
    if (!line.startsWith("ETS\t")) {
      continue;
    }
    const [id, name, type, protection, size, memoryWords, owner] = line.split("\t").slice(1);
    if (
      id === undefined ||
      name === undefined ||
      type === undefined ||
      protection === undefined ||
      size === undefined ||
      memoryWords === undefined ||
      owner === undefined
    ) {
      continue;
    }
    etsTables.push({
      id,
      name,
      type,
      protection,
      size: Number(size),
      memoryWords: Number(memoryWords),
      owner,
    });
  }

  return { ok: true, sysInfo, processes, applications, ports, etsTables };
}

export interface TraceEvent {
  readonly timestampMs: number;
  readonly pid: string;
  /** `Module:Function/Arity`. */
  readonly mfa: string;
  /** The call's arguments, formatted with `~p` and sanitized to a single line. */
  readonly args: string;
}

export interface TraceRequest {
  readonly module: string;
  readonly func: string;
  /** Omit to trace every arity of `func`. */
  readonly arity?: number;
  readonly durationMs: number;
  readonly maxEvents: number;
}

export type TraceResult =
  | { readonly ok: true; readonly events: readonly TraceEvent[] }
  | { readonly ok: false; readonly reason: string };

/** Hard ceilings enforced by {@link fetchTrace} itself, not just the UI (defense in depth — a `dbg` trace on a hot function can flood the node). */
export const MAX_TRACE_DURATION_MS = 20_000;
export const MAX_TRACE_EVENTS = 1000;

/**
 * Builds the `-eval` script run by a disposable hidden node to trace calls to `Module:Function`
 * on a real running node, via `dbg` — the OTP tracing tool itself, not a reimplementation.
 *
 * Confirmed against a real running node: `dbg:n(Node)` + `dbg:p(all, call)` +
 * `dbg:tpl(Module, Function, [])` relays `{trace, Pid, call, {M, F, Args}}` messages from the
 * traced node back to the local (hidden) node's tracer process over the normal distributed
 * connection — exactly the same mechanism the real `dbg`/`observer` tracing UI uses.
 */
export function buildTraceScript(nodeName: string, cookie: string, request: TraceRequest): string {
  const node = escapeErlangString(nodeName);
  const escapedCookie = escapeErlangString(cookie);
  const module = escapeErlangString(request.module);
  const func = escapeErlangString(request.func);
  const tplCall =
    request.arity === undefined
      ? `dbg:tpl(Mod, Func, [])`
      : `dbg:tpl(Mod, Func, ${request.arity}, [])`;
  return `
    Node = list_to_atom("${node}"),
    erlang:set_cookie(node(), list_to_atom("${escapedCookie}")),
    case net_kernel:connect_node(Node) of
      false ->
        io:format("error\\tconnect_failed~n", []);
      true ->
        Mod = list_to_atom("${module}"),
        Func = list_to_atom("${func}"),
        MaxEvents = ${request.maxEvents},
        DurationMs = ${request.durationMs},
        Sanitize = fun(S) -> re:replace(lists:flatten(S), "[\\t\\n\\r]", " ", [global, {return, list}]) end,
        Collector = fun Loop(Acc, N) when N >= MaxEvents -> Acc;
                        Loop(Acc, N) ->
                          receive
                            {trace, Pid, call, {M, F, Args}} ->
                              Line = io_lib:format("TRACE\\t~p\\t~p\\t~p:~p/~p\\t~s", [erlang:system_time(millisecond), Pid, M, F, length(Args), Sanitize(io_lib:format("~p", [Args]))]),
                              Loop([Line | Acc], N + 1)
                          after DurationMs ->
                            Acc
                          end
                     end,
        Self = self(),
        {ok, _} = dbg:tracer(process, {fun(Msg, S) -> Self ! Msg, S end, 0}),
        {ok, _} = dbg:n(Node),
        {ok, _} = dbg:p(all, call),
        {ok, _} = ${tplCall},
        Lines = Collector([], 0),
        dbg:stop_clear(),
        io:format("ok~n"),
        [io:format("~s~n", [L]) || L <- lists:reverse(Lines)]
    end,
    halt().
  `;
}

/** Pure: parses the `TRACE\t...` protocol `buildTraceScript` prints. No `vscode` import, so it's unit-testable directly. */
export function parseTraceOutput(stdout: string): TraceResult {
  const lines = stdout.split("\n").filter((line) => line.length > 0);
  const [firstLine, ...rest] = lines;
  if (firstLine === undefined) {
    return { ok: false, reason: "unparseable_output" };
  }
  const [status, ...statusRest] = firstLine.split("\t");
  if (status === "error") {
    return { ok: false, reason: statusRest[0] ?? "connect_failed" };
  }
  if (status !== "ok") {
    return { ok: false, reason: "unparseable_output" };
  }

  const events: TraceEvent[] = [];
  for (const line of rest) {
    if (!line.startsWith("TRACE\t")) {
      continue;
    }
    const [, timestampMs, pid, mfa, args] = line.split("\t");
    if (timestampMs === undefined || pid === undefined || mfa === undefined) {
      continue;
    }
    events.push({ timestampMs: Number(timestampMs), pid, mfa, args: args ?? "" });
  }
  return { ok: true, events };
}

/** I/O: spawns a disposable hidden node to run a real `dbg` trace, via {@link buildTraceScript}. */
export async function fetchTrace(
  erlPath: string,
  nodeName: string,
  cookie: string,
  request: TraceRequest,
  logger: LoggerLike,
): Promise<TraceResult> {
  if (looksLikeLongname(nodeName)) {
    return { ok: false, reason: "longname_unsupported" };
  }
  if (request.durationMs > MAX_TRACE_DURATION_MS || request.maxEvents > MAX_TRACE_EVENTS) {
    return { ok: false, reason: "limit_exceeded" };
  }
  try {
    const result = await runProcess(
      erlPath,
      [
        "-noshell",
        "-hidden",
        "-sname",
        randomHelperNodeName(),
        "-setcookie",
        cookie,
        "-eval",
        buildTraceScript(nodeName, cookie, request),
      ],
      { timeoutMs: request.durationMs + 5_000, logger },
    );
    return parseTraceOutput(result.stdout);
  } catch (error) {
    logger.warn(`Failed to fetch trace: ${String(error)}`);
    return { ok: false, reason: "spawn_failed" };
  }
}

export interface ApplicationTree {
  readonly rootPid: string;
  readonly processes: readonly { readonly pid: string; readonly name: string }[];
  readonly links: readonly { readonly parent: string; readonly child: string }[];
}

export type ApplicationTreeResult =
  | { readonly ok: true; readonly tree: ApplicationTree }
  | { readonly ok: false; readonly reason: string };

/**
 * Builds the `-eval` script run by a disposable hidden node to fetch the real supervision tree
 * of `appName`, via `appmon_info` (also part of `runtime_tools`) — the exact backend the real
 * Observer GUI's "Applications" tab calls to draw this same diagram, not a reimplementation.
 *
 * Confirmed against a real running node (`kernel`'s own supervision tree):
 * - `appmon_info:start_link2/3` (via `rpc:call`) starts a `gen_server` on the target node, linked
 *   to our hidden node as `Starter` — if our process exits, the server is torn down with it, so
 *   nothing is left behind on the target node.
 * - `appmon_info:app(Serv, AppNameAtom, OnOff, Opts)` is a LOCAL call (not `rpc:call` — the
 *   `gen_server:cast` it does already crosses the distributed connection on its own); the result
 *   arrives as a `{delivery, _, app, AppName, {RootPid, Procs, Links, _}}` message back to us.
 * - **Real bug found while validating**: `OnOff` must be the literal atom `true`, not `on` — any
 *   other value silently falls into the "turn task off" clause and nothing is ever computed or
 *   sent back.
 * - `{timeout, at_most_once}` is required in `Opts`, or the default (poll every 2s) would keep
 *   recomputing forever since nothing ever calls `app(Serv, AppName, false, ...)` to cancel it.
 * - An application with no supervisor (e.g. a library-only app) returns `{[], [], [], []}` —
 *   surfaced as an empty tree, not an error.
 */
export function buildApplicationTreeScript(
  nodeName: string,
  cookie: string,
  appName: string,
): string {
  const node = escapeErlangString(nodeName);
  const escapedCookie = escapeErlangString(cookie);
  const app = escapeErlangString(appName);
  return `
    Node = list_to_atom("${node}"),
    erlang:set_cookie(node(), list_to_atom("${escapedCookie}")),
    case net_kernel:connect_node(Node) of
      false ->
        io:format("error\\tconnect_failed~n", []);
      true ->
        App = list_to_atom("${app}"),
        Self = self(),
        case rpc:call(Node, appmon_info, start_link2, [Self, Self, []]) of
          {ok, Serv} ->
            ok = appmon_info:app(Serv, App, true, [{info_type, sup}, {timeout, at_most_once}]),
            receive
              {delivery, _, app, App, {RootPid, Procs, Links, _}} ->
                io:format("ok~n"),
                io:format("ROOT\\t~s~n", [RootPid]),
                [io:format("PROC\\t~p\\t~s~n", [Pid, Name]) || {Pid, Name} <- Procs],
                [io:format("LINK\\t~s\\t~s~n", [Parent, Child]) || {Parent, Child} <- Links]
            after 10000 ->
              io:format("error\\ttimeout~n")
            end;
          _Other ->
            io:format("error\\tstart_failed~n")
        end
    end,
    halt().
  `;
}

/** Pure: parses the `ROOT\t...`/`PROC\t...`/`LINK\t...` protocol `buildApplicationTreeScript` prints. No `vscode` import. */
export function parseApplicationTreeOutput(stdout: string): ApplicationTreeResult {
  const lines = stdout.split("\n").filter((line) => line.length > 0);
  const [firstLine, ...rest] = lines;
  if (firstLine === undefined) {
    return { ok: false, reason: "unparseable_output" };
  }
  const [status, ...statusRest] = firstLine.split("\t");
  if (status === "error") {
    return { ok: false, reason: statusRest[0] ?? "connect_failed" };
  }
  if (status !== "ok") {
    return { ok: false, reason: "unparseable_output" };
  }

  const rootLine = rest.find((line) => line.startsWith("ROOT\t"));
  const rootPid = rootLine?.split("\t")[1] ?? "";

  const processes: Array<{ pid: string; name: string }> = [];
  const links: Array<{ parent: string; child: string }> = [];
  for (const line of rest) {
    if (line.startsWith("PROC\t")) {
      const [, pid, name] = line.split("\t");
      if (pid !== undefined && name !== undefined) {
        processes.push({ pid, name });
      }
    } else if (line.startsWith("LINK\t")) {
      const [, parent, child] = line.split("\t");
      if (parent !== undefined && child !== undefined) {
        links.push({ parent, child });
      }
    }
  }

  return { ok: true, tree: { rootPid, processes, links } };
}

/** I/O: spawns a disposable hidden node to fetch a real supervision tree, via {@link buildApplicationTreeScript}. */
export async function fetchApplicationTree(
  erlPath: string,
  nodeName: string,
  cookie: string,
  appName: string,
  logger: LoggerLike,
): Promise<ApplicationTreeResult> {
  if (looksLikeLongname(nodeName)) {
    return { ok: false, reason: "longname_unsupported" };
  }
  try {
    const result = await runProcess(
      erlPath,
      [
        "-noshell",
        "-hidden",
        "-sname",
        randomHelperNodeName(),
        "-setcookie",
        cookie,
        "-eval",
        buildApplicationTreeScript(nodeName, cookie, appName),
      ],
      { timeoutMs: 15_000, logger },
    );
    return parseApplicationTreeOutput(result.stdout);
  } catch (error) {
    logger.warn(`Failed to fetch application tree: ${String(error)}`);
    return { ok: false, reason: "spawn_failed" };
  }
}

function randomHelperNodeName(): string {
  return `erlang_dev_kit_observer_${Math.random().toString(36).slice(2, 10)}`;
}

/** I/O: spawns a disposable hidden node to gather the snapshot, via {@link buildObserverScript}. */
export async function fetchObserverSnapshot(
  erlPath: string,
  nodeName: string,
  cookie: string,
  logger: LoggerLike,
): Promise<ObserverSnapshot> {
  if (looksLikeLongname(nodeName)) {
    return { ok: false, reason: "longname_unsupported" };
  }
  try {
    const result = await runProcess(
      erlPath,
      [
        "-noshell",
        "-hidden",
        "-sname",
        randomHelperNodeName(),
        "-setcookie",
        cookie,
        "-eval",
        buildObserverScript(nodeName, cookie),
      ],
      { timeoutMs: 15_000, logger },
    );
    return parseObserverSnapshot(result.stdout);
  } catch (error) {
    logger.warn(`Failed to fetch Observer snapshot: ${String(error)}`);
    return { ok: false, reason: "spawn_failed" };
  }
}
