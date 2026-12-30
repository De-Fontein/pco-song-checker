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
- Outside the editor, and for what the editor can't reach (copyright, arrangement name, Controle, ProPresenter slides), the panel's fix buttons save through the PCO API. Only people whose song permission is Editor or Administrator see them. Each click fixes one thing: it reads the song from PCO again first, so it never undoes a newer edit. There is no undo. PCS keeps showing the values it loaded, so the panel then says that a refresh shows the change.
- Never blocks saving. Admins catch what slips through with the Controle tag.
- In English and Dutch: Dutch when the browser is set to Dutch, English otherwise. The song check emails are in English only.
- The rules live in one plain TypeScript module (song data in, findings out), so a later Google Apps Script can reuse them.

## Words

Every text in the extension and the emails uses the same word for the same thing (Dutch in brackets):

- **section** (_gedeelte_): a part of a song, like a verse or chorus
- **label** (_label_): the line above a section in the lyrics, like VERSE 1, and the same name in the sequence
- **block** (_blok_): the lines between two empty lines; one slide in ProPresenter
- **empty line** (_lege regel_), **lead sheet** (_bladmuziek_), **time signature** (_maatsoort_), **key** (_toonsoort_), **lyrics** (_liedtekst_), **sequence** (_volgorde_)
- **translation** (_vertaling_): the Dutch text of an English song, shown under the English on the slides
- **instruction** (_aanwijzing_): a note like (To Chorus)
- **repeat** (_herhaling_): a note like (x2)
- **must fix** (_verplicht_), **should fix** (_aanbevolen_) and **informative** (_informatief_): how serious a finding is; **none** (_geen_) in the settings: the rule isn't checked

## Song rules

- The title is the song's own title, not a Bundel with a number, like "Opwekking 825". _(should)_ This counts anywhere in the title, also as "Opw. 825". A Bundel's name without a number counts only in brackets or after a dash. A number alone, like "Praise (885)", is fine.
- The title of an Opwekking song (also Kids and Tieners) ends with its number in brackets, like "Vrede van God (602)". _(should)_ Only the number: "(Opwekking 602)" puts the Bundel in the title. A person adds it, since the checker doesn't know the number.
- The title doesn't name the author or artist, like "O Holy Night (Keith & Kristyn Getty)". _(should)_ The arrangement can have that name. The author's full name counts anywhere in the title. The artist is often only in the name of an arrangement, so that name counts too, at the end of the title. In brackets or after a dash, a surname or an arrangement's name of one word is enough. A person changes the title, since such a name can also be a real subtitle.
- The CCLI number is filled in. _(must)_ Songs with Bundel "Eigen" or "Publiek domein" don't need one (some public domain songs do have one), but then the author must be named.
- The panel links to the song on SongSelect (`songselect.ccli.com/songs/<number>`), so you can check that the title matches CCLI. Commas and capitals may differ.
- Copyright and author are filled in. _(must)_
- Noise from CCLI is removed from the copyright text: spaces at the start or end, a duplicated "©" or "Copyright", and "Resterende deel is niet aangesloten" or its English version "Remaining portion is unaffiliated". _(fix)_
- A copyright split into "Words: …" and "Music: …" is highlighted, so a person can simplify it.
- Opwekking songs (also Kids and Tieners) show a reminder: take the lead sheet, lyrics, sequence, tempo and time signature from Opwekking, not CCLI.

## Arrangement rules

- The arrangement has a name, and it isn't "Default". _(must)_
- For Opwekking, Opwekking Kids, Opwekking Tieners, Sela, Elly & Rikkert and Johannes de Heer, one of the song's arrangements has exactly the Bundel's name. _(should)_ The fix renames the arrangement only when the song has just one; with several, only a person knows which one is the Bundel's.
- Controle isn't "Done" while errors are still open. _(must)_ The fix sets it back to "To Do".
- While Controle is "To Do" or "In Progress", the panel says a song admin still has to check the lyrics, so worship leaders know the song isn't checked yet. _(should)_ Only a person can check them, so there is no fix.
- There is at least one key. _(must)_ One key is called "Origineel", and it matches the "Original Key" set in the lyrics & chords editor. _(should)_
- BPM is filled in and above 0, and the time signature is filled in. _(must)_
- There is a YouTube link or an mp3. Spotify doesn't count, because Music Stand can't play it. _(should)_
- The lead sheet, an uploaded PDF, is on the "Origineel" key, because Music Stand shows the files of the key chosen in the service. The lyrics and chord chart PDFs that PCS makes itself don't count. _(must)_
- For the arrangement named "Opwekking" of a song with Bundel "Opwekking", a lead sheet on the "Origineel" key has the name Opwekking gives it: "OPWV", four digits and "LS", such as OPWV0123LS.pdf, sometimes with more text after it. _(should)_ Another name probably means it isn't the original. There is no fix, because renaming the file would only hide that. Other arrangements, and Opwekking Kids and Tieners, aren't checked.
- There is no uploaded PDF on the arrangement itself, also when the key has one too: a lead sheet belongs on a key. The PDFs that PCS makes itself are fine. _(must)_
- There is a sequence. _(must)_
- The lyrics are in the song's Taal: an arrangement sung in Dutch belongs under a Dutch song, one sung in English under an English song, so the language rules and the CCLI report fit what is sung. The browser detects the language of the lyrics, without labels and chords. Only a reliable result of at least 70% Dutch for an English song, or English for a Dutch song, counts. Overig is not checked. _(should)_

## Translation rules

An arrangement of an English song (Taal Engels) can have a Dutch translation, in a text file named exactly `NL.txt` that is attached to the arrangement. The slides show it under the English. The Dutch box makes the file; one made by hand works too.

The file's format: the same labels as the lyrics, and under each the same blocks with the same number of lines, in Dutch. A section without lyrics (intro, instrumental, outro) has only its label. A line with only an invisible character isn't translated yet.

- The arrangement has the file. _(should)_ Some songs have no translation, and then the slides show only the English.
- The file has the same labels as the lyrics, in the same order, and nothing above the first one. _(must)_
- Each section has the same blocks as the lyrics, each with the same number of lines. _(must)_ The empty lines in the lyrics decide where a slide ends.
- Every line is translated. _(must)_
- At most 25% of the different lines are the same as a line in the lyrics, ignoring capitals and punctuation. _(must)_ More means it wasn't translated; a name or "Hallelujah" can be the same.
- An empty line has no spaces or tabs. _(must)_ That keeps the file clean.
- When the file can't be read, the panel says so, and the rules about its content are skipped.

The older `EN-NL.txt`, with both languages in it, is not read and gets no message: a song with only that file counts as not translated, so its slides are made in English only. All of them are converted to `NL.txt` before the first version with this rule is released.

Line endings and encoding are not checked. A lyric change that keeps the number of lines can still need another translation. Only a person can tell, so the finding for outdated slides then asks to check it.

## Dutch box

- A "Translation" button left of the checker in the lyrics & chords editor of an English song opens it. The findings about the translation have the same button; outside the editor it opens the editor in a new tab with the box open.
- The English stays in PCS's own editor. Beside it, over the PDF preview, is one plain text field for the Dutch. The Dutch lyrics usually exist already, so someone pastes the whole song and corrects it by typing. Lines are never split, joined or copied by themselves.
- Pasting changes the labels to the ones PCS uses, whatever way they are written: "Couplet 1" becomes VERSE 1, "Refrein (2x)" CHORUS and "1." VERSE 1. Ctrl+Z undoes a paste.
- Pasting also leaves out what SongSelect puts below the lyrics (the authors, CCLI numbers and copyright) and repeats like (2x) at the end of a line. A repeat isn't written out, and a title above the lyrics stays, since it looks like any other line.
- Dutch without labels, or with a label the English doesn't have, gets the labels and empty lines of the English as soon as it has as many lines, after a paste or while typing. With another number of lines nothing moves, because one missing line would shift everything after it; the message then gives the difference. Ctrl+Z removes the labels, and they stay away until the next paste. Labels that are right always decide.
- One message below the field says what doesn't fit, like "VERSE 2: 1 line short", and how many more there are. A click goes to that place. It follows what is typed in both the Dutch and the English. Labels without a number are counted. A section without lyrics can be left out.
- Empty lines and chords in the Dutch don't count. "Save" takes the empty lines, so the slide breaks, and the order of the sections from the English in the editor.
- "Save" writes `NL.txt`, also when it doesn't fit yet. Nothing is left out then: lines that are missing count as not translated, and what is too many stays in the file, so the checker says so and no slides are made. The box stays open. Saving makes no slides: the checker then shows that they are out of date.
- It opens at once with what the page already loaded, or else loads only the lyrics and the translation. It never waits for the check of the whole song, which can hit PCO's limit of 100 calls per 20 seconds.
- When someone else changed the file after it was loaded, nothing is saved. When saving fails, for this or any other reason, the text stays in the field, to copy or save again.
- Closing it or going to another page with changes asks first. "Keep editing" is the main button.
- "Download EN-NL.txt" gives the lyrics with the Dutch under each block, as `<song title> (EN-NL).txt`, to import in ProPresenter when the slides can't be used. It shows only when everything fits.
- People who can't edit songs open it from the panel, where they can read and download the translation.

## Song overview on the plan page

- A button left of "Generate ProPresenter Slides" on a service plan shows how much must and should be fixed in the plan's songs, with the same words as on the song page. The check starts when the plan opens, and the button shows how far it is.
- The button opens a list in plan order: each song with its findings, must fix first. The title opens the arrangement in a new tab, where the fixes are. Informative findings are left out, except that a file couldn't be read. Songs with nothing to fix are one line with their number.
- Only the arrangement the plan uses is checked, with the user's own severities. A song that is in the plan twice with the same arrangement is checked once. When the plan uses several arrangements of a song, their names are shown, and what is wrong with the song itself counts once.
- A song without an arrangement chosen, one that can't be loaded, or one with a file that can't be read is named, counts as not checked and never as good.
- "Check again" checks the plan again. This also happens after slides were generated, or after signing in for them, on the plan page.
- "Settings" and "Sign out" are in the list's footer, as in the checker's menu on the song page.
- Everyone who can see the plan can use it; it changes nothing in PCS.

## ProPresenter slides

The extension makes ProPresenter presentations (`.pro` files) from arrangements and attaches them in PCS. It replaces the separate export userscript and its own sign-in.

- ProPresenter downloads the files attached to an arrangement into the service and links the presentation to that song. It names the presentation after the attachment's file name and builds its arrangement from the sequence in PCS. When the attachment is replaced, ProPresenter updates the service with it.
- A "Generate ProPresenter Slides" button next to "Add" on a service plan makes the slides of every song in the plan. A song that is in the plan twice is made once.
- On an arrangement page, the checker's own "Fix" button for the missing or outdated slides finding makes the slides of that arrangement; there is no separate button.
- Only people whose song permission is Editor or Administrator can generate slides, and only they see the Fix button. On the plan page everyone sees the button, and the others are told they can't.
- A song that already has current slides is left alone, and the note names it.
- Songs with errors wait: the other songs get their slides first, then the note names the songs with errors and asks once: "Generate them" or "Skip these".
- The songs are made one at a time, each from the song as PCO has it at that moment, so a fix saved from the panel meanwhile is never overwritten with slides from older lyrics. A song that can't be made is named in the note ("Couldn't generate slides for") and doesn't stop the others.
- The slides have one group for each label in the lyrics, with the group name spelled as in the sequence, so ProPresenter matches the sequence to the groups. Every block of lyrics is one slide. A label with no lyrics under it gets an empty slide.
- The slides are made from the selected arrangement's lyrics and sequence. The song's title, author, copyright and CCLI number go in the presentation's copyright details.
- Lyrics without labels, with a label twice, or with lines before the first label, give no slides, because only a person can sort those out. The label rules already report this.
- The file is named exactly `<song title>.pro`. Only characters Windows or a Mac can't store in a file name become `-`.
- The slides are up to date when they are made from the song as it is now. _(should)_ The file's UUID is a fingerprint of the title, author, copyright, CCLI number, arrangement name, group names, lyrics and slide style, so the checker can tell from the attached file alone. Another order in the sequence needs no new slides, because ProPresenter takes the order from PCS. When several `.pro` files are attached, the newest counts. When it can't be downloaded, the slides aren't judged, and the panel says so. The fix, "Fix" in the panel, generates the slides again.
- A new file is attached first, and only then are the arrangement's older generated `.pro` files deleted, so an arrangement is never without slides. PCO overwrites an attachment with the same name and keeps its id, so then there is nothing to delete.
- A `.pro` file someone attached by hand is never replaced or deleted, also not when the slides would get the same file name: then none are made, and the extension says why. The UUID of every generated file starts the same way, so the extension knows its own. When the newest `.pro` is one made by hand, the checker only notes it, and the plan button leaves that song alone and names it.
- A song in the plan without an arrangement chosen is named in the note.
- ProPresenter keeps the old version of a presentation in its library as "<song title>-1" when it gets a new one. Operators delete these now and then.
- The song check emails also check each song in the plan itself: a key is chosen, and the plan has no sequence of its own that differs from the arrangement's. _(should)_ Capitals and hyphens in the labels don't count. These are fixed in the plan, so the email links to the plan. The Monday overview only counts a song's other findings, but names these.
- The song check emails keep the slides out of the worship leader's emails and out of the per-song lists. The Monday overview has one line per plan, with the number of songs whose slides are missing or out of date, and points to the "Generate ProPresenter Slides" button. When only slides are left to do, its subject says so instead of "All songs ready".
- Every slide has the same style: bold text at the top left, in white. Slides without a translation use only the upper text box. The groups have no colour in the file, so they get the ones set up in ProPresenter. The style comes from a bilingual song saved on the presenter computer, without its background image, because the file only points to that image in the computer's own media folder.
- An English song's slides show the Dutch translation (`NL.txt`) under the English: each block of the lyrics and its Dutch block share one slide, the English in the upper text box and the Dutch in the lower one. The Dutch is beige and in italics. Without a translation the slides have the English lyrics only.
- When the translation can't be read, doesn't match the lyrics or isn't finished, no slides are made, so they never replace good bilingual slides. The translation rules say why.

## Sequence rules

- Every item in the sequence exists as a label in the lyrics, and every label is used in the sequence. _(must)_
- If the lead sheet has an intro, instrumental or outro, it is in both the lyrics and the sequence. Only a person can read the lead sheet, so the panel shows a hint when the lyrics have no intro, instrumental or outro.

## Lyrics rules

The lyrics are not empty. _(must)_

**Labels**

- Labels come from the labels PCS uses in its sequence editor, with or without a number: VERSE, PRECHORUS, CHORUS, POST-CHORUS, BRIDGE, BREAKDOWN, INTRO, INSTRUMENTAL, INTERLUDE, TURNAROUND, VAMP, TAG, OUTRO, ENDING. _(must)_
- A song without any labels is an error. _(must)_ Only a person knows how the song is built.
- The "Fix labels" button runs, in this order:
  1. Translate Dutch labels to English (Couplet → VERSE, Refrein → CHORUS, …).
  2. Make labels uppercase.
  3. Number repeated labels (VERSE 1, VERSE 2, …).
  4. Drop the number when a section occurs once (VERSE 1 → VERSE). The panel then points to the sequence item that has to change. The fix renames that sequence item too, in the editor as well, when the rename is clear (a label split into VERSE 1 and VERSE 2 isn't).
- Two sections with identical lyrics under different labels are highlighted, not merged.
- The lyrics start right under their label, with no empty line between. _(should, fix)_ That keeps the lyrics compact.
- A label with an empty line and no lyrics under it (an intro, instrumental or outro) is an intentional empty slide. That is never "fixed".

**Layout**

A block is the lines between two empty lines, not counting the label. In ProPresenter each block becomes one slide, and it still belongs to the section above it.

- A block has at most 4 lines for Dutch songs and 2 for other languages (Taal Engels or Overig), because ProPresenter shows the translation underneath. _(must)_ Splitting is done by hand, since it depends on how the song is sung.
- A line has at most 44 characters. _(should)_ In a block that already has the maximum number of lines this is a rule of its own, a _must_, because ProPresenter then wraps the line and the last line falls off the slide.
- Trailing spaces are removed. _(fix)_
- Several empty lines in a row become one. _(fix)_
- Curly quotes, tabs, non-breaking spaces and emoji are replaced with plain characters. _(fix)_
- A dash with a space on both sides, like "hal - le - lu - ja", is highlighted, because it is often a word split for singing. _(should)_ A person fixes it, since a dash can also belong between two words. A hyphen inside a word ("ever-living") is fine.
- Repeats like `(x2)` and `2x` are removed. _(must, fix)_ The sequence does the repeating.
- Instructions like `(To Chorus)`, `(Naar Outro)` and `(Repeat)` are removed. _(must, fix)_ Only the name of a section, in English or Dutch, may follow "to" or "naar", so lyrics are never touched.

**Capitals**

Capitals are the hardest thing to get right automatically, so most of this only highlights.

- God, Heer, Heere, Jezus, Christus and Heilige Geest are written exactly like that: with a capital, and never in all capitals like "HEER". _(must, fix)_
- Pronouns that may refer to God are highlighted for a person to check: hij, hem, zijn, zijns, u, uw, uws, gij, and He, His, You, Your, Lord in English songs. Not jij and jou: our songs address God as "U".
- Other names and titles for God (Rots, Vader, Koning, Lam, …) are highlighted the same way. Here, Heren and Heeren only in Dutch songs, because "here" is also an English word.
- A line that starts with a capital in the middle of a sentence is highlighted.

**Chords** (only when a song has chords; most of ours don't)

- A line with only chords gets brackets: `C G Am` → `[C] [G] [Am]`. _(fix)_
- An intro, instrumental or outro has chords. It may have lyrics too.
- In canons, `(1) -` becomes `(1) .`. _(fix)_

## Automatic fixes (dry run)

The song check emails' script works out which fixes it could make without a person, for the songs planned in the next two weeks. For now it only emails the developer what would change, every Monday; it changes nothing in PCS.

- Only these fixes: the copyright text, special characters, trailing spaces, several empty lines in a row, the canon dash and the names of God.
- Never: labels (the sequence and `NL.txt` use them too), repeats and instructions (the sequence may need them), chord brackets, an empty line under a label, the arrangement name, Controle and slides.
- A song waits when its arrangement was edited in the last 24 hours, because the editor may still be open. Less than 3 days before the service nothing changes, because the slides would have to be made again.

## Settings

Not every church has De Fontein's rules, so everyone can choose how serious each rule is.

- The settings page lists every rule, one group at a time: must fix, should fix, informative or none. The severities in this document are the defaults.
- A rule set to none isn't checked, and doesn't count as passed either.
- The choices count everywhere in the extension: the panel, the marks in the lyrics, the fix buttons, which songs wait for slides, and whether Controle may be "Done". Missing or outdated slides never hold back making them.
- They are saved in the browser, for one person. The browser may sync them to that person's other devices. Only choices that differ from the default are saved.
- The page opens from "Settings" in the panel and from the browser's own extension menu. Open songs follow a change without a reload.
- When the settings can't be loaded, the defaults count, and the panel and the note after generating slides say so.
- The song check emails always use the defaults.
- Findings that only say what the checker did, like "NL.txt not checked", aren't on the page.

These differ between churches too, but have no setting yet and use De Fontein's values:

- maximum lines per block, for Dutch and for other languages
- maximum characters per line
- the list of allowed labels
- which Bundel maps to which arrangement name
- the names and titles for God that get highlighted
