import { build } from "rolldown";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
// The Chrome Web Store's public key (not a secret) pins the extension ID everywhere, so the OAuth redirect URL never changes.
const chromePublicKey =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqkTCby+0BJZr5i5iznMo39VUB+AdM1BntgPekq+RdTQc2/gsIBH3XmYR2uDvSmMrM6XyZYq4r5uvB7+jGQvvQZNvisz2vruEokfm+UiPT9U1ggKFmiOyRvMLAxtDwPGwn/q/hbC0S0bX86SWd15shyHy+/uAFNjMoSngvyfIpm3nBGcrRrqmS5m7Ra/7WrLjqM6Jx31jUQvMRR1Uj+L+ONYczSjKedXZl/g2NlgWY+8biTd4d+QolCt6trh5baWnotxeTM8T4TYFjLYnSZNPyc/yizbhoxpQNjsb/ROc7dJc6x96zCqvuowtuIkK9Rk0FX5S9o9paJUhjKNuakIS3QIDAQAB"; // gitleaks:allow
const perBrowser = {
  chrome: {
    background: { service_worker: "background.js" },
    key: chromePublicKey,
  },
  // Permanent once uploaded to addons.mozilla.org; Firefox's OAuth redirect URL derives from it.
  firefox: {
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        id: "pco-song-checker@kerkdefontein.nl",
        data_collection_permissions: { required: ["none"] },
      },
    },
  },
};

for (const browser of ["chrome", "firefox"]) {
  const out = `dist/${browser}`;
  await rm(out, { recursive: true, force: true });
  // One build per script: IIFE output can't share code between entries.
  for (const name of ["content", "background", "settings"]) {
    await build({
      input: `src/${name}.ts`,
      moduleTypes: { ".css": "text", ".svg": "text" },
      // background.ts exports accessToken for its tests only; the browser never reads an export.
      checks: { missingNameOptionForIifeExport: false },
      output: { file: `${out}/${name}.js`, format: "iife" },
    });
  }
  await writeFile(
    `${out}/manifest.json`,
    JSON.stringify({ ...manifest, ...perBrowser[browser], version }, null, 2),
  );
  await cp("_locales", `${out}/_locales`, { recursive: true });
  await cp("src/settings.html", `${out}/settings.html`);
  await cp("icons", `${out}/icons`, {
    recursive: true,
    filter: (f) => !f.endsWith(".svg"),
  });
}

// The mailer for Google Apps Script: one file without modules.
await rm("dist/mail", { recursive: true, force: true });
const mail = await build({
  input: "src/mail/main.ts",
  write: false,
  // Apps Script's parser rejects syntax newer than its V8 runtime runs, such as ||=.
  transform: { target: "es2020" },
  output: { format: "iife", name: "Mailer" },
});
const { code, exports } = mail.output[0];
// The editor's Run menu lists every top-level function, so only main.ts's exports get one.
const entryPoints = exports
  .map((name) => `function ${name}() {\n  return Mailer.${name}();\n}\n`)
  .join("");
const mailCode = `${code}\n${entryPoints}`;
if (/^\s*(export|import)\b/m.test(mailCode)) {
  throw new Error("dist/mail/Code.js still has an import or export");
}
// Google lists these as unavailable in Apps Script's V8 runtime, so the mailer would fail when it runs:
// https://developers.google.com/apps-script/guides/v8-runtime#unavailable_apis
const unavailableInAppsScript = {
  TextEncoder: /\bTextEncoder\b/,
  TextDecoder: /\bTextDecoder\b/,
  ReadableStream: /\bReadableStream\b/,
  WritableStream: /\bWritableStream\b/,
  fetch: /(?<![.\w])fetch\(/,
  FormData: /\bFormData\b/,
  File: /\bnew File\(/,
  Blob: /\bnew Blob\(/,
  URL: /\bnew URL\(|(?<![.\w])URL\./,
  URLSearchParams: /\bURLSearchParams\b/,
  DOMException: /\bDOMException\b/,
  atob: /(?<![.\w])atob\(/,
  btoa: /(?<![.\w])btoa\(/,
  timers: /(?<![.\w])(setTimeout|setInterval|clearTimeout|clearInterval)\b/,
  // Not on Google's list, but Apps Script refused the push of a mailer with `0n` in it: "Unexpected token ILLEGAL".
  "BigInt literals": /\b(0x[\da-f]+|\d+)n\b/i,
};
const unavailable = Object.entries(unavailableInAppsScript)
  .filter(([, pattern]) => pattern.test(mailCode))
  .map(([name]) => name);
if (unavailable.length) {
  throw new Error(
    `dist/mail/Code.js uses what Apps Script lacks: ${unavailable.join(", ")}`,
  );
}
await mkdir("dist/mail", { recursive: true });
await writeFile("dist/mail/Code.js", mailCode);
await cp("src/mail/appsscript.json", "dist/mail/appsscript.json");
