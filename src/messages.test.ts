import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { defaultSeverity, notices } from "./rules/severity.ts";

const messages = JSON.parse(readFileSync("_locales/en/messages.json", "utf8"));
const rules = new Set<string>(
  readdirSync("src/rules")
    // severity.ts lists the rules itself, so a rule that no longer exists would never be missed.
    .filter(
      (f) =>
        f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "severity.ts",
    )
    .flatMap(
      (f) =>
        readFileSync(`src/rules/${f}`, "utf8").match(/\brule[A-Z]\w+/g) ?? [],
    ),
);

test("every rule has a sentence and a short title", () => {
  assert.ok(rules.size > 30, "rules found");
  for (const rule of rules) {
    assert.ok(messages[rule]?.message, `${rule} has no message`);
    assert.ok(messages[`${rule}Title`]?.message, `${rule} has no Title`);
  }
});

test("every rule is on the settings page or is a notice", () => {
  assert.deepEqual(
    [...rules].sort(),
    [...Object.keys(defaultSeverity), ...notices].sort(),
  );
});

// Reads the source as text, which Stryker rewrites, so stryker.config.json leaves this file out.
test("every message the mailer uses exists", () => {
  const source = readdirSync("src/mail")
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => readFileSync(`src/mail/${f}`, "utf8"))
    .join("\n");
  const used = [...source.matchAll(/\bt\("(\w+)"/g)].map((m) => m[1]!);
  const counted = [...source.matchAll(/\btn\("(\w+)"/g)].flatMap((m) => [
    `${m[1]}One`,
    `${m[1]}Many`,
  ]);
  assert.ok(used.length > 20, "messages found");
  for (const name of [...used, ...counted]) {
    assert.ok(messages[name]?.message, `${name} is missing`);
  }
});

// The emails are in English only, so their texts have no Dutch version.
test("every text of the extension has a Dutch version with the same placeholders", () => {
  const dutch = JSON.parse(readFileSync("_locales/nl/messages.json", "utf8"));
  const shown = Object.keys(messages).filter((k) => !k.startsWith("mail"));
  assert.deepEqual(Object.keys(dutch), shown);
  const placeholdersIn = (text: string) => text.match(/\$[A-Z]+\$/g) ?? [];
  for (const name of shown) {
    assert.ok(dutch[name].message, `${name} is empty`);
    assert.deepEqual(
      dutch[name].placeholders,
      messages[name].placeholders,
      name,
    );
    assert.deepEqual(
      placeholdersIn(dutch[name].message),
      placeholdersIn(messages[name].message),
      name,
    );
  }
});
