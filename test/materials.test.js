import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MATERIAL_MODES, MATERIAL_MODE_LABELS, adjacentMaterialMode, usesHammer, usesSurfaceLines } from "../materials.js";

describe("MATERIAL_MODE_LABELS", () => {
  it("hat fuer jeden Modus eine Beschriftung", () => {
    MATERIAL_MODES.forEach(mode => assert.equal(typeof MATERIAL_MODE_LABELS[mode], "string"));
  });
});

describe("MATERIAL_MODES", () => {
  it("blendet Farbverlauf und Emaille aus", () => {
    assert.deepEqual(MATERIAL_MODES, ["copper", "gold", "marble", "granite"]);
  });
  it("bietet Granit direkt nach Marmor an", () => {
    assert.equal(adjacentMaterialMode("marble", 1), "granite");
    assert.equal(MATERIAL_MODE_LABELS.granite, "Granit");
  });
});

describe("adjacentMaterialMode", () => {
  it("liefert den naechsten Modus", () => {
    assert.equal(adjacentMaterialMode(MATERIAL_MODES[0], 1), MATERIAL_MODES[1]);
  });
  it("liefert den vorherigen Modus", () => {
    assert.equal(adjacentMaterialMode(MATERIAL_MODES[1], -1), MATERIAL_MODES[0]);
  });
  it("springt am Ende vorwaerts zum Anfang", () => {
    const last = MATERIAL_MODES[MATERIAL_MODES.length - 1];
    assert.equal(adjacentMaterialMode(last, 1), MATERIAL_MODES[0]);
  });
  it("springt am Anfang rueckwaerts zum Ende", () => {
    const last = MATERIAL_MODES[MATERIAL_MODES.length - 1];
    assert.equal(adjacentMaterialMode(MATERIAL_MODES[0], -1), last);
  });
});

describe("usesSurfaceLines", () => {
  it("erzeugt das Liniennetz nur fuer den Farbverlauf", () => {
    MATERIAL_MODES.forEach(mode => assert.equal(usesSurfaceLines(mode), mode === "color"));
  });
});

describe("usesHammer", () => {
  it("dengelt Marmor und Granit nicht, die Metalle schon", () => {
    assert.equal(usesHammer("marble"), false);
    assert.equal(usesHammer("granite"), false);
    assert.equal(usesHammer("copper"), true);
    assert.equal(usesHammer("gold"), true);
  });
});
