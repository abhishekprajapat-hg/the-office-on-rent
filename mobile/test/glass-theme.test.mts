import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPalette, wallFor } from "../src/theme/accents.ts";
import { dark, light } from "../src/theme/tokens.ts";

test("the wallpaper base is the web's color-mix(blue-100 55%, #f4f6fb)", () => {
  assert.equal(wallFor("light", "classic").wallBase, "#e7edfd");
  assert.equal(wallFor("light", "classic").wallBlobs.length, 5);
  assert.equal(wallFor("dark", "classic").wallBlobs.length, 4);
});

test("the wallpaper follows the picked accent, as the web's --blue-* do", () => {
  const emerald = wallFor("light", "emerald");
  assert.notEqual(emerald.wallBase, "#e7edfd");
  assert.equal(emerald.wallBlobs[0].color, "rgba(167, 243, 208, 1)");
});

test("screens are see-through and cards are web glass", () => {
  const p = buildPalette(light, "light");
  assert.equal(p.bg, "transparent");
  assert.equal(p.surface, "rgba(255, 255, 255, 0.52)");
  assert.equal(p.border, "rgba(255, 255, 255, 0.75)");
  assert.equal(buildPalette(dark, "dark").surface, "rgba(22, 28, 48, 0.50)");
});
