import { describe, expect, it } from "vitest";
import { validateProjectName } from "../../../src/project/validateProjectName.js";

describe("validateProjectName", () => {
  it("accepts lowercase snake_case names", () => {
    expect(validateProjectName("my_app")).toBeUndefined();
    expect(validateProjectName("app2")).toBeUndefined();
    expect(validateProjectName("a")).toBeUndefined();
  });

  it("rejects an empty or whitespace-only name", () => {
    expect(validateProjectName("")).toBe("empty");
    expect(validateProjectName("   ")).toBe("empty");
  });

  it("rejects names starting with a digit or underscore", () => {
    expect(validateProjectName("1app")).toBe("invalid");
    expect(validateProjectName("_app")).toBe("invalid");
  });

  it("rejects uppercase letters, spaces and other punctuation", () => {
    expect(validateProjectName("MyApp")).toBe("invalid");
    expect(validateProjectName("my app")).toBe("invalid");
    expect(validateProjectName("my-app")).toBe("invalid");
    expect(validateProjectName("my.app")).toBe("invalid");
  });
});
