import * as assert from "node:assert";
import { type ChildProcess, spawn } from "node:child_process";
import * as os from "node:os";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import {
  fetchApplicationTree,
  fetchObserverSnapshot,
  fetchTrace,
} from "../../../src/observer/observerBackend.js";

const run = promisify(execFile);

const logger = { debug() {}, info() {}, warn() {}, error() {} };

suite("observer", () => {
  let node: ChildProcess;
  const nodeName = `observer_test_target_${Date.now()}`;
  const cookie = "observer-test-cookie";

  suiteSetup(async () => {
    node = spawn(
      "erl",
      ["-noshell", "-sname", nodeName, "-setcookie", cookie, "-eval", "timer:sleep(infinity)."],
      { stdio: "ignore" },
    );
    // Give the node a moment to register with epmd and come up.
    await new Promise((resolve) => setTimeout(resolve, 1500));
  });

  suiteTeardown(() => {
    node.kill();
  });

  test("fetches a real sys_info + process table from a running node", async () => {
    const hostname = os.hostname().split(".")[0];
    const snapshot = await fetchObserverSnapshot("erl", `${nodeName}@${hostname}`, cookie, logger);

    assert.strictEqual(
      snapshot.ok,
      true,
      `expected a successful snapshot: ${JSON.stringify(snapshot)}`,
    );
    if (!snapshot.ok) {
      return;
    }
    assert.ok(snapshot.sysInfo.processCount > 0);
    assert.ok(snapshot.sysInfo.otpRelease.length > 0);
    assert.ok(snapshot.processes.length > 0);
    assert.ok(snapshot.processes.some((proc) => proc.registeredName === "init"));
    assert.ok(snapshot.ports.length > 0, "a fresh node should have at least a few real ports");
    assert.ok(
      snapshot.etsTables.some((table) => table.name === "ac_tab"),
      "a fresh node should have the real ac_tab ETS table from kernel",
    );
  });

  test("reports a clean error for a node that isn't running", async () => {
    const snapshot = await fetchObserverSnapshot(
      "erl",
      "nonexistent_node_xyz@localhost",
      cookie,
      logger,
    );
    assert.strictEqual(snapshot.ok, false);
  });

  test("traces real calls to lists:seq/2 on a running node via dbg", async () => {
    const hostname = os.hostname().split(".")[0];
    const targetNode = `${nodeName}@${hostname}`;

    const tracePromise = fetchTrace(
      "erl",
      targetNode,
      cookie,
      { module: "lists", func: "seq", durationMs: 3000, maxEvents: 10 },
      logger,
    );

    // Give the trace a moment to attach before triggering the calls it should observe.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await run("erl", [
      "-noshell",
      "-sname",
      `observer_test_caller_${Date.now()}`,
      "-setcookie",
      cookie,
      "-eval",
      `net_kernel:connect_node(list_to_atom("${targetNode}")), rpc:call(list_to_atom("${targetNode}"), erlang, apply, [fun() -> lists:seq(1,3), timer:sleep(100), lists:seq(4,9) end, []]), halt().`,
    ]);

    const result = await tracePromise;
    assert.strictEqual(result.ok, true, `expected a successful trace: ${JSON.stringify(result)}`);
    if (!result.ok) {
      return;
    }
    assert.ok(result.events.some((event) => event.mfa === "lists:seq/2" && event.args === "[1,3]"));
    assert.ok(result.events.some((event) => event.mfa === "lists:seq/2" && event.args === "[4,9]"));
  });

  test("fetches a real kernel_sup -> code_server supervision edge", async () => {
    const hostname = os.hostname().split(".")[0];
    const result = await fetchApplicationTree(
      "erl",
      `${nodeName}@${hostname}`,
      cookie,
      "kernel",
      logger,
    );

    assert.strictEqual(result.ok, true, `expected a successful tree: ${JSON.stringify(result)}`);
    if (!result.ok) {
      return;
    }
    assert.ok(result.tree.rootPid.length > 0);
    assert.ok(
      result.tree.links.some(
        (link) => link.parent === "kernel_sup" && link.child === "code_server",
      ),
    );
  });
});
