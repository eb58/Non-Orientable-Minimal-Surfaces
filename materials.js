// Farbverlauf ("color") und Emaille ("email") sind vorerst ausgeblendet; Beschriftung und Renderer-Material bleiben erhalten.
export const MATERIAL_MODES = ["copper", "gold", /* "color", */ "marble", "granite" /* , "email" */];

export const MATERIAL_MODE_LABELS = {
  copper: "Kupfer",
  color: "Farbverlauf",
  marble: "Marmor",
  granite: "Granit",
  gold: "Gold",
  email: "Emaille"
};

export const adjacentMaterialMode = (mode, offset) => {
  const index = MATERIAL_MODES.indexOf(mode);
  return MATERIAL_MODES[(index + offset + MATERIAL_MODES.length) % MATERIAL_MODES.length];
};

export const usesSurfaceLines = mode => mode === "color";

// Polierter Stein wird nicht gedengelt; der Dengelfaktor gilt nur fuer die uebrigen Materialien.
export const usesHammer = mode => !["marble", "granite"].includes(mode);
