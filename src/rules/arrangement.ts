import { inList, taalOf } from "./song.ts";

// Chrome read a repetitive Dutch song as Japanese, so only a reliable, clear result for the other language counts.
const minLanguagePercentage = 70;
// A song admin sets Controle to "Done" after checking the lyrics; until then worship leaders should know.
const unchecked = ["To Do", "In Progress"];
import {
  check,
  found,
  type Arrangement,
  type Attachment,
  type Check,
  type Song,
} from "./types.ts";

// The lyric and chord chart PDFs PCS makes itself have another pcoType.
const isUploadedPdf = (f: Attachment) =>
  f.pcoType === "AttachmentS3" && f.contentType === "application/pdf";

// How Opwekking names its lead sheets, such as "OPWV0123LS.pdf", sometimes with more text after it.
// Kids and Tieners may use other names, and another arrangement can have its own lead sheet,
// so only the arrangement Opwekking of a song with the Bundel Opwekking is checked.
const opwekkingLeadSheet = /^OPWV\d{4}LS(?![a-z0-9])/i;

export function arrangementRules(a: Arrangement, song: Song): Check[] {
  const name = a.name.trim();
  const origineel = a.keys.find(
    (k) => k.name?.trim().toLowerCase() === "origineel",
  );
  const findings: Check[] = [
    check("ruleArrangementName", !!name && name.toLowerCase() !== "default"),
  ];
  const origineelMatches =
    origineel &&
    origineel.startingKey + (origineel.startingMinor ? "m" : "") ===
      a.chordChartKey;
  // Spotify doesn't count: Music Stand can't play it.
  const playable = a.attachments.some(
    (f) =>
      f.pcoType === "AttachmentYoutube" ||
      f.contentType === "audio/mpeg" ||
      /\.mp3$/i.test(f.filename),
  );
  const leadSheets = origineel?.attachments.filter(isUploadedPdf) ?? [];
  const misplaced = a.attachments.filter(isUploadedPdf);
  findings.push(
    check("ruleKeys", a.keys.length > 0),
    check("ruleOrigineelKey", !!origineel),
    check("ruleBpmMeter", !!a.bpm && a.bpm > 0 && !!a.meter?.trim()),
    check("ruleMedia", playable),
    check("ruleLeadSheet", leadSheets.length > 0),
    found(
      "ruleLeadSheetOnArrangement",
      misplaced.map((f) => f.filename),
      [],
    ),
    check("ruleSequence", a.sequence.length > 0),
    check("ruleControleChecked", !unchecked.includes(a.controle ?? "")),
  );
  const isOpwekkingArrangement =
    inList(song.bundel, ["Opwekking"]) && inList(name, ["Opwekking"]);
  if (leadSheets.length && isOpwekkingArrangement) {
    const hasOriginal = leadSheets.some((f) =>
      opwekkingLeadSheet.test(f.filename.trim()),
    );
    findings.push(
      found(
        "ruleOpwekkingLeadSheet",
        hasOriginal ? [] : leadSheets.map((f) => f.filename),
        [],
      ),
    );
  }
  if (origineel) {
    findings.push(check("ruleOrigineelKeyMatch", !!origineelMatches));
  }
  const expected = taalOf(song);
  if ((expected === "nl" || expected === "en") && a.language) {
    const top = a.language.languages[0];
    const opposite =
      top &&
      top.language !== expected &&
      (top.language === "nl" || top.language === "en");
    const wrong =
      a.language.isReliable &&
      opposite &&
      top.percentage >= minLanguagePercentage;
    findings.push(check("ruleArrangementLanguage", !wrong));
  }
  return findings;
}
