import { surfaces } from "./math.js";
import { createRenderer } from "./renderer.js";
import { createUI } from "./ui.js";
import { MATERIAL_MODES, adjacentMaterialMode } from "./materials.js";
import { BACKGROUND_IDS } from "./backgrounds.js";
import {
  createInteractionPause,
  isPresentationInteraction,
  nextPlayMode,
  nextPresentationIndices,
  normalizeRotationSpeed
} from "./presentation.js";
import { constrainDomain, migrateStorageState, resetDomainState } from "./storage-state.js";
import { createRemoteDisplay } from "./remote-display.js";
import { createViewLibrary } from "./saved-views.js";

const STORAGE_KEY = "minimalSurfaceStateV1";
const STORAGE_VERSION = 3;
const MEEKS_SURFACE_NAME = "S41_3_1 Meeks Möbiusband";
const SURFACE_NAME_ALIASES = {
  "S41_3_1": MEEKS_SURFACE_NAME,
  "Meeks Möbiusband": MEEKS_SURFACE_NAME
};
const domainKey = surface => surface.name;
const loopSurfaces = surfaces.filter(surface => surface.cycle !== false);
const currentSurfaceName = name => SURFACE_NAME_ALIASES[name] || name;
const formatNumber = value => Number(value).toFixed(3);
const defaultDomain = surface => ({
  uRange: [...surface.uRange],
  vRange: [...surface.vRange]
});
const finiteNumberArray = (value, length) => Array.isArray(value)
  && value.length === length
  && value.every(Number.isFinite);
const validDomain = value => finiteNumberArray(value?.uRange, 2) && finiteNumberArray(value?.vRange, 2);
const validParameters = value => value && typeof value === "object" && Object.values(value).every(Number.isFinite);
const validObjectPosition = value => ["x", "y", "z"].every(axis => Number.isFinite(value?.[axis]));
const validSurfaceView = value => finiteNumberArray(value?.camera, 3) && finiteNumberArray(value?.target, 3)
  && (value.orientation === undefined || finiteNumberArray(value.orientation, 4));
const validHammerFactor = value => Number.isFinite(value) && value >= 0 && value <= 2;
const readStorageState = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
};
const mapFromStorage = (value, validValue) => new Map(
  Object.entries(value || {})
    .map(([key, item]) => [currentSurfaceName(key), item])
    .filter(([key, item]) => surfaces.some(surface => domainKey(surface) === key) && validValue(item))
);
const storageState = migrateStorageState(readStorageState(), STORAGE_VERSION);
const activeSurfaceName = currentSurfaceName(storageState.activeSurface);
const storedDomains = mapFromStorage(storageState.domains, validDomain);
const storedHammerFactors = mapFromStorage(storageState.hammerFactors, validHammerFactor);
if (!storedHammerFactors.size
  && validHammerFactor(storageState.hammerFactor)
  && surfaces.some(surface => domainKey(surface) === activeSurfaceName)) {
  storedHammerFactors.set(activeSurfaceName, storageState.hammerFactor);
}
const state = {
  surface: null,
  domains: storedDomains,
  parameters: mapFromStorage(storageState.parameters, validParameters),
  objectPositions: mapFromStorage(storageState.objectPositions, validObjectPosition),
  surfaceViews: mapFromStorage(storageState.surfaceViews, validSurfaceView),
  hammerFactors: storedHammerFactors,
  materialMode: MATERIAL_MODES.includes(storageState.materialMode) ? storageState.materialMode : "copper",
  background: BACKGROUND_IDS.includes(storageState.background) ? storageState.background : "space",
  rotationSpeed: normalizeRotationSpeed(storageState.rotationSpeed),
  playMode: null,
  persistenceFrame: 0,
  sliderFrame: 0
};
const services = { renderer: null, ui: null };
let interactionPause = null;
const defaultViewFor = surface => surface?.initialView || services.renderer.defaultView();

const domainFor = surface => {
  const domain = surface.fixedDomain ? defaultDomain(surface) : state.domains.get(domainKey(surface)) || defaultDomain(surface);
  return constrainDomain(domain, surface);
};
const normalizeParameters = (surface, values) => surface.normalizeParameters ? surface.normalizeParameters(values) : values;
const defaultParameters = surface => Object.fromEntries(
  Object.entries(surface.parameters || {}).map(([key, parameter]) => [key, parameter.value])
);
const parametersFor = surface => normalizeParameters(surface, state.parameters.get(domainKey(surface)) || defaultParameters(surface));
const defaultObjectPosition = () => ({ x: 0, y: 0, z: 0.30 });
const objectPositionFor = surface => state.objectPositions.get(domainKey(surface)) || defaultObjectPosition();
const hammerFactorFor = surface => state.hammerFactors.get(domainKey(surface)) ?? 1;
const withParameters = surface => surface.withParameters ? surface.withParameters(parametersFor(surface)) : surface;
const domainTextFor = data => data.parameter
  ? `${formatNumber(data.uRange[0])} <= |z| <= ${formatNumber(data.uRange[1])}, ${formatNumber(data.vRange[0])} <= arg z <= ${formatNumber(data.vRange[1])}`
  : `${formatNumber(data.uRange[0])} <= Re z <= ${formatNumber(data.uRange[1])}, ${formatNumber(data.vRange[0])} <= Im z <= ${formatNumber(data.vRange[1])}`;
const withSelectedDomain = (surface, domain) => ({
  ...surface,
  uRange: [...domain.uRange],
  vRange: [...domain.vRange],
  domainText: domainTextFor({ ...surface, ...domain })
});
const withDomain = surface => withSelectedDomain(surface, domainFor(surface));
const currentData = () => withDomain(withParameters(state.surface));

const saveAppState = () => localStorage.setItem(STORAGE_KEY, JSON.stringify({
  version: STORAGE_VERSION,
  activeSurface: state.surface ? domainKey(state.surface) : activeSurfaceName,
  materialMode: state.materialMode,
  background: state.background,
  rotationSpeed: state.rotationSpeed,
  hammerFactors: Object.fromEntries(state.hammerFactors),
  domains: Object.fromEntries(state.domains),
  parameters: Object.fromEntries(state.parameters),
  objectPositions: Object.fromEntries(state.objectPositions),
  surfaceViews: Object.fromEntries(state.surfaceViews)
}));
const scheduleSaveAppState = () => {
  cancelAnimationFrame(state.persistenceFrame);
  state.persistenceFrame = requestAnimationFrame(saveAppState);
};

const saveCurrentView = () => {
  if (!state.surface) return;
  state.surfaceViews.set(domainKey(state.surface), services.renderer.currentView());
  scheduleSaveAppState();
};
const setObjectPosition = position => {
  if (!state.surface) return;
  state.objectPositions.set(domainKey(state.surface), position);
  services.ui.syncObjectPosition(position);
  services.renderer.setObjectPosition(position);
  scheduleSaveAppState();
};
const setSurface = surface => {
  state.surface = surface;
  const parameterizedSurface = withParameters(surface);
  const data = withDomain(parameterizedSurface);
  services.ui.syncHammerFactor(hammerFactorFor(surface));
  services.renderer.renderSurface(data);
  services.ui.updateDomainInfo(data);
  services.ui.syncDomainControls(parameterizedSurface, domainFor(parameterizedSurface));
  services.ui.syncParameterControls(surface, parametersFor(surface));
  services.ui.syncObjectControls(surface, objectPositionFor(surface));
  services.renderer.applyView(state.surfaceViews.get(domainKey(surface)) || defaultViewFor(surface));
  services.renderer.setObjectPosition(objectPositionFor(surface));
  scheduleSaveAppState();
};
const updateCurrentDomain = ({ uMin, uMax, vMin, vMax }) => {
  if (!state.surface || state.surface.fixedDomain) return;
  const sortedRange = (min, max) => {
    const values = [Number(min), Number(max)].sort((a, b) => a - b);
    return values[0] === values[1] ? [values[0], values[1] + 0.01] : values;
  };
  const domain = {
    uRange: sortedRange(uMin, uMax),
    vRange: sortedRange(vMin, vMax)
  };
  state.domains.set(domainKey(state.surface), domain);
  services.ui.syncDomainOutputs(domain);
  scheduleSaveAppState();
  cancelAnimationFrame(state.sliderFrame);
  state.sliderFrame = requestAnimationFrame(() => {
    const data = currentData();
    services.renderer.renderSurface(data);
    services.ui.updateDomainInfo(data);
  });
};
const updateCurrentParameters = values => {
  if (!state.surface) return;
  const normalized = normalizeParameters(state.surface, values);
  state.parameters.set(domainKey(state.surface), normalized);
  if (state.surface.resetDomainOnParameterChange) state.domains.delete(domainKey(state.surface));
  scheduleSaveAppState();
  services.ui.syncParameterValues(state.surface, normalized);
  const parameterizedSurface = withParameters(state.surface);
  const data = withDomain(parameterizedSurface);
  services.renderer.renderSurface(data);
  services.ui.updateDomainInfo(data);
  services.ui.syncDomainControls(parameterizedSurface, domainFor(parameterizedSurface));
};
const resetDomain = () => {
  if (!state.surface) return;
  const parameterizedSurface = withParameters(state.surface);
  const reset = resetDomainState(
    state.domains,
    domainKey(state.surface),
    defaultDomain(parameterizedSurface)
  );
  state.domains = reset.domains;
  const data = withSelectedDomain(parameterizedSurface, reset.domain);
  services.renderer.renderSurface(data);
  services.ui.updateDomainInfo(data);
  services.ui.syncDomainControls(parameterizedSurface, reset.domain);
  scheduleSaveAppState();
};
const resetParameters = () => {
  if (!state.surface) return;
  state.parameters.delete(domainKey(state.surface));
  state.hammerFactors.delete(domainKey(state.surface));
  if (state.surface.resetDomainOnParameterChange) state.domains.delete(domainKey(state.surface));
  const values = parametersFor(state.surface);
  const parameterizedSurface = withParameters(state.surface);
  const data = withDomain(parameterizedSurface);
  services.ui.syncParameterControls(state.surface, values);
  services.ui.syncHammerFactor(hammerFactorFor(state.surface));
  services.ui.syncDomainControls(parameterizedSurface, domainFor(parameterizedSurface));
  services.renderer.renderSurface(data);
  services.ui.updateDomainInfo(data);
  scheduleSaveAppState();
};
const resetObjectPosition = () => {
  if (!state.surface) return;
  state.objectPositions.delete(domainKey(state.surface));
  const position = objectPositionFor(state.surface);
  services.ui.syncObjectPosition(position);
  services.renderer.setObjectPosition(position);
  scheduleSaveAppState();
};
const stepSurface = offset => {
  if (!state.surface) return;
  const index = loopSurfaces.findIndex(surface => domainKey(surface) === domainKey(state.surface));
  const startIndex = index >= 0 ? index : offset > 0 ? -1 : 0;
  setSurface(loopSurfaces[(startIndex + offset + loopSurfaces.length) % loopSurfaces.length]);
};
const stepMaterialMode = offset => {
  state.materialMode = adjacentMaterialMode(state.materialMode, offset);
  services.ui.syncMaterialSelector(state.materialMode);
  scheduleSaveAppState();
  if (state.surface) services.renderer.renderSurface(currentData());
};
const stepBackground = offset => {
  const index = BACKGROUND_IDS.indexOf(state.background);
  updateBackground(BACKGROUND_IDS[(index + offset + BACKGROUND_IDS.length) % BACKGROUND_IDS.length]);
};
const updateHammerFactor = factor => {
  if (!state.surface || !validHammerFactor(factor)) return;
  state.hammerFactors.set(domainKey(state.surface), factor);
  services.ui.syncHammerFactor(factor);
  scheduleSaveAppState();
  if (state.surface) services.renderer.renderSurface(currentData());
};
const updateBackground = background => {
  if (!BACKGROUND_IDS.includes(background)) return;
  state.background = background;
  services.ui.syncBackground(background);
  scheduleSaveAppState();
};
const resetView = () => {
  const view = defaultViewFor(state.surface);
  services.renderer.applyView(view);
  if (!state.surface) return;
  state.surfaceViews.set(domainKey(state.surface), view);
  scheduleSaveAppState();
};
const saveImage = () => services.renderer.saveImage(state.surface ? domainKey(state.surface) : "flaeche");
const togglePlayMode = mode => {
  state.playMode = nextPlayMode(state.playMode, mode);
  services.renderer.setAutoRotate(state.playMode === "presentation" || state.playMode === "spin");
  services.renderer.setDroneFlight(state.playMode === "drone");
  interactionPause.setPlaying(false);
  interactionPause.setPlaying(state.playMode !== null);
  services.ui.syncRotation(state.playMode);
};
const updateRotationSpeed = value => {
  state.rotationSpeed = normalizeRotationSpeed(value);
  services.renderer.setAutoRotateSpeed(state.rotationSpeed);
  services.ui.syncRotationSpeed(state.rotationSpeed);
  scheduleSaveAppState();
};
const advancePresentation = () => {
  if (state.playMode !== "presentation" || !state.surface) return;
  const next = nextPresentationIndices({
    surfaceIndex: loopSurfaces.findIndex(surface => domainKey(surface) === domainKey(state.surface)),
    surfaceCount: loopSurfaces.length,
    backgroundIndex: BACKGROUND_IDS.indexOf(state.background),
    backgroundCount: BACKGROUND_IDS.length,
    materialIndex: MATERIAL_MODES.indexOf(state.materialMode),
    materialCount: MATERIAL_MODES.length
  });
  if (next.themeChanged) {
    state.background = BACKGROUND_IDS[next.backgroundIndex];
    state.materialMode = MATERIAL_MODES[next.materialIndex];
    services.ui.syncBackground(state.background);
    services.ui.syncMaterialSelector(state.materialMode);
  }
  setSurface(loopSurfaces[next.surfaceIndex]);
};
const toggleVideoRecording = resolution => {
  if (services.renderer.isRecording()) services.renderer.stopRecording();
  else services.renderer.startRecording(state.surface ? domainKey(state.surface) : "flaeche", resolution);
  services.ui.syncRecording(services.renderer.isRecording());
};

services.renderer = createRenderer({
  canvas: document.querySelector("#surface"),
  hud: document.querySelector(".hud"),
  getMaterialMode: () => state.materialMode,
  getHammerFactor: () => state.surface ? hammerFactorFor(state.surface) : 1,
  getSurface: () => state.surface,
  getObjectPosition: objectPositionFor,
  getBackground: () => state.background,
  onObjectPositionChange: setObjectPosition,
  onViewChange: saveCurrentView,
  onAutoRotationComplete: advancePresentation
});
interactionPause = createInteractionPause({
  onPause: () => {
    services.renderer.setAutoRotatePaused(true);
    services.ui.syncRotationPaused(true);
  },
  onResume: () => {
    services.renderer.setAutoRotatePaused(false);
    services.ui.syncRotationPaused(false);
    services.ui.syncRotation(state.playMode);
  }
});
services.ui = createUI({
  surfaces,
  getObjectPosition: objectPositionFor,
  onSurfaceChange: setSurface,
  onResetView: resetView,
  onSaveImage: saveImage,
  onResetDomain: resetDomain,
  onResetParameters: resetParameters,
  onResetObjectPosition: resetObjectPosition,
  onMaterialStep: stepMaterialMode,
  onDomainChange: updateCurrentDomain,
  onParametersChange: updateCurrentParameters,
  onObjectPositionChange: setObjectPosition,
  onHammerFactorChange: updateHammerFactor,
  onBackgroundChange: updateBackground,
  onSurfaceStep: stepSurface,
  onPlayModeToggle: togglePlayMode,
  onRotationSpeedChange: updateRotationSpeed,
  onRecordVideoToggle: toggleVideoRecording,
  onViewNudge: services.renderer.nudgeView,
  onPanelResize: services.renderer.resize
});

services.ui.syncMaterialSelector(state.materialMode);
services.ui.syncBackground(state.background);
services.renderer.setAutoRotateSpeed(state.rotationSpeed);
services.ui.syncRotationSpeed(state.rotationSpeed);
const activeTouches = new Set();
const noteUserActivity = event => {
  if (event?.pointerType === "touch" && event.type === "pointerdown") activeTouches.add(event.pointerId);
  if (event && !isPresentationInteraction(event, activeTouches.size)) return;
  interactionPause.noteActivity();
};
["pointerdown", "pointermove", "wheel", "keydown", "input"].forEach(type =>
  document.addEventListener(type, noteUserActivity, { capture: true, passive: true })
);
["pointerup", "pointercancel"].forEach(type =>
  document.addEventListener(type, event => activeTouches.delete(event.pointerId), { capture: true, passive: true })
);
createRemoteDisplay({
  onCommand: command => {
    if (command.type !== "zoom") noteUserActivity();
    switch (command.type) {
      case "rotate": services.renderer.nudgeView({ horizontal: command.dx, vertical: command.dy }); break;
      case "object-rotate": services.renderer.rotateObject(command); break;
      case "object-translate": services.renderer.translateObject(command); break;
      case "zoom": services.renderer.nudgeView({ zoom: command.delta }); break;
      case "surface": stepSurface(command.direction); break;
      case "material": stepMaterialMode(command.direction); break;
      case "background": stepBackground(command.direction); break;
      case "rotation": togglePlayMode(["spin", "drone"].includes(command.mode) ? command.mode : "presentation"); break;
      case "reset": resetView(); break;
    }
  }
});
resetView();
const library = createViewLibrary({
  capturePreview: services.renderer.capturePreview,
  capture: name => ({
    version: 1, name, surface: domainKey(state.surface),
    parameters: parametersFor(state.surface),
    domain: domainFor(withParameters(state.surface)),
    position: objectPositionFor(state.surface),
    view: services.renderer.currentView(),
    hammerFactor: hammerFactorFor(state.surface),
    materialMode: state.materialMode, background: state.background
  }),
  restore: entry => {
    if (state.playMode) togglePlayMode(state.playMode);
    const surface = surfaces.find(item => domainKey(item) === entry.surface);
    state.parameters.set(entry.surface, entry.parameters);
    state.domains.set(entry.surface, entry.domain);
    state.objectPositions.set(entry.surface, entry.position);
    state.surfaceViews.set(entry.surface, entry.view);
    state.hammerFactors.set(entry.surface, entry.hammerFactor);
    state.materialMode = entry.materialMode;
    services.ui.syncMaterialSelector(entry.materialMode);
    updateBackground(entry.background);
    setSurface(surface);
  }
});
if (!library.openLink()) {
  setSurface(surfaces.find(surface => domainKey(surface) === activeSurfaceName) || surfaces.find(surface => surface.name.startsWith("S41_7_5")));
}
services.renderer.resize();
services.renderer.animate();
