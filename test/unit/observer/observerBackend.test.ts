import { describe, expect, it } from "vitest";
import {
  fetchTrace,
  looksLikeLongname,
  parseApplicationTreeOutput,
  parseObserverSnapshot,
  parseTraceOutput,
} from "../../../src/observer/observerBackend.js";

// Captured by running the real buildObserverScript output against a real `erl -sname devel
// -setcookie my-cookie` node (see src/observer/observerBackend.ts for how it's produced).
const REAL_OUTPUT = `ok
SYSINFO\tprocess_count\t51\tport_count\t4\tmemory_total\t52719984\tmemory_processes\t13769112\tmemory_ets\t497984\tmemory_atom\t316153\tmemory_binary\t73576\tmemory_code\t6843647\tuptime\t1711\tschedulers\t16\totp_release\t29
APPLIST\tstdlib,kernel
PROC\t<0.0.0>\tinit\t21640\t0\t6422\tinit:boot_loop/2\twaiting
PROC\t<0.2.0>\t-\t2632\t0\t7\terts_literal_area_collector:msg_loop/4\twaiting
PROC\t<0.50.0>\tcode_server\t196952\t0\t111816\tcode_server:loop/1\twaiting
PORT\t#Port<0.0>\tforker\t<0.0.0>\t0\t0\t-
PORT\t#Port<0.4>\ttcp_inet\t<0.64.0>\t0\t53\t-
ETS\tac_tab\tac_tab\tset\tpublic\t12\t1210\t<0.45.0>
ETS\t#Ref<0.1182214364.3993108485.213253>\tcode_names\tset\tprotected\t37\t4313\t<0.50.0>
`;

const REAL_CONNECT_FAILED_OUTPUT = "error\tconnect_failed\n";

describe("parseObserverSnapshot", () => {
  it("parses a real sys_info + process table", () => {
    const snapshot = parseObserverSnapshot(REAL_OUTPUT);
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok) {
      throw new Error("expected ok snapshot");
    }
    expect(snapshot.sysInfo).toEqual({
      processCount: 51,
      portCount: 4,
      memoryTotal: 52719984,
      memoryProcesses: 13769112,
      memoryEts: 497984,
      memoryAtom: 316153,
      memoryBinary: 73576,
      memoryCode: 6843647,
      uptimeSeconds: 1711,
      schedulers: 16,
      otpRelease: "29",
    });
    expect(snapshot.processes).toEqual([
      {
        pid: "<0.0.0>",
        registeredName: "init",
        memory: 21640,
        messageQueueLen: 0,
        reductions: 6422,
        currentFunction: "init:boot_loop/2",
        status: "waiting",
      },
      {
        pid: "<0.2.0>",
        registeredName: "-",
        memory: 2632,
        messageQueueLen: 0,
        reductions: 7,
        currentFunction: "erts_literal_area_collector:msg_loop/4",
        status: "waiting",
      },
      {
        pid: "<0.50.0>",
        registeredName: "code_server",
        memory: 196952,
        messageQueueLen: 0,
        reductions: 111816,
        currentFunction: "code_server:loop/1",
        status: "waiting",
      },
    ]);
    expect(snapshot.applications).toEqual(["stdlib", "kernel"]);
    expect(snapshot.ports).toEqual([
      { id: "#Port<0.0>", name: "forker", connected: "<0.0.0>", input: 0, output: 0, osPid: "-" },
      {
        id: "#Port<0.4>",
        name: "tcp_inet",
        connected: "<0.64.0>",
        input: 0,
        output: 53,
        osPid: "-",
      },
    ]);
    expect(snapshot.etsTables).toEqual([
      {
        id: "ac_tab",
        name: "ac_tab",
        type: "set",
        protection: "public",
        size: 12,
        memoryWords: 1210,
        owner: "<0.45.0>",
      },
      {
        id: "#Ref<0.1182214364.3993108485.213253>",
        name: "code_names",
        type: "set",
        protection: "protected",
        size: 37,
        memoryWords: 4313,
        owner: "<0.50.0>",
      },
    ]);
  });

  it("defaults applications, ports and etsTables to empty lists when the lines are missing", () => {
    const snapshot = parseObserverSnapshot(
      "ok\nSYSINFO\tprocess_count\t1\tport_count\t0\tmemory_total\t0\tmemory_processes\t0\tmemory_ets\t0\tmemory_atom\t0\tmemory_binary\t0\tmemory_code\t0\tuptime\t0\tschedulers\t1\totp_release\t29\n",
    );
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok) {
      throw new Error("expected ok snapshot");
    }
    expect(snapshot.applications).toEqual([]);
    expect(snapshot.ports).toEqual([]);
    expect(snapshot.etsTables).toEqual([]);
  });

  it("reports a clean error for a real connect_failed output", () => {
    expect(parseObserverSnapshot(REAL_CONNECT_FAILED_OUTPUT)).toEqual({
      ok: false,
      reason: "connect_failed",
    });
  });

  it("reports an error for empty/garbage output instead of throwing", () => {
    expect(parseObserverSnapshot("")).toEqual({ ok: false, reason: "unparseable_output" });
    expect(parseObserverSnapshot("garbage\n")).toEqual({
      ok: false,
      reason: "unparseable_output",
    });
  });
});

describe("looksLikeLongname", () => {
  it("treats a dotted host as a longname", () => {
    expect(looksLikeLongname("devel@my.host.example.com")).toBe(true);
  });

  it("treats a bare host as a shortname", () => {
    expect(looksLikeLongname("devel@localhost")).toBe(false);
    expect(looksLikeLongname("devel@areias-linux")).toBe(false);
  });
});

// Captured by running the real buildTraceScript output against a real node, tracing lists:seq/2
// while another node called it twice via rpc (see src/observer/observerBackend.ts).
const REAL_TRACE_OUTPUT = `ok
TRACE\t1796408089008\t<10788.98.0>\tlists:seq/2\t[1,3]
TRACE\t1796408089109\t<10788.98.0>\tlists:seq/2\t[4,9]
`;

describe("parseTraceOutput", () => {
  it("parses real trace events", () => {
    expect(parseTraceOutput(REAL_TRACE_OUTPUT)).toEqual({
      ok: true,
      events: [
        { timestampMs: 1796408089008, pid: "<10788.98.0>", mfa: "lists:seq/2", args: "[1,3]" },
        { timestampMs: 1796408089109, pid: "<10788.98.0>", mfa: "lists:seq/2", args: "[4,9]" },
      ],
    });
  });

  it("parses a real connect_failed output", () => {
    expect(parseTraceOutput("error\tconnect_failed\n")).toEqual({
      ok: false,
      reason: "connect_failed",
    });
  });

  it("reports no events as an empty ok result", () => {
    expect(parseTraceOutput("ok\n")).toEqual({ ok: true, events: [] });
  });
});

describe("fetchTrace limits", () => {
  const logger = { debug() {}, info() {}, warn() {}, error() {} };

  it("refuses a duration above the hard ceiling without spawning erl", async () => {
    const result = await fetchTrace(
      "/nonexistent/erl/path/that/would/fail/if/spawned",
      "devel@localhost",
      "cookie",
      { module: "lists", func: "seq", durationMs: 999_999, maxEvents: 10 },
      logger,
    );
    expect(result).toEqual({ ok: false, reason: "limit_exceeded" });
  });

  it("refuses a maxEvents above the hard ceiling without spawning erl", async () => {
    const result = await fetchTrace(
      "/nonexistent/erl/path/that/would/fail/if/spawned",
      "devel@localhost",
      "cookie",
      { module: "lists", func: "seq", durationMs: 1000, maxEvents: 999_999 },
      logger,
    );
    expect(result).toEqual({ ok: false, reason: "limit_exceeded" });
  });
});

// Captured by running the real buildApplicationTreeScript output against a real node's `kernel`
// application (see src/observer/observerBackend.ts for how/why).
const REAL_KERNEL_TREE_OUTPUT = `ok
ROOT\t<0.46.0>
PROC\t<0.53.0>\tfile_server_2
PROC\t<0.49.0>\tkernel_sup
PROC\t<0.46.0>\t<0.46.0>
LINK\t<0.46.0>\tkernel_sup
LINK\tkernel_sup\tfile_server_2
`;

// A library-only application (no supervisor) reports an empty tree, not an error.
const REAL_NO_SUPERVISOR_TREE_OUTPUT = "ok\nROOT\t\n";

describe("parseApplicationTreeOutput", () => {
  it("parses a real supervision tree", () => {
    expect(parseApplicationTreeOutput(REAL_KERNEL_TREE_OUTPUT)).toEqual({
      ok: true,
      tree: {
        rootPid: "<0.46.0>",
        processes: [
          { pid: "<0.53.0>", name: "file_server_2" },
          { pid: "<0.49.0>", name: "kernel_sup" },
          { pid: "<0.46.0>", name: "<0.46.0>" },
        ],
        links: [
          { parent: "<0.46.0>", child: "kernel_sup" },
          { parent: "kernel_sup", child: "file_server_2" },
        ],
      },
    });
  });

  it("parses a real empty tree for an app with no supervisor", () => {
    expect(parseApplicationTreeOutput(REAL_NO_SUPERVISOR_TREE_OUTPUT)).toEqual({
      ok: true,
      tree: { rootPid: "", processes: [], links: [] },
    });
  });

  it("parses a real connect_failed output", () => {
    expect(parseApplicationTreeOutput("error\tconnect_failed\n")).toEqual({
      ok: false,
      reason: "connect_failed",
    });
  });
});
