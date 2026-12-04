import { it } from "node:test";
import assert from "node:assert/strict";
import { surfaces } from "../math.js";
import { isSavedView, readSharedView, shareUrl } from "../saved-views.js";

const snapshot = surface => ({
  version: 1, name: "Versuch #2 – Grün & Gold", surface: surface.name,
  parameters: Object.fromEntries(Object.entries(surface.parameters || {}).map(([key, spec]) => [key, spec.value])),
  domain: { uRange: surface.uRange, vRange: surface.vRange },
  position: { x: 0.1, y: 0, z: -0.2 },
  view: { camera: [2, -3, 1], target: [0, 0, 0], orientation: [0, 1, 0, 0] },
  materialMode: "gold", background: "aurora", hammerFactor: 0.75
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
