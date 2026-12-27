import type { Song } from "../types.ts";

// A real PCS song in the public domain (John Newton, John P. Rees, Edwin O. Excell), as the API returned it on 2026-12-07.
export const amazingGrace: Song = {
  id: "28193510",
  title: "Amazing Grace",
  ccliNumber: 22025,
  author: "John P. Rees, Edwin Othello Excell, and John Newton",
  copyright: " Public Domain, Words: Public Domain, and Music: Public Domain",
  bundel: "Overig",
  taal: "Engels",
  arrangementNames: ["Alan Jackson"],
  arrangements: [
    {
      id: "32878899",
      name: "Alan Jackson",
      bpm: 67,
      meter: "4/4",
      sequence: [
        "Intro",
        "Verse 1",
        "Verse 2",
        "Instrumental",
        "Verse 3",
        "Verse 4",
      ],
      chordChart:
        "INTRO\r\n\r\nVERSE 1\r\nAmazing grace how sweet the sound\r\nThat saved a wretch like me\r\nI once was lost but now am found\r\nWas blind but now I see\r\n\r\nVERSE 2\r\n'Twas grace that taught my heart to fear\r\nAnd grace my fears relieved\r\nHow precious did that grace appear\r\nThe hour I first believed\r\n\r\nINSTRUMENTAL\r\n\r\nVERSE 3\r\nThe Lord has promised good to me\r\nHis Word my hope secures\r\nHe will my shield and portion be\r\nAs long as life endures\r\n\r\nVERSE 4\r\nWhen we've been there ten thousand years\r\nBright shining as the sun\r\nWe've no less days to sing God's praise\r\nThan when we first begun",
      chordChartKey: "G",
      lyrics:
        "INTRO\r\n\r\nVERSE 1\r\nAmazing grace how sweet the sound\r\nThat saved a wretch like me\r\nI once was lost but now am found\r\nWas blind but now I see\r\n\r\nVERSE 2\r\n'Twas grace that taught my heart to fear\r\nAnd grace my fears relieved\r\nHow precious did that grace appear\r\nThe hour I first believed\r\n\r\nINSTRUMENTAL\r\n\r\nVERSE 3\r\nThe Lord has promised good to me\r\nHis Word my hope secures\r\nHe will my shield and portion be\r\nAs long as life endures\r\n\r\nVERSE 4\r\nWhen we've been there ten thousand years\r\nBright shining as the sun\r\nWe've no less days to sing God's praise\r\nThan when we first begun",
      controle: "To Do",
      updatedAt: "2026-12-01T10:00:00Z",
      keys: [
        {
          name: "Default",
          startingKey: "G",
          startingMinor: false,
          attachments: [
            {
              filename: "Amazing_Grace-G-lead.pdf",
              pcoType: "AttachmentS3",
              contentType: "application/pdf",
            },
            {
              filename: "Amazing_Grace-G-vocal.pdf",
              pcoType: "AttachmentS3",
              contentType: "application/pdf",
            },
          ],
        },
        {
          name: null,
          startingKey: "D",
          startingMinor: false,
          attachments: [],
        },
      ],
      attachments: [
        {
          filename: "Amazing Grace - lyrics.pdf",
          pcoType: "AttachmentChart::Lyric",
          contentType: null,
        },
        {
          filename:
            "YouTube: Alan Jackson - Amazing Grace (Official Music Video)",
          pcoType: "AttachmentYoutube",
          contentType: "application/octet-stream",
        },
        {
          filename: "NL.txt",
          pcoType: "AttachmentS3",
          contentType: "text/plain",
        },
        {
          filename: "Spotify",
          pcoType: "AttachmentSpotify",
          contentType: "application/octet-stream",
        },
      ],
      language: null,
      // Placeholder Dutch: the song had another file when the fixture was saved.
      translation: {
        text: "INTRO\r\n\r\nVERSE 1\r\nNederlands 1\r\nNederlands 2\r\nNederlands 3\r\nNederlands 4\r\n\r\nVERSE 2\r\nNederlands 1\r\nNederlands 2\r\nNederlands 3\r\nNederlands 4\r\n\r\nINSTRUMENTAL\r\n\r\nVERSE 3\r\nNederlands 1\r\nNederlands 2\r\nNederlands 3\r\nNederlands 4\r\n\r\nVERSE 4\r\nNederlands 1\r\nNederlands 2\r\nNederlands 3\r\nNederlands 4\r\n",
      },
      slides: null,
    },
  ],
};
