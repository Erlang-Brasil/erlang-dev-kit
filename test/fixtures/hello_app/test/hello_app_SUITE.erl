-module(hello_app_SUITE).

-include_lib("common_test/include/ct.hrl").

-export([all/0]).
-export([passing_case/1, failing_case/1, skipped_case/1]).

all() -> [passing_case, failing_case, skipped_case].

passing_case(_Config) ->
    2 = 1 + 1,
    ok.

failing_case(_Config) ->
    3 = 1 + 1,
    ok.

skipped_case(_Config) ->
    {skip, "not ready"}.
