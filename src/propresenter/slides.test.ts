import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, valueAt, type Message } from "./proto.ts";
import {
  fingerprintIn,
  fingerprintOf,
  madeByUs,
  bilingualFilename,
  slidesFilename,
  slidesOf,
  type SlidesArrangement,
  type SlidesSong,
} from "./slides.ts";
import { schema } from "./template.ts";

const song: SlidesSong = {
  title: "Wij zingen één lied",
  author: "Test Author",
  copyright: "© 2024 Test Music",
  ccliNumber: 1234567,
  taal: "Nederlands",
};
const arrangement: SlidesArrangement = {
  name: "Fontein",
  sequence: ["Intro", "Verse 1", "Pre-Chorus", "Chorus", "Verse 2", "Chorus"],
  lyrics: `INTRO

VERSE 1
Wij zingen één lied,
geëerd is Uw naam.

Wij knielen in ontzag,
naïef en {oprecht} \\ stil.

PRECHORUS
Daar komt het

CHORUS
Café, reünie

VERSE 2
Tweede couplet
`,
  translation: null,
};

type DecodedCue = Message & { uuid: { string: string } };
// The shape of what the tests read; decode itself can only promise a Message.
type Decoded = {
  name: string;
  uuid: { string: string };
  selected_arrangement: { string: string };
  arrangements: {
    uuid: { string: string };
    name: string;
    group_identifiers: { string: string }[];
  }[];
  cue_groups: {
    group: { uuid: { string: string }; name: string; color?: Message };
    cue_identifiers: { string: string }[];
  }[];
  cues: DecodedCue[];
  ccli: Message;
};

const decoded = (s: SlidesSong, a: SlidesArrangement) =>
  decode(slidesOf(s, a)!.bytes, "Presentation", schema) as unknown as Decoded;

const textOf = (cue: Message, ...path: (string | number)[]) => {
  const value = valueAt(cue, ...path);
  assert.ok(typeof value === "string");
  return value;
};

const baseSlideOf = (cue: Message) =>
  valueAt(cue, "actions", 0, "slide", "presentation", "base_slide") as Message;

const attributesOf = (box: Message) =>
  valueAt(box, "element", "text", "attributes") as Message;

const lineAttributesOf = (box: Message) =>
  attributesOf(box).custom_attributes as Message[];

// The name and lines of each text box, from the RTF after each box's fixed header.
const boxesOf = (cue: Message) =>
  (baseSlideOf(cue).elements as Message[]).map((e) => ({
    name: textOf(e, "element", "name"),
    lines: textOf(e, "element", "text", "rtf_data")
      .replace(/^.*?\\cb\d /, "")
      .replace(/\}$/, "")
      .split(/\\par\\pard.*?\\cb\d /),
  }));

const slidesOfGroup = (p: Decoded, name: string) => {
  const group = p.cue_groups.find((g) => g.group.name === name)!;
  return group.cue_identifiers.map((id) =>
    p.cues.find((c) => c.uuid.string === id.string)!,
  );
};

test("every block of lyrics becomes a slide in its section's group", () => {
  const p = decoded(song, arrangement);
  // "Pre-Chorus" is the sequence's spelling, by which ProPresenter matches PCO's sequence to the group.
  assert.deepEqual(
    p.cue_groups.map((g) => [g.group.name, g.cue_identifiers.length]),
    [
      ["Intro", 1],
      ["Verse 1", 2],
      ["Pre-Chorus", 1],
      ["Chorus", 1],
      ["Verse 2", 1],
    ],
  );
  assert.equal(p.name, "Wij zingen één lied");
});

test("groups have no colour of their own, so ProPresenter gives them the one set up there", () => {
  const p = decoded(song, arrangement);
  assert.deepEqual(
    p.cue_groups.filter((g) => g.group.color),
    [],
  );
});

test("a slide holds nothing of the sample song besides its style", () => {
  const [first] = slidesOfGroup(decoded(song, arrangement), "Verse 1");
  const presentation = valueAt(first!, "actions", 0, "slide", "presentation");
  assert.deepEqual(Object.keys(presentation as Message), ["base_slide"]);
});

test("a header without lyrics gets one slide with an invisible character", () => {
  const [intro] = slidesOfGroup(decoded(song, arrangement), "Intro");
  assert.deepEqual(boxesOf(intro!), [
    { name: "Text", lines: ["\\uc0\\u8206 "] },
  ]);
});

test("accented letters, braces and backslashes are written as ProPresenter's RTF", () => {
  const [first, second] = slidesOfGroup(decoded(song, arrangement), "Verse 1");
  assert.deepEqual(boxesOf(first!)[0]!.lines, [
    "Wij zingen \\uc0\\u233 \\uc0\\u233 n lied,",
    "ge\\uc0\\u235 erd is Uw naam.",
  ]);
  assert.deepEqual(boxesOf(second!)[0]!.lines, [
    "Wij knielen in ontzag,",
    "na\\uc0\\u239 ef en \\{oprecht\\} \\\\ stil.",
  ]);
});

test("the arrangement follows the sequence, repeats included, and is selected", () => {
  const p = decoded(song, arrangement);
  const names = new Map(
    p.cue_groups.map((g) => [g.group.uuid.string, g.group.name]),
  );
  const [only] = p.arrangements;
  assert.equal(only!.name, "Fontein");
  assert.deepEqual(
    only!.group_identifiers.map((id) => names.get(id.string)),
    ["Intro", "Verse 1", "Pre-Chorus", "Chorus", "Verse 2", "Chorus"],
  );
  assert.equal(p.selected_arrangement.string, only!.uuid.string);
});

test("the copyright details come from the song, with the year from the copyright", () => {
  assert.deepEqual(decoded(song, arrangement).ccli, {
    author: "Test Author",
    song_title: "Wij zingen één lied",
    publisher: "© 2024 Test Music",
    copyright_year: 2024,
    song_number: 1234567,
  });
});

test("missing copyright details are left out", () => {
  const bare = { ...song, author: null, copyright: null, ccliNumber: null };
  assert.deepEqual(decoded(bare, arrangement).ccli, {
    song_title: "Wij zingen één lied",
  });
});

test("the same song gives the same file, and its fingerprint reads back from it", () => {
  const a = slidesOf(song, arrangement)!;
  const b = slidesOf(song, arrangement)!;
  assert.deepEqual(a.bytes, b.bytes);
  assert.equal(fingerprintIn(a.bytes), fingerprintOf(song, arrangement));
  assert.equal(a.id, fingerprintOf(song, arrangement));
  assert.ok(madeByUs(a.id), "the extension knows the file as its own");
  assert.ok(!madeByUs("0A1B2C3D-0000-4000-8000-000000000000"));
});

test("the fingerprint changes with the lyrics and the song's details", () => {
  const id = fingerprintOf(song, arrangement);
  assert.notEqual(
    fingerprintOf(song, { ...arrangement, lyrics: `${arrangement.lyrics}x` }),
    id,
  );
  assert.notEqual(fingerprintOf({ ...song, ccliNumber: 7 }, arrangement), id);
  assert.notEqual(fingerprintOf({ ...song, title: "Other" }, arrangement), id);
});

test("another order or number of repeats in the sequence keeps the fingerprint, another spelling of a group doesn't", () => {
  const withSequence = (sequence: string[]) =>
    fingerprintOf(song, { ...arrangement, sequence });
  const id = fingerprintOf(song, arrangement);
  assert.equal(
    withSequence([
      "Verse 1",
      "Chorus",
      "Pre-Chorus",
      "Verse 2",
      "Chorus",
      "Chorus",
    ]),
    id,
  );
  // Without the sequence's "Pre-Chorus" the group is called "Prechorus", which ProPresenter wouldn't match.
  assert.notEqual(withSequence(["Intro", "Verse 1", "Chorus", "Verse 2"]), id);
});

test("lyrics without headers, with a header twice, or with lines before the first header, give no slides", () => {
  assert.equal(
    slidesOf(song, {
      ...arrangement,
      lyrics: "CHORUS\nla\n\nVERSE\nwij\n\nCHORUS\nla",
    }),
    null,
  );
  assert.equal(
    slidesOf(song, { ...arrangement, lyrics: "Wij zingen\nsamen" }),
    null,
  );
  assert.equal(
    slidesOf(song, { ...arrangement, lyrics: "Wij zingen\n\nVERSE\nsamen" }),
    null,
  );
});

test("the file is named after the song, as ProPresenter names the presentation after it", () => {
  assert.equal(
    slidesOf(song, arrangement)!.filename,
    "Wij zingen één lied.pro",
  );
  assert.equal(
    slidesFilename('Wie is Hij? "Jezus": A/B'),
    "Wie is Hij- -Jezus-- A-B.pro",
  );
});

test("repeated blank lines don't make empty slides", () => {
  const spaced = {
    ...arrangement,
    sequence: ["Verse 1"],
    lyrics: "VERSE 1\n\n\nA\n\n\n\nB\n",
  };
  const group = decoded(song, spaced).cue_groups[0]!;
  assert.equal(group.cue_identifiers.length, 2);
});

const english: SlidesSong = { ...song, title: "O Holy Night", taal: "Engels" };
// A byte order mark and Windows line ends, as an editor on Windows can save it.
const dutchText = [
  "\uFEFFINTRO",
  "",
  "VERSE 1",
  "Licht in de nacht:",
  "Een ster schijnt door de wolken,",
  "",
  "dit is de nacht",
  "",
].join("\r\n");
const holyNight: SlidesArrangement = {
  name: "Engels",
  sequence: ["Intro", "Verse 1", "Verse 1"],
  lyrics:
    "INTRO\n\nVERSE 1\nO holy night\nthe stars are brightly shining.\n\nIt is the night\n",
  translation: { text: dutchText },
};

test("a translated English song shows the Dutch under the English on each slide", () => {
  const p = decoded(english, holyNight);
  assert.deepEqual(
    p.cue_groups.map((g) => [g.group.name, g.cue_identifiers.length]),
    [
      ["Intro", 1],
      ["Verse 1", 2],
    ],
  );
  const [first, second] = slidesOfGroup(p, "Verse 1");
  assert.deepEqual(boxesOf(first!), [
    {
      name: "Engels",
      lines: ["O holy night", "the stars are brightly shining."],
    },
    {
      name: "Nederlands",
      lines: ["Licht in de nacht:", "Een ster schijnt door de wolken,"],
    },
  ]);
  assert.deepEqual(
    boxesOf(second!).map((b) => b.lines),
    [["It is the night"], ["dit is de nacht"]],
  );
  const [intro] = slidesOfGroup(p, "Intro");
  assert.deepEqual(
    boxesOf(intro!).map((b) => b.lines),
    [["\\uc0\\u8206 "], ["\\uc0\\u8206 "]],
  );
});

// How each box looks, and where it is.
const looksOf = (cue: Message) =>
  (baseSlideOf(cue).elements as Message[]).map((e) => ({
    y: valueAt(e, "element", "bounds", "origin", "y"),
    font: valueAt(attributesOf(e), "font", "name"),
    size: valueAt(attributesOf(e), "font", "size"),
    italic: /\\i\\/.test(textOf(e, "element", "text", "rtf_data")),
  }));
const upper = { y: 115, font: "Arial-BoldMT", size: 75, italic: false };
const lower = { y: 560, font: "Arial-BoldItalicMT", size: 75, italic: true };

test("regular slides look like the upper box of bilingual ones, whose Dutch is under it in italics", () => {
  const [regular] = slidesOfGroup(decoded(song, arrangement), "Verse 1");
  const [bilingual] = slidesOfGroup(decoded(english, holyNight), "Verse 1");
  for (const cue of [regular!, bilingual!]) {
    assert.deepEqual(baseSlideOf(cue).size, { width: 1920, height: 1080 });
  }
  assert.deepEqual(looksOf(regular!), [upper]);
  assert.deepEqual(looksOf(bilingual!), [upper, lower]);
});

test("each line of a text box has its own range, as ProPresenter counts them", () => {
  const [regular] = slidesOfGroup(decoded(song, arrangement), "Verse 1");
  const [bilingual] = slidesOfGroup(decoded(english, holyNight), "Verse 1");
  const rangesOf = (cue: Message) =>
    (baseSlideOf(cue).elements as Message[]).map((e) =>
      lineAttributesOf(e).map((line) => line.range),
    );
  // ProPresenter leaves a start of 0 out, and the line break belongs to neither line.
  const ranges = (one: string, two: string) => [
    { end: one.length },
    { start: one.length + 1, end: one.length + 1 + two.length },
  ];
  assert.deepEqual(rangesOf(regular!), [
    ranges("Wij zingen één lied,", "geëerd is Uw naam."),
  ]);
  assert.deepEqual(rangesOf(bilingual!), [
    ranges("O holy night", "the stars are brightly shining."),
    ranges("Licht in de nacht:", "Een ster schijnt door de wolken,"),
  ]);
});

// ProPresenter showed the English in regular type while its lines named another original font than their box.
test("each line of a text box names the box's own font as its original font", () => {
  const [first] = slidesOfGroup(decoded(english, holyNight), "Verse 1");
  const fonts = (baseSlideOf(first!).elements as Message[]).map((e) =>
    lineAttributesOf(e).map((line) => valueAt(line, "original_font", "name")),
  );
  assert.deepEqual(fonts, [
    ["Arial-BoldMT", "Arial-BoldMT"],
    ["Arial-BoldItalicMT", "Arial-BoldItalicMT"],
  ]);
});

test("a Dutch song, or an English one without a translation, keeps one box and its fingerprint", () => {
  const dutch = { ...english, taal: "Nederlands" };
  const withoutFile = { ...holyNight, translation: null };
  for (const [s, a] of [
    [dutch, holyNight],
    [english, withoutFile],
  ] as const) {
    const [slide] = slidesOfGroup(decoded(s, a), "Verse 1");
    assert.equal(boxesOf(slide!).length, 1);
  }
  assert.equal(
    fingerprintOf(dutch, holyNight),
    fingerprintOf(dutch, withoutFile),
  );
});

test("the fingerprint of bilingual slides changes with the Dutch", () => {
  const changed = {
    ...holyNight,
    translation: { text: dutchText.replace("nacht:", "nacht!") },
  };
  assert.notEqual(
    fingerprintOf(english, changed),
    fingerprintOf(english, holyNight),
  );
});

test("an English song gives no slides when its translation can't be read, doesn't match or isn't finished", () => {
  const texts = {
    unread: null,
    "a block too few": dutchText.replace("\r\ndit is de nacht\r\n", ""),
    "a line too few": dutchText.replace(
      "Een ster schijnt door de wolken,\r\n",
      "",
    ),
    "a label too few": dutchText.replace("INTRO", ""),
    "text above the labels": dutchText.replace(
      "INTRO",
      "Stille nacht\r\nINTRO",
    ),
    "not finished": dutchText.replace("dit is de nacht", "\u200E"),
  };
  for (const [why, text] of Object.entries(texts)) {
    const broken = { ...holyNight, translation: { text } };
    assert.equal(slidesOf(english, broken), null, why);
  }
});

test("the bilingual text file is named after the song", () => {
  assert.equal(bilingualFilename("Who? "), "Who- (EN-NL).txt");
});

test("a section the sequence leaves out keeps a readable group name", () => {
  const p = decoded(song, { ...arrangement, sequence: ["Verse 1"] });
  assert.deepEqual(
    p.cue_groups.map((g) => g.group.name),
    ["Intro", "Verse 1", "Prechorus", "Chorus", "Verse 2"],
  );
});
