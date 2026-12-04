export const AUTO_ROTATION_TURNS = 2;
export const PRESENTATION_IDLE_DELAY_MS = 10_000;
export const ROTATION_SPEED = { min: 0.25, max: 3, step: 0.05, default: 1, base: 5 };
export const normalizeRotationSpeed = value => Math.min(
  ROTATION_SPEED.max,
  Math.max(ROTATION_SPEED.min, Number(value) || ROTATION_SPEED.default)
);

// Wiedergabemodi: "presentation" wechselt Fläche, Material und Hintergrund, "spin" dreht nur die aktuelle Fläche,
// "drone" fliegt die Kamera ruhig um die taumelnde Fläche.
// Ein Klick auf den laufenden Modus stoppt ihn, ein Klick auf den anderen wechselt direkt dorthin.
export const nextPlayMode = (current, requested) => current === requested ? null : requested;

// Zoomen stört keine Drehung und pausiert daher nicht: weder Mausrad noch Zwei-Finger-Gesten auf der Fläche.
// Eine Berührung der Fläche zählt deshalb erst, wenn genau ein Finger zieht (touchCount = aktive Finger).
// Bild- und Videoexport sollen den Playmodus ebenfalls nicht pausieren, sonst nimmt das Video zunächst ein
// Standbild auf.
export const isPresentationInteraction = (event, touchCount = 0) => {
  if (event.type === "wheel" || event.target?.closest?.(".export-control")) return false;
  if (event.pointerType === "touch" && event.target?.closest?.("#surface"))
    return event.type === "pointermove" && touchCount === 1;
  return event.type !== "pointermove" || event.buttons !== 0;
};

export const createInteractionPause = ({
  delay = PRESENTATION_IDLE_DELAY_MS,
  onPause,
  onResume,
  setTimer = setTimeout,
  clearTimer = clearTimeout
}) => {
  let playing = false;
  let paused = false;
  let resumeTimer = null;

  const cancelResume = () => {
    if (resumeTimer !== null) clearTimer(resumeTimer);
    resumeTimer = null;
  };
  const setPlaying = enabled => {
    playing = enabled;
    if (enabled) return;
    cancelResume();
    paused = false;
  };
  const noteActivity = () => {
    if (!playing) return;
    if (!paused) {
      paused = true;
      onPause();
    }
    cancelResume();
    resumeTimer = setTimer(() => {
      resumeTimer = null;
      if (!playing) return;
      paused = false;
      onResume();
    }, delay);
  };

  return { noteActivity, setPlaying };
};

export const nextPresentationIndices = ({
  surfaceIndex,
  surfaceCount,
  backgroundIndex,
  backgroundCount,
  materialIndex,
  materialCount
}) => {
  const completesSurfaceLoop = surfaceIndex === surfaceCount - 1;
  return {
    surfaceIndex: surfaceIndex < 0 ? 0 : (surfaceIndex + 1) % surfaceCount,
    backgroundIndex: completesSurfaceLoop ? (backgroundIndex + 1) % backgroundCount : backgroundIndex,
    materialIndex: completesSurfaceLoop ? (materialIndex + 1) % materialCount : materialIndex,
    themeChanged: completesSurfaceLoop
  };
};

// Drohnenflug: Summen langsamer Sinusschwingungen mit inkommensurablen Frequenzen wirken zufällig, bleiben aber
// glatt und periodisch nie gleich. seed (0..1) variiert den Flug bei jedem Start. Die Zeit ist schon mit dem
// Geschwindigkeitsfaktor skaliert. Geliefert werden Kamera-Kugelkoordinaten relativ zum Start und die
// Winkelgeschwindigkeit, mit der die Fläche um eine wandernde Achse taumelt.
const wave = (time, seed, [a, b], phase) => {
  const offset = 2 * Math.PI * seed * phase;
  return 0.65 * Math.sin(time * a + offset) + 0.35 * Math.sin(time * b + 1.9 * offset + 1);
};
export const DRONE_FLIGHT = { minPolar: 0.3, azimuthRate: 0.2, tumbleRate: 0.22 };
export const droneFlightPose = (time, seed = 0) => ({
  azimuth: DRONE_FLIGHT.azimuthRate * time + 0.7 * wave(time, seed, [0.061, 0.143], 0.11),
  polar: 0.55 * wave(time, seed, [0.083, 0.197], 0.53),
  zoom: 0.28 * wave(time, seed, [0.071, 0.167], 0.79),
  tumble: [0.29, 0.61, 0.97].map((phase, index) =>
    DRONE_FLIGHT.tumbleRate * wave(time, seed, [0.047 + 0.019 * index, 0.113 + 0.031 * index], phase))
});
