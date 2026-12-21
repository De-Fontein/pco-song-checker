# Song checker for Planning Center Services — requirements

A browser extension that helps people add songs to Planning Center Services (PCS) the way De Fontein needs them. It checks a song and its arrangements against our rules and shows what is missing or wrong, so ProPresenter, Music Stand and the band get clean songs.

It follows up the old [SongSelect importer](https://github.com/De-Fontein/ccli-songselect-to-planning-center-extension), which imported ChordPro, lead sheets and vocal sheets. PCS now imports ChordPro from SongSelect itself; lead and vocal sheets are still uploaded by hand. This extension doesn't import anything: it checks the result.

## Who uses it

Mainly worship leaders and song admins. Admins know most rules but forget the small ones; worship leaders add songs less often and don't know them all. So every finding explains the rule in one plain sentence.

## How it works

- Chrome and Firefox extension.
- Reads songs and arrangements through the PCO API, signing in with OAuth (PKCE, its own "Public" app).
- Shows a panel on the song page and the arrangement page that lists every rule as passed, warning (orange, _should_) or error (red, _must_).
- Highlights problems inline in the lyrics & chords editor, with a fix button where a fix is safe. The editor saves by itself after typing, so a fix is saved right away too. Fixes work like typing, so Ctrl+Z undoes them.
- Outside the editor, and for what the editor can't reach (copyright, arrangement name, Controle), the panel's fix buttons save through the PCO API. Only people whose song permission is Editor or Administrator see them. Each click fixes one thing: it reads the song from PCO again first, so it never undoes a newer edit. There is no undo. PCS keeps showing the values it loaded, so the panel then says that a refresh shows the change.
- Never blocks saving. Admins catch what slips through with the Controle tag.
- English only, with all texts in `_locales/en/messages.json` so other languages can be added later.
- The rules live in one plain TypeScript module (song data in, findings out), so a later Google Apps Script can reuse them.

## Song rules

- The CCLI number is filled in. _(must)_ Songs with Bundel "Eigen" or "Publiek domein" are exempt, but then the author must be named.
- The panel links to the song on SongSelect (`songselect.ccli.com/songs/<number>`), so you can check that the title matches CCLI. Commas and capitals may differ.
- Copyright and author are filled in. _(must)_
- Noise from CCLI is removed from the copyright text: spaces at the start or end, a duplicated "©" or "Copyright", and "Resterende deel is niet aangesloten" or its English version "Remaining portion is unaffiliated". _(fix)_
- A copyright split into "Words: …" and "Music: …" is highlighted, so a person can simplify it.
- Opwekking songs (also Kids and Tieners) show a reminder: take the lead sheet, lyrics and tempo from Opwekking, not CCLI.

## Arrangement rules

- The arrangement has a name, and it isn't "Default". _(must)_
- For Opwekking, Opwekking Kids, Opwekking Tieners, Sela, Elly & Rikkert and Johannes de Heer, one of the song's arrangements has exactly the Bundel's name. _(should)_ The fix renames the arrangement only when the song has just one; with several, only a person knows which one is the Bundel's.
- Controle isn't "Done" while errors are still open. _(must)_ The fix sets it back to "To Do".
- While Controle is "To Do" or "In Progress", the panel says a song admin still has to check the lyrics, so worship leaders know the song isn't checked yet. _(should)_ Only a person can check them, so there is no fix.
- There is at least one key. _(must)_ One key is called "Origineel", and it matches the "Original Key" set in the lyrics & chords editor. _(should)_
- BPM is filled in and above 0, and the time signature is filled in. _(must)_
- There is a YouTube link or an mp3. Spotify doesn't count, because Music Stand can't play it. _(must)_
- The lead sheet, an uploaded PDF, is on the "Origineel" key, because Music Stand shows the files of the key chosen in the service. The lyrics and chord chart PDFs that PCS makes itself don't count. _(must)_
- There is a sequence. _(must)_
- The lyrics are in the song's Taal: an arrangement sung in Dutch belongs under a Dutch song, one sung in English under an English song, so the language rules and the CCLI report fit what is sung. The browser detects the language of the lyrics, without headers and chords. Only a reliable result of at least 70% Dutch for an English song, or English for a Dutch song, counts. Overig is not checked. _(should)_

## Bilingual file rules

Each arrangement of an English song (Taal Engels) has a text file with the English and Dutch lyrics. It is pasted into ProPresenter for slides with the Dutch translation under the English. The file is made by hand, so the checker reads it and compares it with the arrangement's lyrics.

The file's format: the same headers as the lyrics. Under each header, an English block, a blank line, then its Dutch translation with the same number of lines, and so on. An empty section (intro, instrumental, outro) holds blocks with only an invisible character, so ProPresenter shows an empty slide.

- The arrangement has the file. _(must)_
- It is named exactly `EN-NL.txt`, so it never goes out of step with a renamed song or arrangement. _(should)_ An older name with EN or ENG and NL or NED in it, like `Ancient Of Days (ENG-NL).txt`, is still checked.
- Every English block has a Dutch block with the same number of lines. _(must)_
- The English lines are the arrangement's lyrics: in each section the same lines, ignoring spaces, tabs and curly quotes. _(must)_ A line split in two in the file counts as different, because the slides then differ from the lyrics.
- The file has the same headers as the lyrics, in the same order. _(must)_
- A line with only spaces or tabs, where a blank line belongs, is an error. _(must)_ ProPresenter doesn't see it as blank, so two slides become one.
- When the file can't be read, the panel says so, and the rules about its content are skipped.

Line endings and encoding are not checked: the ProPresenter export handles them.

## ProPresenter export

The extension saves songs as text files that ProPresenter imports. It replaces the separate export userscript and its own sign-in.

- A "ProPresenter Export" button next to "Add" on a service plan saves one file for every song in the plan. A song that is in the plan twice is saved once.
- On an arrangement page, "Download for ProPresenter" in the checker's menu saves that arrangement's file.
- Every arrangement is saved from its lyrics. People link this file to the PCO song in ProPresenter.
- An arrangement with an `EN-NL.txt` file (or an older name the checker accepts) also gets that file, unchanged, as `<song title> (EN-NL).txt`. After the manual steps in ProPresenter, its English and Dutch lyrics are pasted into the linked presentation.
- The lyrics file is named exactly like the song, `<song title>.txt`, because ProPresenter links a presentation to the PCO song by its name. Only characters the computer's system can't store in a file name become `-`: on Windows `\ / : * ? " < > |`, on a Mac `/` and `:`. The export lists those songs, because they have to be linked by hand once.
- The lyrics get LF line endings, no spaces or tabs at the end of a line, and no blank lines at the start or end. A line of only spaces or tabs so becomes a blank line, which splits the slide as intended.
- Every header gets a blank line under it. ProPresenter's import ("Slides delimited by: Paragraph Break", 1 delimiter per slide) skips the first blank line of a group, so without it the first two blocks of a section share one slide.
- A header with no lyrics under it gets a line with an invisible character (U+200E), so ProPresenter makes an empty slide for it.
- Headers keep their names, so ProPresenter's groups match the sequence in PCS. ProPresenter only recognises a header as a group when it knows that group name. Out of the box it doesn't know Instrumental, Post-Chorus and Breakdown, so these groups are added in ProPresenter itself, as De Fontein's ProPresenter has them.
- After the export, a short note says how many files were saved, and which songs had no lyrics or got no EN-NL file because `EN-NL.txt` couldn't be read.

## Sequence rules

- Every item in the sequence exists as a header in the lyrics, and every header is used in the sequence. _(must)_
- If the sheet music has an intro, instrumental or outro, it is in both the lyrics and the sequence. Only a person can read the sheet music, so the panel shows a hint when the lyrics have no intro, instrumental or outro.

## Lyrics rules

The lyrics are not empty. _(must)_

**Headers**

- Headers come from the section labels PCS uses in its sequence editor, with or without a number: VERSE, PRECHORUS, CHORUS, POST-CHORUS, BRIDGE, BREAKDOWN, INTRO, INSTRUMENTAL, INTERLUDE, TURNAROUND, VAMP, TAG, OUTRO, ENDING. _(must)_
- A song without any headers is an error. _(must)_ Only a person knows how the song is built.
- The "Fix headers" button runs, in this order:
  1. Translate Dutch headers to English (Couplet → VERSE, Refrein → CHORUS, …).
  2. Make headers uppercase.
  3. Number repeated headers (VERSE 1, VERSE 2, …).
  4. Drop the number when a section occurs once (VERSE 1 → VERSE). The panel then points to the sequence item that has to change. The fix renames that sequence item too, in the editor as well, when the rename is clear (a header split into VERSE 1 and VERSE 2 isn't).
- Two sections with identical lyrics under different headers are highlighted, not merged.
- The lyrics start right under their header, with no blank line between. _(must, fix)_ A blank line there becomes an empty slide in ProPresenter.
- A header with a blank line and no lyrics under it (an intro, instrumental or outro) is an intentional empty slide. That is never "fixed".

**Layout**

A block is the lines between two blank lines, not counting the header. In ProPresenter each block becomes one slide, and it still belongs to the section above it.

- A block has at most 4 lines for Dutch songs and 2 for other languages (Taal Engels or Overig), because ProPresenter shows the translation underneath. _(must)_ Splitting is done by hand, since it depends on how the song is sung.
- A line has at most 44 characters. _(should)_ In a block that already has the maximum number of lines it's a _must_, because ProPresenter then wraps the line and the last line falls off the slide.
- Trailing spaces are removed. _(fix)_
- Several empty lines in a row become one. _(fix)_
- Curly quotes, tabs, non-breaking spaces and emoji are replaced with plain characters. _(fix)_
- Repeat markers like `(x2)` and `2x` are removed. _(fix)_
- Directions like `(To Chorus)` are removed, using a fixed list so lyrics are never touched. _(fix)_

**Capitals**

Capitals are the hardest thing to get right automatically, so most of this only highlights.

- God, Heer, Jezus, Christus and Heilige Geest are written exactly like that: with a capital, and never in all capitals like "HEER". _(fix)_
- Pronouns that may refer to God are highlighted for a person to check: hij, zijn, u, uw, jij, jou, and He, His, You, Your, Lord in English songs.
- Other names and titles for God (Rots, Vader, Koning, Lam, …) are highlighted the same way.
- A line that starts with a capital in the middle of a sentence is highlighted.

**Chords** (only when a song has chords; most of ours don't)

- A line with only chords gets brackets: `C G Am` → `[C] [G] [Am]`. _(fix)_
- An intro, instrumental or outro has a chord line and no lyrics.
- In canons, `(1) -` becomes `(1) .`. _(fix)_

## Settings

Only things that really differ, with De Fontein's values as defaults:

- maximum lines per block, for Dutch and for other languages
- maximum characters per line
- the list of allowed headers
- which Bundel maps to which arrangement name
- the names and titles for God that get highlighted
