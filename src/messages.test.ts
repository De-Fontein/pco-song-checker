import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const messages = JSON.parse(readFileSync("_locales/en/messages.json", "utf8"));
const rules = new Set<string>(
  readdirSync("src/rules")
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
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
