import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../src/toolchain/pathLookup.js", () => ({
  findOnPath: vi.fn(),
  guessSource: vi.fn(() => "path"),
}));
vi.mock("../../../../src/core/process.js", () => ({
  runProcess: vi.fn(),
}));
vi.mock("node:fs", () => ({
  promises: {
    access: vi.fn(),
  },
  constants: { X_OK: 1 },
}));

const { findOnPath } = await import("../../../../src/toolchain/pathLookup.js");
const { runProcess } = await import("../../../../src/core/process.js");
const fs = await import("node:fs");
const { createEdbProvider } = await import("../../../../src/toolchain/providers/edb.js");

const noopLogger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const config = (edbPath = "") => ({
  erlPath: "",
  rebar3Path: "",
  elpPath: "",
  erlfmtPath: "",
  edbPath,
});

beforeEach(() => {
  vi.mocked(findOnPath).mockReset();
  vi.mocked(runProcess).mockReset();
  vi.mocked(fs.promises.access).mockReset().mockRejectedValue(new Error("not found"));
});

describe("createEdbProvider", () => {
  it("reports not found when edb is neither configured, managed nor on PATH", async () => {
    vi.mocked(findOnPath).mockResolvedValue(undefined);
    const provider = createEdbProvider({
      getConfig: () => config(),
      logger: noopLogger,
      storageDir: "/storage",
    });

    expect(await provider.resolve()).toEqual({ found: false });
  });

  it("prefers the configured path", async () => {
    vi.mocked(runProcess).mockResolvedValue({ stdout: "1.0.0", stderr: "", exitCode: 0 });
    const provider = createEdbProvider({
      getConfig: () => config("/opt/edb/edb"),
      logger: noopLogger,
      storageDir: "/storage",
    });

    const resolution = await provider.resolve();
    expect(resolution).toEqual({
      found: true,
      path: "/opt/edb/edb",
      version: "1.0.0",
      source: "config",
    });
    expect(findOnPath).not.toHaveBeenCalled();
  });

  it("falls back to PATH when nothing is configured or managed", async () => {
    vi.mocked(findOnPath).mockResolvedValue("/usr/local/bin/edb");
    vi.mocked(runProcess).mockRejectedValue(new Error("no --version flag"));
    const provider = createEdbProvider({
      getConfig: () => config(),
      logger: noopLogger,
      storageDir: "/storage",
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({
      found: true,
      path: "/usr/local/bin/edb",
      version: undefined,
    });
  });

  it("uses the managed install when its binary is executable", async () => {
    vi.mocked(fs.promises.access).mockResolvedValue(undefined);
    vi.mocked(runProcess).mockResolvedValue({ stdout: "", stderr: "", exitCode: 1 });
    const provider = createEdbProvider({
      getConfig: () => config(),
      logger: noopLogger,
      storageDir: "/storage",
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({ found: true, source: "managed" });
    expect(findOnPath).not.toHaveBeenCalled();
  });
});
