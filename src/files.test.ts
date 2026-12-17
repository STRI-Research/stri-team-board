import { test } from "node:test";
import assert from "node:assert/strict";
import { administration, storedFilePath } from "./server/administration";

test("stored file paths: only Administration's own shape passes", () => {
  assert.equal(storedFilePath("attachments/3f2a-report.pdf"), "attachments/3f2a-report.pdf");
  assert.equal(storedFilePath("training/a_b/c.d-e.png"), "training/a_b/c.d-e.png");
  for (const bad of ["", "..", ".", "a/../staff", "../staff", "a/./b", "a//b", "/a", "a/", "a/%2e%2e/b", "a\\..\\b", "a:b", "a b", "a?b", "a#b", "..%2Fstaff"]) {
    assert.equal(storedFilePath(bad), null, bad);
  }
});

test("file reads never leave the file routes, and dot segments are refused everywhere", async () => {
  const seen: string[] = [];
  const fake: typeof fetch = async (input) => {
    seen.push(String(input));
    return new Response("bytes", { headers: { "content-type": "application/pdf" } });
  };
  const admin = administration({ baseUrl: "https://admin.example", apiKey: "k", fetch: fake });
  assert.equal(await admin.jobFile("../staff"), null);
  assert.equal(await admin.jobFile("../../api/v1/staff"), null);
  assert.equal(await admin.trainingFile(".."), null);
  assert.equal(await admin.newsFile("x/../../absences"), null);
  assert.deepEqual(seen, []);

  const ok = await admin.jobFile("attachments/3f2a-report.pdf");
  assert.ok(ok);
  assert.deepEqual(seen, ["https://admin.example/api/v1/job-files/attachments/3f2a-report.pdf"]);

  await assert.rejects(() => admin.person(".."), /dot segment/);
});
