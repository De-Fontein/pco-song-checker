import { inList, taalOf } from "./song.ts";

// Chrome read a repetitive Dutch song as Japanese, so only a reliable, clear result for the other language counts.
const minLanguagePercentage = 70;
// A song admin sets Controle to "Done" after checking the lyrics; until then worship leaders should know.
const unchecked = ["To Do", "In Progress"];
import {
  found,
  type Arrangement,
  type Attachment,
  type Finding,
  type Song,
} from "./types.ts";

// The lyric and chord chart PDFs PCS makes itself have another pcoType.
const isUploadedPdf = (f: Attachment) =>
  f.pcoType === "AttachmentS3" && f.contentType === "application/pdf";

// How Opwekking names its lead sheets, such as "OPWV0123LS.pdf", sometimes with more text after it.
// Kids and Tieners may use other names, so only the Bundel Opwekking is checked.
const opwekkingLeadSheet = /^OPWV\d{4}LS(?![a-z0-9])/i;

export function arrangementRules(a: Arrangement, song: Song): Finding[] {
  const name = a.name.trim();
  const origineel = a.keys.find(
    (k) => k.name?.trim().toLowerCase() === "origineel",
  );
  const findings: Finding[] = [
    {
      rule: "ruleArrangementName",
      status: name && name.toLowerCase() !== "default" ? "pass" : "error",
    },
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
    { rule: "ruleKeys", status: a.keys.length > 0 ? "pass" : "error" },
    { rule: "ruleOrigineelKey", status: origineel ? "pass" : "warning" },
    {
      rule: "ruleBpmMeter",
      status: a.bpm && a.bpm > 0 && a.meter?.trim() ? "pass" : "error",
    },
    { rule: "ruleMedia", status: playable ? "pass" : "warning" },
    { rule: "ruleLeadSheet", status: leadSheets.length ? "pass" : "error" },
    found(
      "ruleLeadSheetOnArrangement",
      "error",
      misplaced.map((f) => f.filename),
      [],
    ),
    { rule: "ruleSequence", status: a.sequence.length > 0 ? "pass" : "error" },
    {
      rule: "ruleControleChecked",
      status: unchecked.includes(a.controle ?? "") ? "warning" : "pass",
    },
  );
  if (leadSheets.length && inList(song.bundel, ["Opwekking"])) {
    const hasOriginal = leadSheets.some((f) =>
      opwekkingLeadSheet.test(f.filename.trim()),
    );
    findings.push(
      found(
        "ruleOpwekkingLeadSheet",
        "warning",
        hasOriginal ? [] : leadSheets.map((f) => f.filename),
        [],
      ),
    );
  }
  if (origineel) {
    findings.push({
      rule: "ruleOrigineelKeyMatch",
      status: origineelMatches ? "pass" : "warning",
    });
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
    findings.push({
      rule: "ruleArrangementLanguage",
      status: wrong ? "warning" : "pass",
    });
  }
  return findings;
}
