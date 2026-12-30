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

const inTitle = (song: Partial<Song>) =>
  songRules({
    ...amazingGrace,
    author: "Adolphe Adam, Keith Getty and Grace Smith",
    arrangementNames: ["Keith & Kristyn Getty"],
    ...song,
  }).find((f) => f.rule === "ruleTitleAuthor");

test("an author or artist in the title is a warning that names them", () => {
  const cases = {
    "O Holy Night (Keith & Kristyn Getty)": "Keith & Kristyn Getty",
    "O Holy Night [keith and kristyn getty]": "keith and kristyn getty",
    "O Holy Night - Adolphe Adam": "Adolphe Adam",
    "O Holy Night (Adam)": "Adam",
    "O Holy Night (Live) – Keith Getty": "Keith Getty",
    "O Holy Night Keith & Kristyn Getty": "Keith & Kristyn Getty",
    "Adolphe Adam: O Holy Night": "Adolphe Adam",
    "O Holy Night by Grace Smith (Live)": "Grace Smith",
  };
  for (const [title, name] of Object.entries(cases)) {
    assert.deepEqual(
      inTitle({ title }),
      { rule: "ruleTitleAuthor", status: "warning", details: [name] },
      title,
    );
  }
});

test("other titles pass, with a subtitle, a Bundel or a name that belongs to it", () => {
  for (const title of [
    "O Holy Night",
    "O Holy Night (Christ Is The Lord)",
    "O Holy Night (Grace)",
    "Adam's Song Of Praise",
    "Praise (885)",
    "Alpha-Omega Getty",
    "O Holy Night ()",
    "O Holy Night (&)",
  ]) {
    assert.equal(inTitle({ title })?.status, "pass", title);
  }
  const named = { arrangementNames: ["O Holy Night"] };
  for (const title of ["O Holy Night", "O Holy Night (Christ Is The Lord)"]) {
    assert.equal(inTitle({ title, ...named })?.status, "pass", title);
  }
  assert.equal(
    inTitle({ title: "Vader (Heer)", author: null })?.status,
    "pass",
  );
});

const bundelInTitle = (title: string, bundel = "Overig") =>
  songRules({ ...amazingGrace, title, bundel }).find(
    (f) => f.rule === "ruleTitleBundel",
  );

test("a Bundel with a number is not a title", () => {
  const cases = {
    "Opwekking 825": "Opwekking 825",
    "opwekking nr. 825": "opwekking nr. 825",
    "Opw. 825": "Opw. 825",
    "Opwekking Kids 12": "Opwekking Kids 12",
    "Vrede van God (Opwekking 602)": "Opwekking 602",
    "Opwekking 602 - Vrede van God": "Opwekking 602",
    "Vrede van God (Opwekking)": "Opwekking",
  };
  for (const [title, name] of Object.entries(cases)) {
    assert.deepEqual(
      bundelInTitle(title),
      { rule: "ruleTitleBundel", status: "warning", details: [name] },
      title,
    );
  }
  assert.equal(bundelInTitle("Hemelhoog 12", "Hemelhoog")?.status, "warning");
});

test("a title with a number or the word itself is fine", () => {
  for (const title of [
    "Praise (885)",
    "Psalm 42",
    "10,000 Reasons",
    "Heer, geef opwekking",
    "Verkopw 12",
  ]) {
    assert.equal(bundelInTitle(title)?.status, "pass", title);
  }
});

test("an Opwekking song's title ends with its number in brackets", () => {
  const rule = "ruleTitleOpwekkingNumber";
  for (const bundel of ["Opwekking", "Opwekking Kids", "opwekking tieners"]) {
    for (const title of ["Vrede van God (602)", "Vrede (Live) (602) "]) {
      assert.equal(status({ title, bundel }, rule), "pass", title);
    }
    for (const title of [
      "Vrede van God",
      "Vrede van God 602",
      "Vrede van God (Opwekking 602)",
      "Vrede van God ()",
      "(602) Vrede van God",
      "(602)",
    ]) {
      assert.equal(status({ title, bundel }, rule), "warning", title);
    }
  }
  for (const bundel of ["Sela", null]) {
    assert.equal(status({ title: "Vrede van God", bundel }, rule), undefined);
  }
});
