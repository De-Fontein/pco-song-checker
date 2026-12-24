import { test } from "node:test";
import assert from "node:assert/strict";
import { songRules as checks } from "./song.ts";
import { withSeverities } from "./severity.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Finding, Song } from "./types.ts";

// With the default severities, as the checker shows them.
const songRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const status = (song: Partial<Song>, rule: string) =>
  songRules({ ...amazingGrace, ...song }).find((f: Finding) => f.rule === rule)
    ?.status;

test("CCLI number", () => {
  assert.equal(status({}, "ruleCcliNumber"), "pass");
  assert.equal(status({ ccliNumber: null }, "ruleCcliNumber"), "error");
});

test("songs in Eigen or Publiek domein need an author instead of a CCLI number", () => {
  assert.equal(
    status({ bundel: "Eigen", ccliNumber: null }, "ruleCcliNumber"),
    undefined,
  );
  assert.equal(
    status({ bundel: "Eigen", ccliNumber: null }, "ruleAuthorWithoutCcli"),
    "pass",
  );
  assert.equal(
    status(
      { bundel: "Publiek domein", ccliNumber: null, author: " " },
      "ruleAuthorWithoutCcli",
    ),
    "error",
  );
  assert.equal(
    status(
      { bundel: "Publiek Domein", ccliNumber: null },
      "ruleAuthorWithoutCcli",
    ),
    "pass",
    "the tag as it is spelled in PCS",
  );
});

test("copyright and author", () => {
  assert.equal(status({}, "ruleCopyrightAuthor"), "pass");
  assert.equal(status({ copyright: null }, "ruleCopyrightAuthor"), "error");
  assert.equal(status({ author: "" }, "ruleCopyrightAuthor"), "error");
});

test("noise in the copyright", () => {
  assert.equal(
    status({ copyright: "2005 Thankyou Music" }, "ruleCopyrightClean"),
    "pass",
  );
  for (const copyright of [
    " 2005 Thankyou Music",
    "2005 Thankyou Music ",
    "1990 © Make Way Music",
    "Copyright 2005 Thankyou Music",
    "Visser, Sergej and Resterende deel is niet aangesloten",
    "Brandon Lake Music and Remaining portion is unaffiliated",
  ]) {
    assert.equal(
      status({ copyright }, "ruleCopyrightClean"),
      "warning",
      copyright,
    );
  }
});

test("copyright split into Words and Music", () => {
  assert.equal(status({}, "ruleCopyrightSplit"), "warning");
  assert.equal(
    status({ copyright: "2005 Thankyou Music" }, "ruleCopyrightSplit"),
    "pass",
  );
  assert.equal(
    status({ copyright: "Music: 2005 Thankyou Music" }, "ruleCopyrightSplit"),
    "pass",
    "one of the two is no split",
  );
});

test("Opwekking reminder", () => {
  assert.equal(status({}, "ruleOpwekkingSource"), undefined);
  for (const bundel of ["Opwekking", "Opwekking Kids", "opwekking tieners"]) {
    assert.equal(status({ bundel }, "ruleOpwekkingSource"), "info");
  }
});

test("the Bundel name passes when any arrangement has it", () => {
  assert.equal(
    status(
      { bundel: "Opwekking", arrangementNames: ["Live", "Opwekking"] },
      "ruleArrangementBundelName",
    ),
    "pass",
  );
});

test("the Bundel name warns once when no arrangement has it", () => {
  const song = {
    ...amazingGrace,
    bundel: "Sela",
    arrangementNames: ["Live", "Piano"],
  };
  assert.deepEqual(
    songRules(song).filter((f) => f.rule === "ruleArrangementBundelName"),
    [{ rule: "ruleArrangementBundelName", status: "warning" }],
  );
});

test("the Bundel name isn't checked for other Bundels", () => {
  assert.equal(
    status({ bundel: "Overig" }, "ruleArrangementBundelName"),
    undefined,
  );
});

test("a Bundel tag in other capitals still needs the exact name", () => {
  assert.equal(
    status(
      { bundel: "sela", arrangementNames: ["Sela"] },
      "ruleArrangementBundelName",
    ),
    "warning",
  );
});
