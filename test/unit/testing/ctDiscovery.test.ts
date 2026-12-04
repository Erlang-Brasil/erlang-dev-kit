import { describe, expect, it } from "vitest";
import { isCtSuiteFile, parseAllCasesOutput } from "../../../src/testing/ctDiscovery.js";

describe("isCtSuiteFile", () => {
  it("matches CT's own *_SUITE.erl convention", () => {
    expect(isCtSuiteFile("hello_app_SUITE.erl")).toBe(true);
  });

  it("rejects EUnit test modules", () => {
    expect(isCtSuiteFile("hello_app_tests.erl")).toBe(false);
  });
});

describe("parseAllCasesOutput", () => {
  it("parses a real all/0 result", () => {
    // Captured from a real `hello_app_SUITE:all()` call.
    expect(parseAllCasesOutput("[passing_case,failing_case,skipped_case]")).toEqual([
      "passing_case",
      "failing_case",
      "skipped_case",
    ]);
  });

  it("skips group tuples, keeping only plain case names", () => {
    expect(parseAllCasesOutput("[{group,g1},passing_case]")).toEqual(["passing_case"]);
  });

  it("returns an empty list for unparsable output", () => {
    expect(parseAllCasesOutput("")).toEqual([]);
  });
});
