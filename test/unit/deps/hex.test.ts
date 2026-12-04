import { describe, expect, it, vi, afterEach } from "vitest";
import { searchPackages } from "../../../src/deps/hex.js";

const logger = { debug() {}, info() {}, warn() {}, error() {} };

// Captured from a real `curl -s "https://hex.pm/api/packages?search=cowboy&sort=downloads"`
// (AGENTS.md §2) — trimmed to the fields this module actually reads.
const REAL_COWBOY_PACKAGE = {
  name: "cowboy",
  meta: {
    description: "Small, fast, modern HTTP server.",
    licenses: ["ISC"],
  },
  latest_stable_version: "2.21.0",
  latest_version: "2.21.0",
  downloads: { all: 153327359, day: 74548, recent: 5182541, week: 391907 },
  html_url: "https://hex.pm/packages/cowboy",
  configs: {
    "erlang.mk": "dep_cowboy = hex 2.21.0",
    "mix.exs": '{:cowboy, "~> 2.21"}',
    "rebar.config": '{cowboy, "2.21.0"}',
  },
};

describe("searchPackages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps a real Hex package response to the fields this extension uses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => [REAL_COWBOY_PACKAGE],
      })),
    );

    const results = await searchPackages("cowboy", logger);
    expect(results).toEqual([
      {
        name: "cowboy",
        description: "Small, fast, modern HTTP server.",
        licenses: ["ISC"],
        latestVersion: "2.21.0",
        downloads: 153327359,
        htmlUrl: "https://hex.pm/packages/cowboy",
        rebarConfigText: '{cowboy, "2.21.0"}',
      },
    ]);
  });

  it("returns an empty list when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, statusText: "Internal Server Error" })),
    );
    expect(await searchPackages("cowboy", logger)).toEqual([]);
  });

  it("drops a package missing a rebar.config config snippet", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => [{ ...REAL_COWBOY_PACKAGE, configs: {} }],
      })),
    );
    expect(await searchPackages("cowboy", logger)).toEqual([]);
  });
});
