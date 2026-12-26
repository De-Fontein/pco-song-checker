import { test } from "node:test";
import assert from "node:assert/strict";
import { pastedDutch } from "./pasted-dutch.ts";

test("labels are recognised in the ways Dutch lyrics write them", () => {
  const labels = {
    "Couplet 1": "VERSE 1",
    "[Couplet 2]:": "VERSE 2",
    "Vers 3": "VERSE 3",
    "4.": "VERSE 4",
    Refrein: "CHORUS",
    "Refrein (2x)": "CHORUS",
    "(Refrein 2x):": "CHORUS",
    Brug: "BRIDGE",
    Slot: "OUTRO",
    "Chorus 2": "CHORUS 2",
  };
  for (const [written, label] of Object.entries(labels)) {
    assert.equal(pastedDutch(written), label);
  }
  assert.equal(
    pastedDutch("Refrein\r\nDe brug is ver\r\n\r\nU bent 1"),
    "CHORUS\nDe brug is ver\n\nU bent 1",
  );
});

test("pasted SongSelect lyrics lose the authors, CCLI lines and repeats", () => {
  const footer = {
    dutch:
      "Jan Jansen, Piet Pietersen\r\nCCLI Lied  #1234567\r\n© Een Uitgever B.V.\r\nUitsluitend voor gebruik onder de SongSelect® gebruiksvoorwaarden. Alle rechten voorbehouden. www.ccli.com\r\nCCLI Licentie #123456",
    english:
      "Jan Jansen\nCCLI Song # 1234567\n© 2001 A Publisher\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License # 123456\n",
    apart: "Jan Jansen\nCCLI Song # 1234567\n\n© 2001 A Publisher\n",
  };
  for (const text of Object.values(footer)) {
    const pasted = `Verse 1\nEen regel (2X)\nNog een [x3]\n\nChorus 1\nSlot van het lied 2x\n\n${text}`;
    assert.equal(
      pastedDutch(pasted).trimEnd(),
      "VERSE 1\nEen regel\nNog een\n\nCHORUS 1\nSlot van het lied",
    );
  }
});

test("a line of lyrics right above the CCLI lines stays", () => {
  assert.equal(
    pastedDutch("Een\nTwee\nCCLI Song # 1234567\n\nDrie"),
    "Een\nTwee\n\nDrie",
  );
});

test("other pasted lyrics keep every line", () => {
  const text = "Een\n\nTwee 2 maal\nMax\n1 x 1 is een";
  assert.equal(pastedDutch(text), text);
});

test("lyrics after the footer stay, and only the SongSelect lines go", () => {
  const second = "\n\nVers 2\nDrie\n  © Uitgever\nZie www.ccli.com\nVier";
  assert.equal(
    pastedDutch(`Een\nTwee\n\nJan Jansen\n  CCLI Song # 12\n© 2001${second}`),
    "Een\nTwee\n\n\nVERSE 2\nDrie\nVier",
  );
});

test("a footer without lyrics or authors above it goes too", () => {
  assert.equal(pastedDutch("CCLI Song # 12\n© 2001\n\nEen"), "\nEen");
  assert.equal(pastedDutch("Een\nCCLI Song # 12"), "Een");
  assert.equal(pastedDutch("Een\n\n\nCCLI Song # 12"), "Een\n\n");
});

test("lyrics that only mention CCLI stay", () => {
  const text = "CCLI is geen lied\nWij zingen CCLI 12";
  assert.equal(pastedDutch(text), text);
});

test("old Mac line ends separate lines too", () => {
  assert.equal(pastedDutch("Refrein\rEen\rTwee"), "CHORUS\nEen\nTwee");
});
