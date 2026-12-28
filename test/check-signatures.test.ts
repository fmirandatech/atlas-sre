import { test } from "node:test";
import assert from "node:assert/strict";
import { issueBody, unsignedVersions } from "../.github/scripts/check-signatures.ts";
import type { Release } from "../src/entrada/versoes.ts";

const NOW = Date.parse("2027-01-10T12:00:00Z");
const release = (versao: string, assinada = false, publicada_em = "2027-01-09T12:00:00Z"): Release =>
  ({ versao, publicada_em, texto: "", ...(assinada ? { assinada: true as const } : {}) });

test("the newest release without a signature is reported, and older ones are not", () => {
  assert.deepEqual(unsignedVersions([release("0.1.0-beta.3"), release("0.1.0-beta.5"), release("0.1.0-beta.4", true)], NOW), ["0.1.0-beta.5"]);
  assert.deepEqual(unsignedVersions([release("0.1.0-beta.3"), release("0.1.0-beta.5", true)], NOW), []);
  assert.deepEqual(unsignedVersions([], NOW), []);
});

test("the maintainer has two hours to sign before anything is reported", () => {
  assert.deepEqual(unsignedVersions([release("0.2.0", false, "2027-01-10T10:01:00Z")], NOW), []);
  assert.deepEqual(unsignedVersions([release("0.2.0", false, "2027-01-10T10:00:00Z")], NOW), ["0.2.0"]);
});

test("each channel is checked, and a version offered in both is reported once", () => {
  assert.deepEqual(unsignedVersions([release("0.2.0"), release("0.3.0-beta.1", true)], NOW), ["0.2.0"]);
  assert.deepEqual(unsignedVersions([release("0.2.0"), release("0.1.0", true)], NOW), ["0.2.0"]);
});

test("the issue gives the exact command", () => {
  assert.match(issueBody("0.2.0"), /sign-release\.sh v0\.2\.0 /);
});
