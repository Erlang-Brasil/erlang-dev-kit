import { describe, expect, it } from "vitest";
import { findOnPath, guessSource } from "../../../src/toolchain/pathLookup.js";

describe("findOnPath", () => {
  it("finds a binary known to be on PATH", async () => {
    const binaryName = process.platform === "win32" ? "node.exe" : "node";
    const result = await findOnPath(binaryName);
    expect(result).toBeTruthy();
  });

  it("returns undefined for a binary that does not exist", async () => {
    const result = await findOnPath("definitely-not-a-real-binary-xyz");
    expect(result).toBeUndefined();
  });
});

describe("guessSource", () => {
  it("recognizes asdf shim paths", () => {
    const path =
      process.platform === "win32"
        ? "C:\\Users\\dev\\.asdf\\shims\\erl"
        : "/home/dev/.asdf/shims/erl";
    expect(guessSource(path)).toBe("asdf");
  });

  it("recognizes mise shim paths", () => {
    const path =
      process.platform === "win32"
        ? "C:\\Users\\dev\\mise\\shims\\erl"
        : "/home/dev/mise/shims/erl";
    expect(guessSource(path)).toBe("mise");
  });

  it("falls back to plain path for anything else", () => {
    const path =
      process.platform === "win32" ? "C:\\Program Files\\erl\\bin\\erl.exe" : "/usr/local/bin/erl";
    expect(guessSource(path)).toBe("path");
  });
});
