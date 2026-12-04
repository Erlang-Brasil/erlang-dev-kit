import * as assert from "node:assert";
import * as path from "node:path";
import { findReleaseName } from "../../../src/rebar/release.js";

const logger = { debug() {}, info() {}, warn() {}, error() {} };
const fixturesRoot = path.resolve(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "test",
  "fixtures",
  "hello_app",
);

suite("release", () => {
  test("reads the real release name from a rebar.config with a relx release form", async () => {
    const rebarConfigPath = path.join(fixturesRoot, "test_app", "rebar.config");
    const name = await findReleaseName("erl", rebarConfigPath, logger);
    assert.strictEqual(name, "test_app");
  });

  test("returns undefined for a rebar.config with no relx release form", async () => {
    const rebarConfigPath = path.join(fixturesRoot, "rebar.config");
    const name = await findReleaseName("erl", rebarConfigPath, logger);
    assert.strictEqual(name, undefined);
  });
});
