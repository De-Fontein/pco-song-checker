import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { t, tn } from "./text.ts";

type Message = {
  message: string;
  placeholders?: Record<string, { content: string }>;
};
const messages: Record<string, Message> = JSON.parse(
  readFileSync("_locales/en/messages.json", "utf8"),
);

test("placeholders are filled by position, case-insensitively", () => {
  assert.equal(t("checkMust", 3), "3 must fix");
  assert.equal(
    t("mailHi", "Sanne"),
    messages.mailHi!.message.replace("$NAME$", "Sanne"),
  );
});

test("values with $ in them are inserted as they are", () => {
  assert.equal(t("mailFixed", "Song $& $1"), "Song $& $1 is fixed. Thanks!");
});

test("counts pick the One or Many message", () => {
  assert.equal(tn("mailDays", 1), "1 day");
  assert.equal(tn("mailDays", 2), "2 days");
});

test("an unknown message fails loudly", () => {
  assert.throws(() => t("mailNoSuchThing"), /mailNoSuchThing/);
});

// Chrome refuses to load the extension when a message uses a placeholder it doesn't define.
test("every $PLACEHOLDER$ in messages.json is defined", () => {
  for (const [name, m] of Object.entries(messages)) {
    for (const [, used] of m.message.matchAll(/\$([A-Za-z_]\w*)\$/g)) {
      const defined = Object.keys(m.placeholders ?? {});
      assert.ok(
        defined.includes(used!.toLowerCase()),
        `${name} uses $${used}$`,
      );
    }
  }
});
