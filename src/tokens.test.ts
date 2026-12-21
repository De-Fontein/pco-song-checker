import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { tokenNames } from "./tokens.ts";

// A misspelt variable fails silently in the browser: the property just falls back to its initial value.
test("every --pcsc-* variable the UI reads is a token", () => {
  const known = new Set(tokenNames);
  const files = ["src", "src/icons"].flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => /\.(css|svg)$|(?<!\.test)\.ts$/.test(f))
      .map((f) => `${dir}/${f}`),
  );
  const used = files.flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/var\(--pcsc-([\w-]+)\)/g)].map(
      (m) => [f, m[1]!] as const,
    ),
  );
  assert.ok(used.length > 50, "variables found");
  for (const [file, name] of used) {
    assert.ok(
      known.has(name),
      `${file} reads --pcsc-${name}, which is no token`,
    );
  }
});
