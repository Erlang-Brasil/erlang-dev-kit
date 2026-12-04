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
const { createErlProvider } = await import("../../../../src/toolchain/providers/erl.js");

const noopLogger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

beforeEach(() => {
  vi.mocked(findOnPath).mockReset();
  vi.mocked(runProcess).mockReset();
});

describe("createErlProvider", () => {
  it("reports not found when erl is neither configured nor on PATH", async () => {
    vi.mocked(findOnPath).mockResolvedValue(undefined);
    const provider = createErlProvider({
      getConfig: () => ({ erlPath: "", rebar3Path: "", elpPath: "", erlfmtPath: "", edbPath: "" }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toEqual({ found: false });
  });

  it("prefers the configured path over PATH lookup and reads the OTP release", async () => {
    vi.mocked(runProcess).mockResolvedValue({ stdout: "27", stderr: "", exitCode: 0 });
    const provider = createErlProvider({
      getConfig: () => ({
        erlPath: "/opt/otp/bin/erl",
        rebar3Path: "",
        elpPath: "",
        erlfmtPath: "",
        edbPath: "",
      }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toEqual({
      found: true,
      path: "/opt/otp/bin/erl",
      version: "27",
      source: "config",
    });
    expect(findOnPath).not.toHaveBeenCalled();
  });

  it("falls back to PATH when nothing is configured", async () => {
    vi.mocked(findOnPath).mockResolvedValue("/usr/bin/erl");
    vi.mocked(runProcess).mockResolvedValue({ stdout: "26", stderr: "", exitCode: 0 });
    const provider = createErlProvider({
      getConfig: () => ({ erlPath: "", rebar3Path: "", elpPath: "", erlfmtPath: "", edbPath: "" }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({ found: true, path: "/usr/bin/erl", version: "26" });
  });

  it("still reports found when the version check fails, with an undefined version", async () => {
    vi.mocked(runProcess).mockResolvedValue({ stdout: "", stderr: "boom", exitCode: 1 });
    const provider = createErlProvider({
      getConfig: () => ({
        erlPath: "/opt/otp/bin/erl",
        rebar3Path: "",
        elpPath: "",
        erlfmtPath: "",
        edbPath: "",
      }),
      logger: noopLogger,
    });

    const resolution = await provider.resolve();
    expect(resolution).toMatchObject({ found: true, path: "/opt/otp/bin/erl", version: undefined });
  });
});
