import { describe, expect, it } from "vitest";
import { isOtpCompatibleWithEdb } from "../../../src/debug/otpCompatibility.js";

describe("isOtpCompatibleWithEdb", () => {
  it("rejects OTP releases older than 28", () => {
    expect(isOtpCompatibleWithEdb("27")).toBe(false);
    expect(isOtpCompatibleWithEdb("26.2")).toBe(false);
  });

  it("accepts OTP 28 and newer", () => {
    expect(isOtpCompatibleWithEdb("28")).toBe(true);
    expect(isOtpCompatibleWithEdb("29.1")).toBe(true);
  });

  it("rejects when the version is unknown or unparsable", () => {
    expect(isOtpCompatibleWithEdb(undefined)).toBe(false);
    expect(isOtpCompatibleWithEdb("")).toBe(false);
    expect(isOtpCompatibleWithEdb("not-a-version")).toBe(false);
  });
});
