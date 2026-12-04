import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/toolchain/pathLookup.js", () => ({
  findOnPath: vi.fn(),
  guessSource: vi.fn(() => "path"),
}));
vi.mock("../../../../src/core/process.js", () => ({
  runProcess: vi.fn(),
}));

const { findOnPath } = await import("../../../../src/toolchain/pathLookup.js");
const { runProcess } = await import("../../../../src/core/process.js");
const { createRebar3Provider } = await import("../../../../src/toolchain/providers/rebar3.js");

const noopLogger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

beforeEach(() => {
  vi.mocked(findOnPath).mockReset();
  vi.mocked(runProcess).mockReset();
});

describe("createRebar3Provider", () => {
  it("reports not found when rebar3 is neither configured nor on PATH", async () => {
    vi.mocked(findOnPath).mockResolvedValue(undefined);
    const provider = createRebar3Provider({
      getConfig: () => ({ erlPath: "", rebar3Path: "", elpPath: "", erlfmtPath: "", edbPath: "" }),
      logger: noopLogger,
    });

    expect(await provider.resolve()).toEqual({ found: false });
  });

  it("reads the version banner on success", async () => {
    vi.mocked(findOnPath).mockResolvedValue("/usr/bin/rebar3");
    vi.mocked(runProcess).mockResolvedValue({
      stdout: "rebar 3.24.0 on Erlang/28 erts-15.0",
      stderr: "",
      exitCode: 0,
    });
    const provider = createRebar3Provider({
      getConfig: () => ({ erlPath: "", rebar3Path: "", elpPath: "", erlfmtPath: "", edbPath: "" }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({
      found: true,
      path: "/usr/bin/rebar3",
      version: "rebar 3.24.0 on Erlang/28 erts-15.0",
    });
  });

  it("falls back to stderr output when a broken build exits non-zero", async () => {
    vi.mocked(findOnPath).mockResolvedValue("/usr/bin/rebar3");
    vi.mocked(runProcess).mockResolvedValue({
      stdout: "",
      stderr: "escript: exception error: undefined function rebar3:main/1",
      exitCode: 127,
    });
    const provider = createRebar3Provider({
      getConfig: () => ({ erlPath: "", rebar3Path: "", elpPath: "", erlfmtPath: "", edbPath: "" }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({
      found: true,
      path: "/usr/bin/rebar3",
      version: "escript: exception error: undefined function rebar3:main/1",
    });
  });
});
