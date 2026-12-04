import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_ROTATION_TURNS,
  PRESENTATION_IDLE_DELAY_MS,
  ROTATION_SPEED,
  createInteractionPause,
  isPresentationInteraction,
  nextPlayMode,
  nextPresentationIndices,
  droneFlightPose,
  DRONE_FLIGHT,
  normalizeRotationSpeed
} from "../presentation.js";

const step = surfaceIndex => nextPresentationIndices({
  surfaceIndex,
  surfaceCount: 4,
  backgroundIndex: 2,
  backgroundCount: 5,
  materialIndex: 3,
  materialCount: 6
});

describe("nextPlayMode", () => {
  it("startet den gewählten Modus", () => assert.equal(nextPlayMode(null, "spin"), "spin"));
  it("stoppt den laufenden Modus", () => assert.equal(nextPlayMode("presentation", "presentation"), null));
  it("wechselt direkt zwischen Präsentation und Drehen", () => {
    assert.equal(nextPlayMode("presentation", "spin"), "spin");
    assert.equal(nextPlayMode("spin", "presentation"), "presentation");
  });
});

describe("Präsentationsschleife", () => {
  it("zeigt jede Fläche zwei Umdrehungen lang", () => assert.equal(AUTO_ROTATION_TURNS, 2));

  it("normalisiert die Drehgeschwindigkeit", () => {
    assert.equal(normalizeRotationSpeed(undefined), ROTATION_SPEED.default);
    assert.equal(normalizeRotationSpeed(0), ROTATION_SPEED.default);
    assert.equal(normalizeRotationSpeed(0.1), ROTATION_SPEED.min);
    assert.equal(normalizeRotationSpeed(4), ROTATION_SPEED.max);
    assert.equal(normalizeRotationSpeed(1.5), 1.5);
  });

  it("wertet bloße Mausbewegungen nicht als Interaktion", () => {
    assert.equal(isPresentationInteraction({ type: "pointermove", buttons: 0 }), false);
    assert.equal(isPresentationInteraction({ type: "pointermove", buttons: 1 }), true);
    assert.equal(isPresentationInteraction({ type: "pointerdown", buttons: 1 }), true);
  });

  it("pausiert nicht beim Zoomen mit dem Mausrad", () =>
    assert.equal(isPresentationInteraction({ type: "wheel" }), false));

  it("pausiert auf der Fläche nur beim Ziehen mit einem Finger, nicht beim Pinch-Zoom", () => {
    const surface = { closest: selector => selector === "#surface" ? {} : null };
    const touch = (type, touchCount) => isPresentationInteraction({ type, pointerType: "touch", buttons: 1, target: surface }, touchCount);
    assert.equal(touch("pointerdown", 1), false);
    assert.equal(touch("pointermove", 1), true);
    assert.equal(touch("pointermove", 2), false);
    const button = { closest: () => null };
    assert.equal(isPresentationInteraction({ type: "pointerdown", pointerType: "touch", buttons: 1, target: button }, 1), true);
  });

  it("pausiert nicht bei Bedienung von Bild- und Videoexport", () => {
    const target = isExport => ({ closest: selector => isExport && selector === ".export-control" ? {} : null });
    assert.equal(isPresentationInteraction({ type: "pointerdown", buttons: 1, target: target(true) }), false);
    assert.equal(isPresentationInteraction({ type: "keydown", target: target(true) }), false);
    assert.equal(isPresentationInteraction({ type: "pointerdown", buttons: 1, target: target(false) }), true);
  });

  it("wechselt zunächst nur zur nächsten Fläche", () => assert.deepEqual(step(1), {
    surfaceIndex: 2,
    backgroundIndex: 2,
    materialIndex: 3,
    themeChanged: false
  }));

  it("wechselt nach der letzten Fläche Hintergrund und Material", () => assert.deepEqual(step(3), {
    surfaceIndex: 0,
    backgroundIndex: 3,
    materialIndex: 4,
    themeChanged: true
  }));

  it("beginnt von einer Zusatzfläche aus bei der ersten Loop-Fläche", () => assert.deepEqual(step(-1), {
    surfaceIndex: 0,
    backgroundIndex: 2,
    materialIndex: 3,
    themeChanged: false
  }));

  it("pausiert bei Eingaben und setzt nach 10 Sekunden Inaktivität fort", () => {
    const events = [];
    const timers = new Map();
    let nextTimer = 0;
    const pause = createInteractionPause({
      onPause: () => events.push("pause"),
      onResume: () => events.push("resume"),
      setTimer: (callback, delay) => {
        const id = ++nextTimer;
        timers.set(id, { callback, delay });
        return id;
      },
      clearTimer: id => timers.delete(id)
    });

    pause.setPlaying(true);
    pause.noteActivity();
    pause.noteActivity();

    assert.deepEqual(events, ["pause"]);
    assert.equal(timers.size, 1);
    const [{ callback, delay }] = timers.values();
    assert.equal(delay, PRESENTATION_IDLE_DELAY_MS);
    callback();
    assert.deepEqual(events, ["pause", "resume"]);
  });

  it("setzt eine bewusst gestoppte Präsentation nicht wieder fort", () => {
    const events = [];
    let resume;
    const pause = createInteractionPause({
      onPause: () => events.push("pause"),
      onResume: () => events.push("resume"),
      setTimer: callback => { resume = callback; return 1; },
      clearTimer: () => {}
    });

    pause.setPlaying(true);
    pause.noteActivity();
    pause.setPlaying(false);
    resume();

    assert.deepEqual(events, ["pause"]);
  });
});

describe("droneFlightPose", () => {
  const poses = seed => Array.from({ length: 3001 }, (_, index) => droneFlightPose(index * 0.2, seed));
  it("umkreist die Fläche stetig, ohne die Richtung umzukehren", () => {
    const flight = poses(0.4);
    assert.ok(flight.every((pose, index) => index === 0 || pose.azimuth > flight[index - 1].azimuth));
    assert.ok(flight.at(-1).azimuth > 2 * Math.PI * 10);
  });
  it("bleibt ruhig: begrenzte Höhen-, Zoom- und Taumelausschläge", () => {
    poses(0.8).forEach(pose => {
      assert.ok(Math.abs(pose.polar) <= 0.55 && Math.abs(pose.zoom) <= 0.28);
      assert.ok(Math.hypot(...pose.tumble) <= DRONE_FLIGHT.tumbleRate * Math.sqrt(3));
    });
  });
  it("ändert sich zwischen kurzen Zeitschritten nur wenig", () => {
    const flight = Array.from({ length: 600 }, (_, index) => droneFlightPose(index / 60, 0.2));
    flight.slice(1).forEach((pose, index) => {
      assert.ok(Math.abs(pose.azimuth - flight[index].azimuth) < 0.01);
      assert.ok(Math.abs(pose.polar - flight[index].polar) < 0.01);
    });
  });
  it("fliegt mit anderem seed eine andere Route", () =>
    assert.notDeepEqual(droneFlightPose(30, 0.1), droneFlightPose(30, 0.7)));
});
