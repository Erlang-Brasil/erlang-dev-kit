-module(hello_app_tests).

-include_lib("eunit/include/eunit.hrl").

passing_test() ->
    ?assertEqual(2, 1 + 1).

failing_test() ->
    ?assertEqual(3, 1 + 1).
