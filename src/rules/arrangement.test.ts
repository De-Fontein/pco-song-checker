import { test } from "node:test";
import assert from "node:assert/strict";
import { arrangementRules as checks } from "./arrangement.ts";
import { withSeverities } from "./severity.ts";
import { amazingGrace } from "./fixtures/amazing-grace.ts";
import type { Arrangement, Attachment, Finding, Key, Song } from "./types.ts";

// With the default severities, as the checker shows them.
const arrangementRules = (...args: Parameters<typeof checks>) =>
  withSeverities(checks(...args), {});

const base = amazingGrace.arrangements[0]!;
const status = (
  arrangement: Partial<Arrangement>,
  rule: string,
  song: Partial<Song> = {},
) =>
  arrangementRules(
    { ...base, ...arrangement },
    { ...amazingGrace, ...song },
  ).find((f: Finding) => f.rule === rule)?.status;

const pdf: Attachment = {
  filename: "lead.pdf",
  pcoType: "AttachmentS3",
  contentType: "application/pdf",
};
const origineel = (over: Partial<Key> = {}): Key => ({
  name: "Origineel",
  startingKey: "G",
  startingMinor: false,
  attachments: [pdf],
  ...over,
});

test("arrangement name", () => {
  assert.equal(status({}, "ruleArrangementName"), "pass");
  assert.equal(status({ name: "Default" }, "ruleArrangementName"), "error");
  assert.equal(status({ name: " " }, "ruleArrangementName"), "error");
});

test("lyrics not checked yet while Controle is To Do or In Progress", () => {
  assert.equal(status({ controle: "To Do" }, "ruleControleChecked"), "warning");
  assert.equal(
    status({ controle: "In Progress" }, "ruleControleChecked"),
    "warning",
  );
  assert.equal(status({ controle: "Done" }, "ruleControleChecked"), "pass");
  assert.equal(
    status({ controle: null }, "ruleControleChecked"),
    "pass",
    "a missing Controle tag is not this rule's business",
  );
});

test("at least one key", () => {
  assert.equal(status({}, "ruleKeys"), "pass");
  assert.equal(status({ keys: [] }, "ruleKeys"), "error");
});

test("Origineel key exists", () => {
  assert.equal(status({}, "ruleOrigineelKey"), "warning");
  assert.equal(status({ keys: [origineel()] }, "ruleOrigineelKey"), "pass");
  assert.equal(
    status({ keys: [origineel({ startingKey: "D" })] }, "ruleOrigineelKey"),
    "pass",
    "a key in another key than the chord chart is still there",
  );
});

test("Origineel key matches the Original Key", () => {
  assert.equal(
    status({}, "ruleOrigineelKeyMatch"),
    undefined,
    "without an Origineel key only the missing key is reported",
  );
  assert.equal(
    status({ keys: [origineel()] }, "ruleOrigineelKeyMatch"),
    "pass",
  );
  assert.equal(
    status(
      { keys: [origineel({ startingKey: "D" })] },
      "ruleOrigineelKeyMatch",
    ),
    "warning",
  );
  assert.equal(
    status(
      {
        keys: [origineel({ startingKey: "E", startingMinor: true })],
        chordChartKey: "Em",
      },
      "ruleOrigineelKeyMatch",
    ),
    "pass",
  );
});

test("BPM and time signature", () => {
  assert.equal(status({}, "ruleBpmMeter"), "pass");
  assert.equal(status({ bpm: 0 }, "ruleBpmMeter"), "error");
  assert.equal(status({ bpm: null }, "ruleBpmMeter"), "error");
  assert.equal(status({ meter: null }, "ruleBpmMeter"), "error");
});

test("YouTube link or mp3, not Spotify", () => {
  const spotify: Attachment = {
    filename: "Spotify",
    pcoType: "AttachmentSpotify",
    contentType: "application/octet-stream",
  };
  const mp3: Attachment = {
    filename: "song.mp3",
    pcoType: "AttachmentS3",
    contentType: "audio/mpeg",
  };
  assert.equal(status({}, "ruleMedia"), "pass");
  assert.equal(status({ attachments: [spotify] }, "ruleMedia"), "warning");
  assert.equal(status({ attachments: [spotify, mp3] }, "ruleMedia"), "pass");
});

test("lead sheet on the Origineel key", () => {
  const lyricChart: Attachment = {
    filename: "lyrics.pdf",
    pcoType: "AttachmentChart::Lyric",
    contentType: null,
  };
  const upload: Attachment = {
    filename: "song.mp3",
    pcoType: "AttachmentS3",
    contentType: "audio/mpeg",
  };
  const ownPdf: Attachment = { ...lyricChart, contentType: "application/pdf" };
  for (const attachment of [upload, ownPdf]) {
    assert.equal(
      status(
        { keys: [origineel({ attachments: [attachment] })] },
        "ruleLeadSheet",
      ),
      "error",
      attachment.filename,
    );
  }
  assert.equal(status({}, "ruleLeadSheet"), "error");
  assert.equal(status({ keys: [origineel()] }, "ruleLeadSheet"), "pass");
  assert.equal(
    status(
      { keys: [origineel({ attachments: [lyricChart] })] },
      "ruleLeadSheet",
    ),
    "error",
  );
  assert.equal(
    status(
      { keys: [origineel({ attachments: [] })], attachments: [pdf] },
      "ruleLeadSheet",
    ),
    "error",
  );
});

test("an Opwekking lead sheet has Opwekking's own file name", () => {
  const rule = "ruleOpwekkingLeadSheet";
  const opwekking: Partial<Song> = { bundel: "Opwekking" };
  const named = (...filenames: string[]): Partial<Arrangement> => ({
    name: "Opwekking",
    keys: [
      origineel({
        attachments: filenames.map((filename) => ({ ...pdf, filename })),
      }),
    ],
  });
  for (const filename of [
    "OPWV0867LS.pdf",
    "OPWV0867LS",
    "opwv0867ls.pdf",
    "OPWV0812LS Vocals.pdf",
  ]) {
    assert.equal(status(named(filename), rule, opwekking), "pass", filename);
  }
  for (const filename of [
    "lead.pdf",
    "OPWV867LS.pdf",
    "OPWV0867LSX.pdf",
    "Copy of OPWV0867LS.pdf",
  ]) {
    assert.equal(status(named(filename), rule, opwekking), "warning", filename);
  }
  assert.deepEqual(
    arrangementRules(
      { ...base, ...named("lead.pdf", "vocal.pdf") },
      { ...amazingGrace, ...opwekking },
    ).find((f) => f.rule === rule),
    { rule, status: "warning", details: ["lead.pdf", "vocal.pdf"], marks: [] },
  );
  assert.equal(
    status(named("vocal.pdf", "OPWV0867LS.pdf"), rule, opwekking),
    "pass",
    "one original is enough",
  );
  assert.equal(
    status(named(), rule, opwekking),
    undefined,
    "without a lead sheet only ruleLeadSheet reports",
  );
  for (const bundel of ["Sela", "Opwekking Kids", "Opwekking Tieners", null]) {
    assert.equal(status(named("lead.pdf"), rule, { bundel }), undefined);
  }
});

test("only the arrangement Opwekking needs Opwekking's own lead sheet", () => {
  const leadSheetStatus = (name: string) =>
    status({ name, keys: [origineel()] }, "ruleOpwekkingLeadSheet", {
      bundel: "Opwekking",
    });
  for (const name of ["Opwekking", " opwekking "]) {
    assert.equal(leadSheetStatus(name), "warning", name);
  }
  for (const name of ["De Fontein", "Opwekking Kids", "Opwekking 2", ""]) {
    assert.equal(leadSheetStatus(name), undefined, name);
  }
});

test("no uploaded PDF on the arrangement itself", () => {
  const rule = "ruleLeadSheetOnArrangement";
  const madeByPcs: Attachment = {
    filename: "lyrics.pdf",
    pcoType: "AttachmentChart::Lyric",
    contentType: "application/pdf",
  };
  assert.equal(status({ attachments: [] }, rule), "pass");
  assert.equal(status({ attachments: [madeByPcs] }, rule), "pass");
  assert.deepEqual(
    arrangementRules(
      { ...base, keys: [origineel()], attachments: [madeByPcs, pdf] },
      amazingGrace,
    ).find((f) => f.rule === rule),
    { rule, status: "error", details: ["lead.pdf"], marks: [] },
    "also when the Origineel key has a lead sheet",
  );
});

test("there is a sequence", () => {
  assert.equal(status({}, "ruleSequence"), "pass");
  assert.equal(status({ sequence: [] }, "ruleSequence"), "error");
});

test("lyrics in the opposite language of Taal", () => {
  const detected = (language: string, percentage = 100, isReliable = true) => ({
    language: { isReliable, languages: [{ language, percentage }] },
  });
  assert.equal(
    status(detected("nl"), "ruleArrangementLanguage", { taal: "Engels" }),
    "warning",
  );
  assert.equal(
    status(detected("en"), "ruleArrangementLanguage", { taal: "Nederlands" }),
    "warning",
  );
  assert.equal(
    status(detected("en"), "ruleArrangementLanguage", { taal: "Engels" }),
    "pass",
  );
  // Chrome read a repetitive Dutch song as Japanese: only the opposite language counts.
  assert.equal(
    status(detected("ja"), "ruleArrangementLanguage", { taal: "Nederlands" }),
    "pass",
  );
  assert.equal(
    status(detected("nl", 60), "ruleArrangementLanguage", { taal: "Engels" }),
    "pass",
  );
  assert.equal(
    status(detected("nl", 100, false), "ruleArrangementLanguage", {
      taal: "Engels",
    }),
    "pass",
  );
  assert.equal(
    status(detected("nl"), "ruleArrangementLanguage", { taal: "Overig" }),
    undefined,
  );
  assert.equal(
    status({}, "ruleArrangementLanguage", { taal: "Engels" }),
    undefined,
  );
});
