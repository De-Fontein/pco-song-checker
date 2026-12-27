# Contributing

Thanks for helping out! This extension checks songs in Planning Center Services against De Fontein's song rules. The rules themselves are in [REQUIREMENTS.md](REQUIREMENTS.md).

## Build it

You need Node.js 26. Then:

```sh
npm ci
npm run build
```

This puts the extension in `dist/chrome` and `dist/firefox`. The Firefox build is exactly the add-on on addons.mozilla.org.

## Try it in your browser

- **Chrome:** open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick `dist/chrome`.
- **Firefox:** open `about:debugging`, go to "This Firefox", click "Load Temporary Add-on" and pick `dist/firefox/manifest.json`.

After a new build, click the reload button on the extension and refresh the PCS tab. You can sign in to Planning Center as usual: your own build has the same extension ID as the store version.

## Before you open a pull request

```sh
npm run format
npm run lint
npm run typecheck
npm test
```

CI runs the same checks. `npm run lint -- --fix` fixes most lint errors for you.

A few things to keep in mind:

- Every rule lives in `src/rules/` and has a test. That folder doesn't use browser APIs, so the rules can run outside the extension too.
- All text the user sees goes in `_locales/en/messages.json`, and in Dutch in `_locales/nl/messages.json`. Only the `mail…` texts have no Dutch version. Use the words listed under "Words" in REQUIREMENTS.md.
- Try your change in both Firefox and Chrome.

## Song check emails

`src/mail/` is a Google Apps Script that checks the songs of every plan in the next two weeks with the same rules. It emails the worship leader 14 days ahead (7 when no songs were planned yet), reminds them 2 days ahead, and sends an overview every Monday. The ProPresenter slides are not in the leader's emails or the per-song lists; the overview has one line per plan with the number of songs whose slides are missing or out of date. `npm run build` puts it in `dist/mail/`. Its text is in `_locales/en/messages.json`, under the `mail…` keys.

Every Monday, `REPLY_TO` also gets a dry run of the automatic fixes (`src/rules/auto-fixes.ts`): what they would change in the planned songs. The script never writes to Planning Center.

Set it up once:

1. As beheer@kerkdefontein.nl, create an Apps Script project and share it with the developer as editor. Its script ID goes in the GitHub variable `APPS_SCRIPT_ID`.
2. Turn on the Apps Script API at script.google.com/home/usersettings, run `npx @google/clasp login` and put `~/.clasprc.json` in the GitHub secret `CLASPRC_JSON`. A `v*` tag then pushes the script after the `stores` approval. To push it by hand: `CLASPRC_JSON="$(cat ~/.clasprc.json)" APPS_SCRIPT_ID=<id> node scripts/deploy-mail.mjs` after `npm run build`.
3. In the project settings, add the script properties `PCO_CLIENT_ID` and `PCO_CLIENT_SECRET` (a Personal Access Token from api.planningcenteronline.com/oauth/applications), `REPLY_TO`, `OVERVIEW_TO` (comma-separated) and, if the position isn't called "Worship Leader", `LEADER_POSITION`.
4. Run `preview` from the editor: every email goes to `REPLY_TO` and nothing is saved. Then, as beheer@, run `setUp` once to start the daily run at 08:00.
