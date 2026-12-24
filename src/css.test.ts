import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The hidden attribute is only a browser default (display: none), which any :host display rule overrides, so
// such a host would never hide. These hosts are shown and hidden with it: the lyrics card and the plan page's popovers.
test("hosts toggled with hidden set no display of their own", () => {
  for (const file of ["card.css", "plan-note.css"]) {
    const css = readFileSync(`src/${file}`, "utf8");
    for (const [, body] of css.matchAll(/:host\s*\{([^}]*)\}/g)) {
      assert.doesNotMatch(body!, /\bdisplay\s*:/, `${file} :host sets display`);
    }
  }
});
