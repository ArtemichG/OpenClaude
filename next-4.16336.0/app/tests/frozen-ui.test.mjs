import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, globSync } from "node:fs";
import { dirname, resolve } from "node:path";

test("frozen UI has all declared files and local stylesheet dependencies", () => {
  const manifest = JSON.parse(readFileSync("public/ui-provenance.json", "utf8"));
  for (const {output} of manifest.files) assert.ok(existsSync(output), output);
  for (const [,url] of readFileSync("index.html", "utf8").matchAll(/href="(\/assets\/[^"]+)"/g))
    assert.ok(existsSync("public" + url), url);
  for (const sheet of globSync("public/assets/**/*.css")) {
    for (const [,url] of readFileSync(sheet, "utf8").matchAll(/url\(["']?([^"')\s]+)/g)) {
      if (/^(data:|#|https?:)/.test(url)) continue;
      const path = url.split(/[?#]/)[0];
      const file = path.startsWith("/") ? "public" + path : resolve(dirname(sheet), path);
      assert.ok(existsSync(file), sheet + " -> " + url);
    }
  }
});
