import assert from "node:assert/strict";
import test from "node:test";
import { getMockAdminView } from "./product-data/mock-client.server";
import { parseTemplateDocument } from "./template-document";
import { getWorkflowConflict } from "./workflow-validation";

const validTemplate = {
  id: "template_test",
  name: "Test portrait",
  aspectRatio: "9:16",
  updatedAt: "2026-08-11T00:00:00.000Z",
  usage: "workflow",
  layers: [
    { id: "source", type: "source_frame", label: "Source", zIndex: 0 },
    { id: "headline", type: "headline", label: "Headline", binding: "title", zIndex: 1 },
  ],
};

test("parses a discriminated template document", () => {
  assert.deepEqual(parseTemplateDocument(validTemplate), validTemplate);
});

test("rejects executable or unknown template layer types", () => {
  assert.throws(
    () => parseTemplateDocument({ ...validTemplate, layers: [{ id: "script", type: "javascript", label: "Script", zIndex: 0, code: "alert(1)" }] }),
    /Unsupported template layer type/,
  );
});

test("rejects duplicate template layer IDs", () => {
  assert.throws(
    () => parseTemplateDocument({ ...validTemplate, layers: [validTemplate.layers[0], validTemplate.layers[0]] }),
    /must be unique/,
  );
});

test("blocks an unsupported TikTok image-template route", () => {
  assert.match(getWorkflowConflict("tiktok", "template") ?? "", /validated 9:16 video template/);
  assert.equal(getWorkflowConflict("tiktok", "clips"), null);
  assert.equal(getWorkflowConflict("facebook", "template"), null);
});

test("does not include operations data in an unauthorized admin response", () => {
  assert.deepEqual(getMockAdminView(false), { authorized: false });
  assert.equal(getMockAdminView(true).queueDepth, 12);
});
