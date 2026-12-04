import { it } from "node:test";
import assert from "node:assert/strict";
import { surfaces } from "../math.js";
import { isSavedView, readSharedView, shareUrl, suggestViewName } from "../saved-views.js";
import { BACKGROUND_IDS } from "../backgrounds.js";

const snapshot = surface => ({
  version: 1, name: "Versuch #2 – Grün & Gold", surface: surface.name,
  parameters: Object.fromEntries(Object.entries(surface.parameters || {}).map(([key, spec]) => [key, spec.value])),
  domain: { uRange: surface.uRange, vRange: surface.vRange },
  position: { x: 0.1, y: 0, z: -0.2 },
  view: { camera: [2, -3, 1], target: [0, 0, 0], orientation: [0, 1, 0, 0] },
  materialMode: "gold", background: "aurora", hammerFactor: 0.75
});

it("liefert für jeden Hintergrund auch nach vielen Varianten einen freien Namen", () => {
  for (const background of BACKGROUND_IDS) {
    const taken = new Set();
    for (let i = 0; i < 20; i++) {
      const name = suggestViewName({ background, materialMode: "gold" }, taken);
      assert.ok(name.trim() && name.length <= 80 && !taken.has(name));
      taken.add(name);
    }
  }
});

it("behält Vorschaubilder im Browser und überträgt im Link nur den Flächenstand", () => {
  const entry = snapshot(surfaces[0]);
  const url = shareUrl({ ...entry, preview: "data:image/webp;base64,abc" }, "https://example.net/");
  assert.deepEqual(readSharedView(new URL(url).hash), entry);
});

it("überträgt jede Fläche samt Parametern, Objektdrehung und Unicode-Namen", () => {
  for (const surface of surfaces) {
    const entry = snapshot(surface);
    const url = new URL(shareUrl(entry, "https://example.net/app/?tv=1#alt"));
    assert.equal(url.pathname, "/app/");
    assert.equal(url.search, "");
    assert.deepEqual(readSharedView(url.hash), entry);
  }
});

it("erzeugt aus der lokalen Vorschau und der APK einen öffentlichen Link", () => {
  for (const href of ["http://localhost:5500/index.html", "https://appassets.androidplatform.net/index.html"]) {
    const url = new URL(shareUrl(snapshot(surfaces[0]), href));
    assert.equal(url.origin, "https://eb58.github.io");
    assert.equal(url.pathname, "/Non-Orientable-Minimal-Surfaces/");
  }
});

it("erkennt unvollständige, fremde und beschädigte Ansichten vor dem Laden", () => {
  const entry = snapshot(surfaces.find(item => item.name === "S41-Mix"));
  assert.equal(isSavedView({ ...entry, parameters: { m: 7 } }), false);
  assert.equal(isSavedView({ ...entry, version: 2 }), false);
  assert.equal(isSavedView({ ...entry, view: { ...entry.view, orientation: [0, 0, 0, 0] } }), false);
  assert.throws(() => readSharedView("#view=%"));
  assert.equal(readSharedView("#anderes"), null);
});
