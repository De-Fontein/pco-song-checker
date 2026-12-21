import { test } from "node:test";
import assert from "node:assert/strict";
import { exportSongs, fileNameFor, proPresenterText } from "./export.ts";

const invisible = "\u200E";

test("a file is named exactly like the song, so ProPresenter links it", () => {
  assert.equal(fileNameFor("Ancient Of Days", "win"), "Ancient Of Days.txt");
  assert.equal(
    fileNameFor("Jubel het uit (525)", "mac"),
    "Jubel het uit (525).txt",
  );
});

test("on Windows every character Windows forbids in a name becomes -", () => {
  assert.equal(
    fileNameFor('Wie is Hij? "Jezus": A/B\\C*D<E>F|G', "win"),
    "Wie is Hij- -Jezus-- A-B-C-D-E-F-G.txt",
  );
});

test("on Windows a title ending in a dot loses it, as Windows would drop it", () => {
  assert.equal(fileNameFor("Amen.", "win"), "Amen.txt");
});

test("on a Mac only / and : are replaced", () => {
  assert.equal(
    fileNameFor('Wie is Hij? "Jezus": A/B', "mac"),
    'Wie is Hij? "Jezus"- A-B.txt',
  );
});

test("CRLF becomes LF", () => {
  assert.equal(
    proPresenterText("VERSE\r\nline 1\r\nline 2"),
    "VERSE\n\nline 1\nline 2",
  );
});

test("spaces and tabs at the end of a line go, so a tab-only line becomes blank", () => {
  assert.equal(
    proPresenterText("VERSE\nline 1 \t\n\t\t\nline 2\t"),
    "VERSE\n\nline 1\n\nline 2",
  );
});

test("blank lines at the start and the end go, and several in a row become one", () => {
  assert.equal(
    proPresenterText("\n\nVERSE\nline 1\n\n\n\nline 2\n\n"),
    "VERSE\n\nline 1\n\nline 2",
  );
});

test("a blank line goes under every header, because ProPresenter's import skips a group's first blank line", () => {
  assert.equal(
    proPresenterText("VERSE 1\nline 1\nline 2\n\nline 3\n\nCHORUS\nline 4"),
    "VERSE 1\n\nline 1\nline 2\n\nline 3\n\nCHORUS\n\nline 4",
  );
});

test("a header without lyrics gets an invisible line, so ProPresenter makes an empty slide", () => {
  assert.equal(
    proPresenterText("INTRO\n\nVERSE 1\nline 1\n\nOUTRO"),
    `INTRO\n\n${invisible}\n\nVERSE 1\n\nline 1\n\nOUTRO\n\n${invisible}`,
  );
});

test("a one-line block of lyrics stays as it is", () => {
  assert.equal(
    proPresenterText("CHORUS\nline 1\n\nHalleluja"),
    "CHORUS\n\nline 1\n\nHalleluja",
  );
});

test("the invisible characters of an EN-NL file's empty slides stay", () => {
  const empty = `INTRO\n${invisible} \n\n\u3164\n\nVERSE\nline`;
  assert.equal(
    proPresenterText(empty),
    `INTRO\n\n${invisible}\n\n\u3164\n\nVERSE\n\nline`,
  );
});

test("an English arrangement gets its lyrics, to link, and its EN-NL file unchanged next to them, to paste", () => {
  const bilingual = "VERSE\r\nThough the nations rage\r\n\r\nAl woedt\r\n";
  const result = exportSongs(
    [
      {
        id: "1",
        title: "Ancient Of Days",
        lyrics: "VERSE\nThough the nations rage",
        bilingual: { filename: "EN-NL.txt", text: bilingual },
      },
    ],
    "win",
  );
  assert.deepEqual(result.files, [
    { name: "Ancient Of Days.txt", text: "VERSE\n\nThough the nations rage" },
    { name: "Ancient Of Days (EN-NL).txt", text: bilingual },
  ]);
});

test("the EN-NL file's name gets the same unsafe characters replaced", () => {
  const result = exportSongs(
    [
      {
        id: "1",
        title: "Wie is Hij?",
        lyrics: "VERSE\nline",
        bilingual: { filename: "EN-NL.txt", text: "VERSE\nline\n\nregel" },
      },
    ],
    "win",
  );
  assert.deepEqual(
    result.files.map((f) => f.name),
    ["Wie is Hij-.txt", "Wie is Hij- (EN-NL).txt"],
  );
});

test("an arrangement without an EN-NL file is saved from its lyrics", () => {
  const result = exportSongs(
    [
      {
        id: "1",
        title: "Stille Nacht",
        lyrics: "VERSE 1\nStille nacht",
        bilingual: null,
      },
    ],
    "win",
  );
  assert.deepEqual(result.files, [
    { name: "Stille Nacht.txt", text: "VERSE 1\n\nStille nacht" },
  ]);
  assert.deepEqual(result.noBilingual, []);
});

test("an EN-NL file that can't be read leaves only the lyrics, and the note says so", () => {
  const result = exportSongs(
    [
      {
        id: "1",
        title: "Yet Not I",
        lyrics: "VERSE\nWhat gift of grace",
        bilingual: { filename: "EN-NL.txt", text: null },
      },
    ],
    "win",
  );
  assert.deepEqual(result.files, [
    { name: "Yet Not I.txt", text: "VERSE\n\nWhat gift of grace" },
  ]);
  assert.deepEqual(result.noBilingual, ["Yet Not I"]);
});

test("a song without lyrics is not saved, and the note says so", () => {
  const result = exportSongs(
    [{ id: "1", title: "Nieuw", lyrics: " \n", bilingual: null }],
    "win",
  );
  assert.deepEqual(result.files, []);
  assert.deepEqual(result.noLyrics, ["Nieuw"]);
});

test("a song whose name had to change is listed, to link by hand", () => {
  const result = exportSongs(
    [
      {
        id: "1",
        title: "Wie is Hij?",
        lyrics: "VERSE\nline",
        bilingual: null,
      },
      {
        id: "2",
        title: "Stille Nacht",
        lyrics: "VERSE\nline",
        bilingual: null,
      },
    ],
    "win",
  );
  assert.deepEqual(result.renamed, ["Wie is Hij?"]);
});
