import { test } from "node:test";
import assert from "node:assert/strict";
import { rotaComBase, coreDe, baseDaMeta } from "../ui/src/base.ts";

test("rotaComBase: com e sem base", () => {
  assert.equal(rotaComBase("/a", "/api/x"), "/a/api/x");
  assert.equal(rotaComBase("", "/api/x"), "/api/x");
});

test("coreDe: pelo caminho com base; pela porta sem base", () => {
  assert.equal(coreDe("/a", { protocol: "https:", hostname: "atlas.exemplo" }, "8789"), "/a/core");
  assert.equal(coreDe("", { protocol: "http:", hostname: "127.0.0.1" }, "8799"), "http://127.0.0.1:8799");
});

test("baseDaMeta só aceita /<id>", () => {
  assert.equal(baseDaMeta("/a-b"), "/a-b");
  assert.equal(baseDaMeta(undefined), "");
  assert.equal(baseDaMeta("//mal.exemplo"), "");
  assert.equal(baseDaMeta("javascript:x"), "");
});
