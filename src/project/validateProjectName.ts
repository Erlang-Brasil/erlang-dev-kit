export type NameValidationError = "empty" | "invalid";

const NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

/**
 * Matches what rebar3 templates expect for `name=`: it becomes an Erlang atom
 * (the app name, module names), so it must be a valid unquoted atom.
 */
export function validateProjectName(name: string): NameValidationError | undefined {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "empty";
  }
  if (!NAME_PATTERN.test(trimmed)) {
    return "invalid";
  }
  return undefined;
}
