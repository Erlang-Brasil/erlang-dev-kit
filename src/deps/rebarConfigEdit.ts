import type { DepElementSpan, DepsSpan } from "./rebarConfigSpan.js";

/** 1-based `{line, column}`, matching `DepsSpan`'s positions — kept plain (no `vscode` import) so this stays unit-testable outside the extension host. */
export interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

export interface InsertionEdit {
  readonly position: SourcePosition;
  readonly text: string;
}

export interface SourceRange {
  readonly start: SourcePosition;
  readonly end: SourcePosition;
}

/**
 * Pure: decides where and what to insert for a new dependency, given the located `deps` list
 * span and the indentation of its first existing element (if any) — kept separate from the
 * `WorkspaceEdit` I/O in `rebarConfigDeps.ts` so it's testable without a real document.
 */
export function computeInsertionEdit(
  span: DepsSpan,
  depText: string,
  firstElementIndent: string,
): InsertionEdit | undefined {
  if (!span.hasForm || !span.openEnd || !span.closeStart) {
    return undefined;
  }
  if (span.elements.length === 0) {
    return { position: span.openEnd, text: depText };
  }
  // Insert right after the last element, not at closeStart: the newline/indentation already
  // sitting between the last element and the closing `]` is left untouched, so the new element
  // lands on its own line instead of leaving a comma dangling alone before `]`.
  const lastElement = span.elements[span.elements.length - 1];
  if (!lastElement) {
    return undefined;
  }
  return {
    position: lastElement.end,
    text: `,\n${firstElementIndent}${depText}`,
  };
}

/**
 * Pure: decides the exact range to delete for a named dependency, removing exactly one adjoining
 * separator (its own trailing comma, or the preceding comma if it's the last element) so the
 * list stays syntactically valid either way.
 */
export function computeRemovalRange(
  elements: readonly DepElementSpan[],
  name: string,
  span: DepsSpan,
): SourceRange | undefined {
  const index = elements.findIndex((element) => element.name === name);
  if (index === -1) {
    return undefined;
  }
  const target = elements[index];
  if (!target) {
    return undefined;
  }

  const next = elements[index + 1];
  if (next) {
    return { start: target.start, end: next.start };
  }
  const previous = elements[index - 1];
  if (previous) {
    return { start: previous.end, end: target.end };
  }
  if (!span.openEnd || !span.closeStart) {
    return undefined;
  }
  return { start: span.openEnd, end: span.closeStart };
}
