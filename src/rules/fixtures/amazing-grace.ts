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
      lyrics: "VERSE 1\r\nAmazing grace how sweet the sound",
      controle: "To Do",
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
          filename: "Amazing Grace EN-NL.txt",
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
      // The file's text wasn't saved with the fixture: this stand-in has the English lyrics and placeholder Dutch.
      bilingual: {
        filename: "Amazing Grace EN-NL.txt",
        text: [
          "INTRO",
          "\u200E",
          "",
          "\u200E",
          "",
          ...[
            [
              "VERSE 1",
              "Amazing grace how sweet the sound",
              "That saved a wretch like me",
              "I once was lost but now am found",
              "Was blind but now I see",
            ],
            [
              "VERSE 2",
              "'Twas grace that taught my heart to fear",
              "And grace my fears relieved",
              "How precious did that grace appear",
              "The hour I first believed",
            ],
            ["INSTRUMENTAL"],
            [
              "VERSE 3",
              "The Lord has promised good to me",
              "His Word my hope secures",
              "He will my shield and portion be",
              "As long as life endures",
            ],
            [
              "VERSE 4",
              "When we've been there ten thousand years",
              "Bright shining as the sun",
              "We've no less days to sing God's praise",
              "Than when we first begun",
            ],
          ].flatMap(([header, ...english]) =>
            english.length
              ? [
                  header!,
                  ...english,
                  "",
                  ...english.map((_, i) => `Nederlands ${i + 1}`),
                  "",
                ]
              : [header!, "\u200E", "", "\u200E", ""],
          ),
        ].join("\r\n"),
      },
      slides: null,
    },
  ],
};
