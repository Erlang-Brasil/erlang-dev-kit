import { runProcess } from "../core/process.js";
import type { LoggerLike } from "../core/logger.js";

export interface DepElementSpan {
  readonly name: string;
  readonly start: { readonly line: number; readonly column: number };
  readonly end: { readonly line: number; readonly column: number };
}

export interface DepsSpan {
  readonly hasForm: boolean;
  /** Position right after the list's `[`, before any existing element. */
  readonly openEnd?: { readonly line: number; readonly column: number };
  /** Position right before the list's `]`, after any existing element. */
  readonly closeStart?: { readonly line: number; readonly column: number };
  readonly elements: readonly DepElementSpan[];
}

function escapeErlangString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Locates the `{deps, [...]}` top-level form in a `rebar.config` using the real Erlang tokenizer
 * (`erl_scan`) and parser (`erl_parse`) — confirmed against real fixtures (plain deps, a dep with
 * nested option lists, a git-tuple dep, and a file with no `deps` form at all) that
 * `erl_scan:string(Text, {1,1}, [return_white_spaces, return_comments, text])` reconstructs the
 * source byte-for-byte via its tokens' `text` fields, and that splitting tokens on `dot` tokens
 * gives exactly the file's top-level forms. This is the "helper Erlang via erl -noshell -eval"
 * AGENTS.md §6 asks for instead of regex-editing rebar.config: Erlang does the real lexing, this
 * module only turns the result into `{Line, Column}` spans a `vscode.Range` can use directly.
 *
 * Written as one `-eval` expression (named recursive funs, no temp-compiled module) to match
 * every other toolchain helper in this codebase (see `toolchain/providers/erl.ts`).
 */
function buildSpanScript(rebarConfigPath: string): string {
  const path = escapeErlangString(rebarConfigPath);
  return `
    {ok, Bin} = file:read_file("${path}"),
    Text = unicode:characters_to_list(Bin),
    {ok, Tokens, _} = erl_scan:string(Text, {1, 1}, [return_white_spaces, return_comments, text]),
    IsSig = fun(Tok) -> case element(1, Tok) of white_space -> false; comment -> false; _ -> true end end,
    SplitForms = fun SplitForms(Toks, Cur, Acc) ->
      case Toks of
        [] -> case Cur of [] -> lists:reverse(Acc); _ -> lists:reverse([lists:reverse(Cur) | Acc]) end;
        [Tok | Rest] ->
          case element(1, Tok) of
            dot -> SplitForms(Rest, [], [lists:reverse([Tok | Cur]) | Acc]);
            _ -> SplitForms(Rest, [Tok | Cur], Acc)
          end
      end
    end,
    Forms = SplitForms(Tokens, [], []),
    FindDepsForm = fun FindDepsForm(Fs) ->
      case Fs of
        [] -> undefined;
        [FormTokens | Rest2] ->
          Sig = [T || T <- FormTokens, IsSig(T)],
          case erl_parse:parse_term(Sig) of
            {ok, {deps, _}} -> FormTokens;
            _ -> FindDepsForm(Rest2)
          end
      end
    end,
    StartPos = fun(Tok) -> erl_anno:location(element(2, Tok)) end,
    Advance = fun Advance(Line, Col, Chars) ->
      case Chars of
        [] -> {Line, Col};
        [$\\n | Rest3] -> Advance(Line + 1, 1, Rest3);
        [_ | Rest3] -> Advance(Line, Col + 1, Rest3)
      end
    end,
    EndPos = fun(Tok) ->
      {Line, Col} = erl_anno:location(element(2, Tok)),
      Advance(Line, Col, erl_scan:text(Tok))
    end,
    TakeUntilClose = fun TakeUntilClose(Toks2, Depth, Acc2) ->
      [Tok2 | Rest4] = Toks2,
      case element(1, Tok2) of
        T when T =:= '['; T =:= '{'; T =:= '(' -> TakeUntilClose(Rest4, Depth + 1, [Tok2 | Acc2]);
        ']' when Depth =:= 0 -> {lists:reverse(Acc2), Tok2, Rest4};
        T when T =:= ']'; T =:= '}'; T =:= ')' -> TakeUntilClose(Rest4, Depth - 1, [Tok2 | Acc2]);
        _ -> TakeUntilClose(Rest4, Depth, [Tok2 | Acc2])
      end
    end,
    MaybeAdd = fun(Elem, Acc3) -> case Elem of [] -> Acc3; _ -> [Elem | Acc3] end end,
    SplitElements = fun SplitElements(Toks3, Depth2, Cur2, Acc4) ->
      case Toks3 of
        [] -> lists:reverse(MaybeAdd(lists:reverse(Cur2), Acc4));
        [Tok3 | Rest5] ->
          case element(1, Tok3) of
            T2 when T2 =:= '['; T2 =:= '{'; T2 =:= '(' -> SplitElements(Rest5, Depth2 + 1, [Tok3 | Cur2], Acc4);
            T2 when T2 =:= ']'; T2 =:= '}'; T2 =:= ')' -> SplitElements(Rest5, Depth2 - 1, [Tok3 | Cur2], Acc4);
            ',' when Depth2 =:= 0 -> SplitElements(Rest5, Depth2, [], MaybeAdd(lists:reverse(Cur2), Acc4));
            _ -> SplitElements(Rest5, Depth2, [Tok3 | Cur2], Acc4)
          end
      end
    end,
    FindName = fun FindName(Toks4) ->
      case Toks4 of
        [] -> undefined;
        [Tok4 | Rest6] -> case element(1, Tok4) of atom -> element(3, Tok4); _ -> FindName(Rest6) end
      end
    end,
    ElementInfo = fun(ElemToks) ->
      [First | _] = ElemToks,
      Last = lists:last(ElemToks),
      {FindName(ElemToks), StartPos(First), EndPos(Last)}
    end,
    Result = case FindDepsForm(Forms) of
      undefined -> {false, undefined, undefined, []};
      FormTokens ->
        Sig2 = [T || T <- FormTokens, IsSig(T)],
        [_OpenBrace, _DepsAtom, _Comma, OpenBracket | AfterOpen] = Sig2,
        {Inner, CloseBracket, _AfterClose} = TakeUntilClose(AfterOpen, 0, []),
        Elements = SplitElements(Inner, 0, [], []),
        {true, EndPos(OpenBracket), StartPos(CloseBracket), [ElementInfo(E) || E <- Elements]}
    end,
    io:format("~w~n", [Result]),
    halt().
  `;
}

function parsePosition(text: string): { line: number; column: number } | undefined {
  const match = /\{(\d+),(\d+)\}/.exec(text);
  if (!match?.[1] || !match[2]) {
    return undefined;
  }
  return { line: Number(match[1]), column: Number(match[2]) };
}

/**
 * Pure parser for the `~w`-printed `{HasForm, OpenEnd, CloseStart, Elements}` tuple the script
 * above prints — kept separate from the `erl` I/O so it's testable against captured output.
 */
export function parseDepsSpanOutput(stdout: string): DepsSpan {
  const trimmed = stdout.trim();
  if (trimmed.startsWith("{false,")) {
    return { hasForm: false, elements: [] };
  }

  const positions = /^\{true,(\{\d+,\d+\}),(\{\d+,\d+\}),/.exec(trimmed);
  const openEnd = positions?.[1] ? parsePosition(positions[1]) : undefined;
  const closeStart = positions?.[2] ? parsePosition(positions[2]) : undefined;

  const elements: DepElementSpan[] = [];
  const elementPattern = /\{(\w+),\{(\d+),(\d+)\},\{(\d+),(\d+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = elementPattern.exec(trimmed)) !== null) {
    const [, name, sl, sc, el, ec] = match;
    if (name !== undefined && sl && sc && el && ec) {
      elements.push({
        name,
        start: { line: Number(sl), column: Number(sc) },
        end: { line: Number(el), column: Number(ec) },
      });
    }
  }

  return { hasForm: true, openEnd, closeStart, elements };
}

export async function findDepsSpan(
  erlPath: string,
  rebarConfigPath: string,
  logger: LoggerLike,
): Promise<DepsSpan> {
  const result = await runProcess(
    erlPath,
    ["-noshell", "-eval", buildSpanScript(rebarConfigPath)],
    {
      logger,
      timeoutMs: 15_000,
    },
  ).catch(() => undefined);
  if (!result || result.exitCode !== 0) {
    return { hasForm: false, elements: [] };
  }
  return parseDepsSpanOutput(result.stdout);
}
