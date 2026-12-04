import { describe, expect, it } from "vitest";
import {
  filterEunitTestExports,
  findFunctionLine,
  isEunitTestExport,
  parseExportsOutput,
} from "../../../src/testing/eunitDiscovery.js";

describe("isEunitTestExport", () => {
  it("accepts arity-0 names ending in _test", () => {
    expect(isEunitTestExport("passing_test", 0)).toBe(true);
  });

  it("accepts arity-0 names ending in _test_ (generators)", () => {
    expect(isEunitTestExport("generator_test_", 0)).toBe(true);
  });

  it("rejects non-zero arity", () => {
    expect(isEunitTestExport("passing_test", 1)).toBe(false);
  });

  it("rejects names that don't end in _test or _test_", () => {
    expect(isEunitTestExport("helper", 0)).toBe(false);
    expect(isEunitTestExport("module_info", 0)).toBe(false);
  });
});

describe("filterEunitTestExports", () => {
  it("keeps only test exports, in order", () => {
    // Captured from a real `hello_app_tests:module_info(exports)` call.
    const exports: Array<[string, number]> = [
      ["passing_test", 0],
      ["failing_test", 0],
      ["test", 0],
      ["module_info", 0],
      ["module_info", 1],
    ];
    expect(filterEunitTestExports(exports)).toEqual(["passing_test", "failing_test"]);
  });
});

describe("parseExportsOutput", () => {
  it("parses a real ~p-formatted exports list", () => {
    const stdout = "[{passing_test,0},{failing_test,0},{test,0},{module_info,0},{module_info,1}]";
    expect(parseExportsOutput(stdout)).toEqual([
      ["passing_test", 0],
      ["failing_test", 0],
      ["test", 0],
      ["module_info", 0],
      ["module_info", 1],
    ]);
  });

  it("returns an empty list for unparsable output", () => {
    expect(parseExportsOutput("")).toEqual([]);
  });
});

describe("findFunctionLine", () => {
  it("finds the 0-based line a function is defined on", () => {
    const source = "-module(m).\n\npassing_test() ->\n    ok.\n";
    expect(findFunctionLine(source, "passing_test")).toBe(2);
  });

  it("returns undefined when the function isn't found", () => {
    expect(findFunctionLine("-module(m).\n", "missing_test")).toBeUndefined();
  });
});
