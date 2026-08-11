import assert from "node:assert/strict";
import test from "node:test";
import { getProductDataSource, resetEnvCache } from "./env";

function read(source: Record<string, string>): ReturnType<typeof getProductDataSource> {
  resetEnvCache();
  return getProductDataSource(source as NodeJS.ProcessEnv);
}

test("product data defaults to the API client", () => {
  assert.equal(read({}), "api");
});

test("mock product data is allowed outside production", () => {
  assert.equal(read({ NODE_ENV: "development", PRODUCT_DATA_SOURCE: "mock" }), "mock");
});

test("mock product data fails closed in production", () => {
  assert.throws(
    () => read({ NODE_ENV: "production", PRODUCT_DATA_SOURCE: "mock" }),
    /forbidden in production/,
  );
});

test("unknown product data sources are rejected", () => {
  assert.throws(
    () => read({ PRODUCT_DATA_SOURCE: "fixture" }),
    /Invalid environment/,
  );
});
