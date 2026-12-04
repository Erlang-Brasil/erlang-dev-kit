import { describe, expect, it } from "vitest";
import {
  ProcessCancelledError,
  ProcessTimeoutError,
  runProcess,
} from "../../../src/core/process.js";

describe("runProcess", () => {
  it("captures stdout and a zero exit code on success", async () => {
    const result = await runProcess(process.execPath, ["-e", "process.stdout.write('hi')"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("hi");
  });

  it("captures a non-zero exit code without throwing", async () => {
    const result = await runProcess(process.execPath, ["-e", "process.exit(3)"]);
    expect(result.exitCode).toBe(3);
  });

  it("pipes `input` to the process's stdin", async () => {
    const result = await runProcess(
      process.execPath,
      ["-e", "process.stdin.pipe(process.stdout)"],
      { input: "hello from stdin" },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("hello from stdin");
  });

  it("closes stdin immediately when no `input` is given", async () => {
    const result = await runProcess(process.execPath, [
      "-e",
      "process.stdin.resume().on('end', () => process.stdout.write('closed'))",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("closed");
  });

  it("rejects with ProcessTimeoutError when the command runs too long", async () => {
    await expect(
      runProcess(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(ProcessTimeoutError);
  });

  it("rejects with ProcessCancelledError when the token is cancelled", async () => {
    let onCancellationRequested: (() => void) | undefined;
    const cancellationToken = {
      isCancellationRequested: false,
      onCancellationRequested: (listener: () => void) => {
        onCancellationRequested = listener;
        return { dispose: () => {} };
      },
    };

    const promise = runProcess(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], {
      cancellationToken: cancellationToken as never,
    });
    onCancellationRequested?.();

    await expect(promise).rejects.toBeInstanceOf(ProcessCancelledError);
  });
});
