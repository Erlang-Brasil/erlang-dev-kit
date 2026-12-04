import { describe, expect, it } from "vitest";
import { parseDepsSpanOutput } from "../../../src/deps/rebarConfigSpan.js";

describe("parseDepsSpanOutput", () => {
  // Captured from real `erl -noshell -eval` runs of the span-finding script against real
  // rebar.config files (AGENTS.md §2): an empty `{deps, []}.`, a multi-line list with a dep that
  // has its own nested option list, a single git-tuple dep, and a file with no deps form at all.

  it("parses an empty deps list", () => {
    expect(parseDepsSpanOutput("{true,{2,9},{2,9},[]}")).toEqual({
      hasForm: true,
      openEnd: { line: 2, column: 9 },
      closeStart: { line: 2, column: 9 },
      elements: [],
    });
  });

  it("parses a multi-element list, unaffected by a nested option list inside one element", () => {
    const stdout = "{true,{2,9},{5,1},[{cowboy,{3,5},{3,23}},{jsx,{4,5},{4,34}}]}";
    expect(parseDepsSpanOutput(stdout)).toEqual({
      hasForm: true,
      openEnd: { line: 2, column: 9 },
      closeStart: { line: 5, column: 1 },
      elements: [
        { name: "cowboy", start: { line: 3, column: 5 }, end: { line: 3, column: 23 } },
        { name: "jsx", start: { line: 4, column: 5 }, end: { line: 4, column: 34 } },
      ],
    });
  });

  it("parses a single git-tuple dependency", () => {
    const stdout = "{true,{1,9},{3,1},[{my_lib,{2,5},{2,68}}]}";
    expect(parseDepsSpanOutput(stdout)).toEqual({
      hasForm: true,
      openEnd: { line: 1, column: 9 },
      closeStart: { line: 3, column: 1 },
      elements: [{ name: "my_lib", start: { line: 2, column: 5 }, end: { line: 2, column: 68 } }],
    });
  });

  it("reports no form when rebar.config has no deps tuple", () => {
    expect(parseDepsSpanOutput("{false,undefined,undefined,[]}")).toEqual({
      hasForm: false,
      elements: [],
    });
  });
});
