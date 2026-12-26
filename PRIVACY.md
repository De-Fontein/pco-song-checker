# Privacy policy

PCO Song Checker checks songs in Planning Center Services. It does not collect, sell or share any data. Nothing it reads ever reaches the developer or anyone else.

## What the extension reads

When you open a song in Planning Center Services, the extension reads that song from the Planning Center API with your own account: the song, its arrangements (with lyrics and chords), keys, file names, tags and tag groups. It also reads your song permission (for example Editor or Viewer), to know whether to show fix buttons. It uses this only to run the checks and show the result on the page. It doesn't keep the song data after the page closes.

When you open a service plan, it reads the plan's list of items, and then each song in it in the same way, with the arrangement the plan uses. It also opens the translation (NL.txt) and the ProPresenter file attached to an arrangement, to check them.

It reads the address of the Planning Center page you're on, to know which song or plan to check. It doesn't read other websites.

## What the extension changes

Only when you click a fix button, the extension saves that one fix to Planning Center with your own account: the song's copyright, the arrangement's name, lyrics and chords or sequence, or its Controle tag. When you click "Save" on the translation screen, it saves the translation as a file (NL.txt) on that arrangement. It changes nothing on its own.

## What the extension stores

After you sign in with Planning Center, the extension stores your sign-in tokens in your browser's extension storage, so you don't have to sign in on every page. They never leave your browser except to go to Planning Center.

When you change a rule on the settings page, the extension stores that choice (the rule and how serious you made it) in your browser's synced extension storage. If you have sync on in your browser, the browser copies it to your own other devices through your browser account. The developer can't see it.

Nothing else is stored. To delete the tokens and your choices, remove the extension.

## Where data goes

The extension only talks to Planning Center (`api.planningcenteronline.com`, and `upload.planningcenteronline.com` for the ProPresenter slides you generate and the translations you save), to sign you in, to read songs and to save the fixes you click and the translations you write. Your browser itself may sync your settings, as described above. There is no server of the developer, no analytics and no tracking.

## Contact

Questions or problems: https://github.com/De-Fontein/pco-song-checker/issues
