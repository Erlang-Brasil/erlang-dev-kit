import { describe, expect, it } from "vitest";
import { computeInsertionEdit, computeRemovalRange } from "../../../src/deps/rebarConfigEdit.js";
import type { DepsSpan } from "../../../src/deps/rebarConfigSpan.js";

// Spans below match the real `erl` output captured in rebarConfigSpan.test.ts, for:
//   {deps, [
//       {cowboy, "2.10.0"},
//       {jsx, "3.1.0", [{env, prod}]}
//   ]}.
const TWO_ELEMENT_SPAN: DepsSpan = {
  hasForm: true,
  openEnd: { line: 2, column: 9 },
  closeStart: { line: 5, column: 1 },
  elements: [
    { name: "cowboy", start: { line: 3, column: 5 }, end: { line: 3, column: 23 } },
    { name: "jsx", start: { line: 4, column: 5 }, end: { line: 4, column: 34 } },
  ],
};

const EMPTY_SPAN: DepsSpan = {
  hasForm: true,
  openEnd: { line: 2, column: 9 },
  closeStart: { line: 2, column: 9 },
  elements: [],
};

const ONE_ELEMENT_SPAN: DepsSpan = {
  hasForm: true,
  openEnd: { line: 1, column: 9 },
  closeStart: { line: 3, column: 1 },
  elements: [{ name: "my_lib", start: { line: 2, column: 5 }, end: { line: 2, column: 68 } }],
};

describe("computeInsertionEdit", () => {
  it("inserts right into an empty list, with no comma", () => {
    const edit = computeInsertionEdit(EMPTY_SPAN, '{cowboy, "2.21.0"}', "    ");
    expect(edit).toEqual({
      position: { line: 2, column: 9 },
      text: '{cowboy, "2.21.0"}',
    });
  });

  it("inserts right after the last element, not at closeStart, to keep the closing ] on its own line", () => {
    const edit = computeInsertionEdit(TWO_ELEMENT_SPAN, '{sync, "0.4.0"}', "    ");
    expect(edit).toEqual({
      position: { line: 4, column: 34 },
      text: ',\n    {sync, "0.4.0"}',
    });
  });

  it("returns undefined when there's no deps form at all", () => {
    expect(computeInsertionEdit({ hasForm: false, elements: [] }, "x", "")).toBeUndefined();
  });
});

describe("computeRemovalRange", () => {
  it("removing a middle/first element deletes through the start of the next one", () => {
    const range = computeRemovalRange(TWO_ELEMENT_SPAN.elements, "cowboy", TWO_ELEMENT_SPAN);
    expect(range).toEqual({
      start: { line: 3, column: 5 },
      end: { line: 4, column: 5 },
    });
  });

  it("removing the last element deletes from the end of the previous one", () => {
    const range = computeRemovalRange(TWO_ELEMENT_SPAN.elements, "jsx", TWO_ELEMENT_SPAN);
    expect(range).toEqual({
      start: { line: 3, column: 23 },
      end: { line: 4, column: 34 },
    });
  });

  it("removing the only element empties the whole list", () => {
    const range = computeRemovalRange(ONE_ELEMENT_SPAN.elements, "my_lib", ONE_ELEMENT_SPAN);
    expect(range).toEqual({
      start: { line: 1, column: 9 },
      end: { line: 3, column: 1 },
    });
  });

  it("returns undefined for a name that isn't in the list", () => {
    expect(
      computeRemovalRange(TWO_ELEMENT_SPAN.elements, "nonexistent", TWO_ELEMENT_SPAN),
    ).toBeUndefined();
  });
});
