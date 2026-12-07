import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownBlocks, trainingLength } from "./training";

test("a training record's markdown reads as headings, lists and paragraphs", () => {
  const b = markdownBlocks("**Objectives**\n- Learn **safe** starts\n- Stop\n\n1. One\nPlain\ntext");
  assert.deepEqual(b.map((x) => x.kind), ["h", "ul", "ol", "p"]);
  assert.deepEqual(b[1].kind === "ul" && b[1].items[0][1], { bold: true, text: "safe" });
  assert.deepEqual(b[3].kind === "p" && b[3].text, [{ bold: false, text: "Plain text" }]);
});

test("lengths read as hours and minutes", () => {
  assert.equal(trainingLength(75), "1 h 15 min");
  assert.equal(trainingLength(0), "");
});
