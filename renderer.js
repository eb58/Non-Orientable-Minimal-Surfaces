import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { TAU, normalizePointGrids, pointGridsFor } from "./math.js";
import { AUTO_ROTATION_TURNS, DRONE_FLIGHT, ROTATION_SPEED, droneFlightPose } from "./presentation.js";
import { usesHammer, usesSurfaceLines } from "./materials.js";

const EXPORT_PIXEL_RATIO = 4;
const VIDEO_FPS = 30;

export const createRenderer = ({
  canvas,
  hud,
  getMaterialMode,
  getHammerFactor,
  getSurface,
  getObjectPosition,
  getBackground,
  onObjectPositionChange,
  onViewChange,
  onAutoRotationComplete = () => {}
}) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1;

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  pmremGenerator.dispose();

  const scene = new THREE.Scene();
  // Basis-IBL fuer alle Materialien ohne eigene envMap; Materialien mit envMap behalten ihre envMapIntensity
  scene.environment = envTexture;
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  const surfaceGroup = new THREE.Group();
  const animation = { id: 0 };

  const defaultView = () => ({
    camera: [1.95, -3.35, 1.45],
    target: [0, 0, 0]
  });
  const currentView = () => ({
    camera: camera.position.toArray(),
    target: controls.target.toArray(),
    orientation: surfaceGroup.quaternion.toArray()
  });
  const applyView = view => {
    // Eine laufende Mausbewegung darf die geladene Ansicht nicht weiterdrehen.
    controls.enableDamping = false;
    controls.update(0);
    controls.enableDamping = true;
    surfaceGroup.quaternion.fromArray(view.orientation || [0, 0, 0, 1]).normalize();
    camera.position.fromArray(view.camera);
    controls.target.fromArray(view.target);
    controls.update(0);
  };
  const nudgeView = ({ horizontal = 0, vertical = 0, zoom = 0 }) => {
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta -= horizontal;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi - vertical, 0.12, Math.PI - 0.12);
    spherical.radius = THREE.MathUtils.clamp(
      spherical.radius * Math.exp(zoom),
      controls.minDistance,
      controls.maxDistance
    );
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    camera.lookAt(controls.target);
    controls.update();
    onViewChange();
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0,
    roughness: 0.46,
    clearcoat: 0.42,
    clearcoatRoughness: 0.38,
    side: THREE.DoubleSide,
    transparent: false,
    opacity: 1
  });
  const copperMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xb76a32,
    metalness: 0.82,
    roughness: 0.31,
    clearcoat: 0.1,
    clearcoatRoughness: 0.1,
    side: THREE.DoubleSide,
  });
  // Die Flaechen haben keine UVs: Raeumliche Materialien erzeugen ihr Muster aus der Objektposition, damit es an
  // Naehten und Rueckseiten stetig bleibt und sich mit dem Objekt mitdreht. glsl definiert surfaceColor(p) und
  // surfaceRoughness(p); spatialHash steht dafuer bereit.
  const spatialMaterial = (key, parameters, glsl) => {
    const spatial = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, side: THREE.DoubleSide, ...parameters });
    spatial.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 spatialPosition;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nspatialPosition = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          varying vec3 spatialPosition;
          float spatialHash(vec3 p) {
            p = fract(p * 0.1031);
            p += dot(p, p.yzx + 33.33);
            return fract((p.x + p.y) * p.z);
          }
          ${glsl}`)
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb *= surfaceColor(spatialPosition);")
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = surfaceRoughness(spatialPosition);");
    };
    spatial.customProgramCacheKey = () => key;
    return spatial;
  };
  // Polierter brauner Naturgranit wie im Museum-3D-Rundgang (Blenderprojekte).
  const graniteMaterial = spatialMaterial("spatial-granite-v1", { roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.2 }, `
    vec3 surfaceColor(vec3 p) {
      vec3 cell = floor(p * 120.0);
      vec3 f = fract(p * 120.0);
      float nearest = 9.0;
      float grain = 0.0;
      for (int x = -1; x <= 1; x++) {
        for (int y = -1; y <= 1; y++) {
          for (int z = -1; z <= 1; z++) {
            vec3 offset = vec3(float(x), float(y), float(z));
            vec3 c = cell + offset;
            vec3 delta = offset + vec3(spatialHash(c), spatialHash(c + 17.0), spatialHash(c + 43.0)) - f;
            float distanceSquared = dot(delta, delta);
            if (distanceSquared < nearest) {
              nearest = distanceSquared;
              grain = spatialHash(c + 91.0);
            }
          }
        }
      }
      vec3 color = mix(vec3(0.075, 0.048, 0.028), vec3(0.31, 0.235, 0.145), grain);
      if (grain < 0.18) color = vec3(0.022, 0.028, 0.032);
      if (grain > 0.78) color = vec3(0.39, 0.36, 0.29);
      return color * mix(0.78, 1.15, spatialHash(floor(p * 650.0)));
    }
    float surfaceRoughness(vec3 p) { return mix(0.3, 0.57, spatialHash(floor(p * 120.0))); }`);
  // Polierter Carrara-Marmor: warmweisser Grund mit wolkigen Grauschleiern, darin verwirbelte Hauptadern mit
  // weichem Hof und feine Nebenadern. Die Verwirbelung entsteht aus mehrstufigem Wertrauschen (fbm).
  const marbleMaterial = spatialMaterial("spatial-marble-v5", { roughness: 0.5, specularIntensity: 0.35 }, `
    float marbleNoise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(spatialHash(i), spatialHash(i + vec3(1, 0, 0)), f.x),
            mix(spatialHash(i + vec3(0, 1, 0)), spatialHash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(spatialHash(i + vec3(0, 0, 1)), spatialHash(i + vec3(1, 0, 1)), f.x),
            mix(spatialHash(i + vec3(0, 1, 1)), spatialHash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z);
    }
    // Jede Oktave wird gegen die vorige gedreht, sonst zeigt das Wertrauschen achsparallele, eckige Formen.
    const mat3 marbleRotation = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
    float marbleFbm(vec3 p, int octaves) {
      float value = 0.0;
      float amplitude = 0.5;
      for (int octave = 0; octave < 5; octave++) {
        if (octave >= octaves) break;
        value += amplitude * marbleNoise(p);
        p = marbleRotation * p * 2.03 + 17.1;
        amplitude *= 0.5;
      }
      return value;
    }
    float marbleFbm(vec3 p) { return marbleFbm(p, 5); }
    // Abstand zur Hoehenlinie eines grobes Rauschfelds (Wert / Gradient): sanft geschwungene Adern, die ueberall
    // ihre Breite behalten, statt dort, wo das Feld flach ist, zu Flecken auseinanderzulaufen.
    float marbleVeinDistance(vec3 p) {
      const float eps = 0.01;
      float value = marbleFbm(p, 3);
      vec3 gradient = vec3(
        marbleFbm(p + vec3(eps, 0.0, 0.0), 3),
        marbleFbm(p + vec3(0.0, eps, 0.0), 3),
        marbleFbm(p + vec3(0.0, 0.0, eps), 3)) - value;
      return abs(value - 0.47) / max(length(gradient) / eps, 0.15);
    }
    vec3 surfaceColor(vec3 p) {
      // Gestreckte Koordinaten lassen die Adern bevorzugt in eine Richtung ziehen.
      vec3 q = marbleRotation * (p * vec3(1.0, 2.2, 1.5)) + 40.0;
      vec3 w = q + 0.8 * vec3(marbleFbm(q * 0.6, 3), marbleFbm(q * 0.6 + 5.2, 3), marbleFbm(q * 0.6 + 9.7, 3));
      vec3 color = mix(vec3(0.75, 0.735, 0.7), vec3(0.67, 0.67, 0.67), smoothstep(0.35, 0.75, marbleFbm(w * 0.9 + 2.0)) * 0.5);
      // Kristalline Koernung.
      color *= mix(0.975, 1.02, spatialHash(floor(p * 420.0)));
      // Ausgefranste Raender: hochfrequentes Rauschen verzerrt den Abstand zur Ader.
      float feather = mix(0.55, 1.5, marbleFbm(w * 7.0 + 11.0));
      float main = marbleVeinDistance(w * 1.5) / 1.5 * feather;
      float secondary = marbleVeinDistance(w * 3.2 + 3.0) / 3.2 * feather;
      float smoke = (1.0 - smoothstep(0.0, 0.14, main)) * mix(0.2, 0.65, marbleFbm(w * 1.4 + 30.0));
      float core = (1.0 - smoothstep(0.004, 0.025, main)) * smoothstep(0.38, 0.62, marbleFbm(w * 1.1 + 50.0));
      float side = (1.0 - smoothstep(0.0, 0.035, secondary)) * smoothstep(0.35, 0.6, marbleFbm(w * 0.9 + 70.0));
      color = mix(color, vec3(0.53, 0.54, 0.56), smoke);
      color = mix(color, vec3(0.5, 0.51, 0.54), side * 0.6);
      color = mix(color, vec3(0.31, 0.32, 0.35), core * 0.75);
      return color;
    }
    float surfaceRoughness(vec3 p) { return 0.5; }`);
  const goldMaterial = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    metalness: 0.9,
    roughness: 0.35,
    clearcoat: 0.15,
    clearcoatRoughness: 0.3,
    envMap: envTexture,
    envMapIntensity: 1.2,
    side: THREE.DoubleSide
  });
  const emailMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x1a3a8f,
    metalness: 0,
    roughness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.0,
    side: THREE.DoubleSide
  });
  const lineMaterial = new THREE.LineBasicMaterial({
    color: 0x172433,
    transparent: true,
    opacity: 0.11
  });

  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.4;
  controls.maxDistance = 8;
  controls.enablePan = false;
  controls.autoRotateSpeed = ROTATION_SPEED.base;
  const clock = new THREE.Clock();
  const autoRotation = { angle: 0, enabled: false };
  // Drohnenflug: verändert die aktuelle Kamera schrittweise um die Änderung der Flugpose. So bleiben Zoom und
  // Drehungen des Benutzers erhalten, und der Flug setzt nach einer Pause ohne Sprung an der neuen Position fort.
  const drone = { active: false, paused: false, time: 0, seed: 0, speed: 1 };
  const flyDrone = delta => {
    const previous = droneFlightPose(drone.time, drone.seed);
    drone.time += delta * drone.speed;
    const pose = droneFlightPose(drone.time, drone.seed);
    const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    spherical.radius = THREE.MathUtils.clamp(spherical.radius * Math.exp(pose.zoom - previous.zoom), controls.minDistance, controls.maxDistance);
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + pose.polar - previous.polar, DRONE_FLIGHT.minPolar, Math.PI - DRONE_FLIGHT.minPolar);
    spherical.theta += pose.azimuth - previous.azimuth;
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    camera.lookAt(controls.target);
    // Taumeln: mittlere Winkelgeschwindigkeit des Schritts um eine langsam wandernde Achse
    const omega = new THREE.Vector3(...pose.tumble).add(new THREE.Vector3(...previous.tumble)).multiplyScalar(0.5);
    const angle = omega.length() * delta * drone.speed;
    if (angle > 0) surfaceGroup.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(omega.normalize(), angle)).normalize();
  };

  scene.add(surfaceGroup);
  scene.add(new THREE.HemisphereLight(0xf5fbff, 0x6b8794, 1.05));
  scene.add(((light) => { light.position.set(-2.6, -3.2, 4.4); return light; })(new THREE.DirectionalLight(0xffffff, 2.05)));
  scene.add(((light) => { light.position.set(3.2, 2.1, 2.5); return light; })(new THREE.DirectionalLight(0x9ee9ff, 0.8)));
  scene.add(((light) => { light.position.set(0.4, -1.2, 3.8); return light; })(new THREE.DirectionalLight(0xfff0c8, 0.9)));

  const surfacePalette = [0x6b1f0a, 0xb84020, 0xe87030, 0xf5b050, 0xfff5b0].map(color => new THREE.Color(color));
  const paletteColor = value => {
    const scaled = THREE.MathUtils.clamp(value, 0, 1) * (surfacePalette.length - 1);
    const index = Math.min(surfacePalette.length - 2, Math.floor(scaled));
    return surfacePalette[index].clone().lerp(surfacePalette[index + 1], scaled - index);
  };

  const colorForPoint = point => {
    const height = THREE.MathUtils.clamp((point[2] + 1) / 2, 0, 1);
    const radial = THREE.MathUtils.clamp(Math.hypot(point[0], point[1]), 0, 1);
    const angle = (Math.atan2(point[1], point[0]) + TAU) / TAU;
    const fold = (Math.sin(angle * TAU * 2 + point[2] * 3) + 1) / 2;
    const value = 0.56 * height + 0.3 * radial + 0.14 * fold;
    return paletteColor(value);
  };

  const goldBase = new THREE.Color(0xd4a017);
  const goldHighlight = new THREE.Color(0xfff2b0);
  const goldColorForPoint = ([x, y, z]) => {
    const height = THREE.MathUtils.clamp((z + 1) / 2, 0, 1);
    const noise = (Math.sin(x * 7 + z * 5) + Math.sin(y * 11 - x * 3)) * 0.25 + 0.5;
    return goldBase.clone().lerp(goldHighlight, (height * 0.5 + noise * 0.5) ** 2);
  };

  const colorAttribute = (pointGrids, colorFn = colorForPoint) => new THREE.Float32BufferAttribute(
    pointGrids.flatMap(points => points.flatMap(row => row.flatMap(point => colorFn(point).toArray()))),
    3
  );
  const makeGridIndices = (points, offset = 0) => {
    const columns = points[0].length;
    return points.slice(0, -1).flatMap((row, rowIndex) =>
      row.slice(0, -1).flatMap((_, column) => {
        const p00 = offset + rowIndex * columns + column;
        const p10 = p00 + 1;
        const p01 = p00 + columns;
        const p11 = p01 + 1;
        return [p00, p10, p11, p00, p11, p01];
      })
    );
  };
  const makeIndices = pointGrids => pointGrids.reduce(
    (result, points) => ({
      offset: result.offset + points.length * points[0].length,
      indices: [...result.indices, ...makeGridIndices(points, result.offset)]
    }),
    { offset: 0, indices: [] }
  ).indices;
  const makeGridLinePositions = points => {
    const rowStep = Math.max(1, Math.round((points.length - 1) / 26));
    const columnStep = Math.max(1, Math.round((points[0].length - 1) / 24));
    const horizontal = points
      .filter((_, row) => row % rowStep === 0 || row === points.length - 1)
      .flatMap(row => row.slice(0, -1).flatMap((point, column) => [...point, ...row[column + 1]]));
    const vertical = points[0]
      .filter((_, column) => column % columnStep === 0 || column === points[0].length - 1)
      .flatMap((_, column) => points.slice(0, -1).flatMap((row, rowIndex) => [...row[column], ...points[rowIndex + 1][column]]));
    return [...horizontal, ...vertical];
  };
  const makeLinePositions = pointGrids => pointGrids.flatMap(makeGridLinePositions);
  const hammeredValue = (x, y, z) => {
    const wave = Math.sin(128 * x + 47 * y) + Math.sin(101 * y - 83 * z) + Math.sin(89 * z + 113 * x);
    return Math.max(0, Math.sin(wave * 1.8 + x * 37 - y * 29));
  };
  const hammerGeometry = (geometry, factor = 1) => {
    if (factor === 0) return;
    // Nur eine temporaere Kopie verformen: Ihre Normalen liefern den
    // gehämmerten Glanz, die sichtbare Geometrie bleibt geschlossen.
    const shadingGeometry = new THREE.BufferGeometry();
    shadingGeometry.setIndex(geometry.index);
    shadingGeometry.setAttribute("position", geometry.attributes.position.clone());
    const positions = shadingGeometry.attributes.position;
    const normals = geometry.attributes.normal;
    Array.from({ length: positions.count }).forEach((_, index) => {
      const x = positions.getX(index);
      const y = positions.getY(index);
      const z = positions.getZ(index);
      const dent = hammeredValue(x, y, z) ** 2.6;
      const lift = factor * (0.0038 * dent - 0.0013 * (1 - dent));
      positions.setXYZ(index, x + normals.getX(index) * lift, y + normals.getY(index) * lift, z + normals.getZ(index) * lift);
    });
    positions.needsUpdate = true;
    shadingGeometry.computeVertexNormals();
    geometry.setAttribute("normal", shadingGeometry.attributes.normal.clone());
    shadingGeometry.dispose();
  };

  const surfaceGeometry = data => {
    const customMesh = data.mesh ? data.mesh(data) : null;
    const pointGrids = normalizePointGrids(customMesh ? [[customMesh.points]] : pointGridsFor(data));
    const geometry = new THREE.BufferGeometry();
    const materialMode = getMaterialMode();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pointGrids.flat(3), 3));
    const colorFns = { gold: goldColorForPoint };
    geometry.setAttribute("color", colorAttribute(pointGrids, colorFns[materialMode] ?? colorForPoint));
    geometry.setIndex(customMesh ? customMesh.indices : makeIndices(pointGrids));
    geometry.computeVertexNormals();
    if (usesHammer(materialMode)) hammerGeometry(geometry, getHammerFactor() * (data.hammerScale ?? 1));
    const lineGeometry = usesSurfaceLines(materialMode) ? new THREE.BufferGeometry() : null;
    if (lineGeometry) {
      const customPoints = customMesh ? pointGrids[0][0] : null;
      const linePositions = customMesh
        ? customMesh.lineIndices.flatMap(([from, to]) => [...customPoints[from], ...customPoints[to]])
        : makeLinePositions(pointGrids);
      lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
    }
    return { geometry, lineGeometry };
  };
  const disposeSurface = () => {
    surfaceGroup.children.forEach(child => child.geometry.dispose());
    surfaceGroup.clear();
  };
  const renderSurface = data => {
    const geometries = surfaceGeometry(data);
    disposeSurface();
    const mats = { copper: copperMaterial, marble: marbleMaterial, granite: graniteMaterial, gold: goldMaterial, email: emailMaterial, color: material };
    surfaceGroup.add(new THREE.Mesh(geometries.geometry, mats[getMaterialMode()] ?? material));
    if (geometries.lineGeometry) surfaceGroup.add(new THREE.LineSegments(geometries.lineGeometry, lineMaterial));
  };

  const setObjectPosition = position => surfaceGroup.position.set(position.x, position.y, position.z);
  const cameraBasis = () => {
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    return { right, up };
  };
  const rotateObject = ({ yaw = 0, roll = 0 }) => {
    const { right, up } = cameraBasis();
    // Bildschirmbezogene Achsen: seitlich um Bildschirm-oben,
    // vor/zurueck um Bildschirm-rechts. Der Objektmittelpunkt bleibt fest.
    const rotation = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    rotation.premultiply(new THREE.Quaternion().setFromAxisAngle(right, roll));
    surfaceGroup.quaternion.premultiply(rotation).normalize();
  };
  const translateObject = ({ horizontal = 0, vertical = 0 }) => {
    const { right, up } = cameraBasis();
    const position = surfaceGroup.position.clone()
      .addScaledVector(right, horizontal)
      .addScaledVector(up, vertical);
    const bounded = {
      x: THREE.MathUtils.clamp(position.x, -1.5, 1.5),
      y: THREE.MathUtils.clamp(position.y, -1.5, 1.5),
      z: THREE.MathUtils.clamp(position.z, -1.5, 1.5)
    };
    onObjectPositionChange(bounded);
  };
  const objectDragScale = () => {
    const distance = Math.max(0.1, camera.position.distanceTo(surfaceGroup.position));
    const height = 2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return height / Math.max(1, canvas.getBoundingClientRect().height);
  };
  const objectDrag = { current: null };
  const touchPointers = new Map();
  const touchCenter = () => [...touchPointers.values()].reduce((center, point) => ({
    x: center.x + point.x / touchPointers.size,
    y: center.y + point.y / touchPointers.size
  }), { x: 0, y: 0 });
  const touchDistance = () => {
    const points = [...touchPointers.values()];
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };
  const stopTouchObjectDrag = event => {
    touchPointers.forEach((_, pointerId) => {
      if (pointerId !== event.pointerId && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    });
    touchPointers.clear();
    objectDrag.current = null;
    controls.enabled = true;
    canvas.classList.remove("dragging-object");
  };
  const startObjectDrag = event => {
    if (event.pointerType === "touch") {
      touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointers.size !== 2 || !getSurface()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      controls._onPointerUp?.({ pointerId: [...touchPointers.keys()][0] });
      touchPointers.forEach((_, pointerId) => canvas.setPointerCapture(pointerId));
      controls.enabled = false;
      canvas.classList.add("dragging-object");
      objectDrag.current = {
        mode: "touch",
        center: touchCenter(),
        start: getObjectPosition(getSurface()),
        scale: objectDragScale(),
        distance: touchDistance(),
        cameraOffset: camera.position.clone().sub(controls.target)
      };
      return;
    }
    if (!event.ctrlKey || !getSurface()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    canvas.setPointerCapture(event.pointerId);
    controls.enabled = false;
    canvas.classList.add("dragging-object");
    objectDrag.current = {
      mode: "mouse",
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: getObjectPosition(getSurface()),
      scale: objectDragScale()
    };
  };
  const moveObjectDrag = event => {
    if (event.pointerType === "touch") {
      if (!touchPointers.has(event.pointerId)) return;
      touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!["touch", "touch-zoom"].includes(objectDrag.current?.mode)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const distance = touchDistance();
      if (Math.abs(distance / objectDrag.current.distance - 1) > 0.04) objectDrag.current.mode = "touch-zoom";
      if (objectDrag.current.mode === "touch-zoom") {
        const zoomScale = THREE.MathUtils.clamp(objectDrag.current.distance / distance, 0.25, 4);
        camera.position.copy(controls.target).addScaledVector(objectDrag.current.cameraOffset, zoomScale);
        camera.lookAt(controls.target);
        onViewChange();
        return;
      }
      const { right, up } = cameraBasis();
      const center = touchCenter();
      const dx = (center.x - objectDrag.current.center.x) * objectDrag.current.scale;
      const dy = (center.y - objectDrag.current.center.y) * objectDrag.current.scale;
      const delta = right.multiplyScalar(dx).add(up.multiplyScalar(-dy));
      onObjectPositionChange({
        x: THREE.MathUtils.clamp(objectDrag.current.start.x + delta.x, -1.5, 1.5),
        y: THREE.MathUtils.clamp(objectDrag.current.start.y + delta.y, -1.5, 1.5),
        z: THREE.MathUtils.clamp(objectDrag.current.start.z + delta.z, -1.5, 1.5)
      });
      return;
    }
    if (!objectDrag.current || event.pointerId !== objectDrag.current.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const { right, up } = cameraBasis();
    const dx = (event.clientX - objectDrag.current.x) * objectDrag.current.scale;
    const dy = (event.clientY - objectDrag.current.y) * objectDrag.current.scale;
    const delta = right.multiplyScalar(dx).add(up.multiplyScalar(-dy));
    onObjectPositionChange({
      x: THREE.MathUtils.clamp(objectDrag.current.start.x + delta.x, -1.5, 1.5),
      y: THREE.MathUtils.clamp(objectDrag.current.start.y + delta.y, -1.5, 1.5),
      z: THREE.MathUtils.clamp(objectDrag.current.start.z + delta.z, -1.5, 1.5)
    });
  };
  const stopObjectDrag = event => {
    if (event.pointerType === "touch") {
      touchPointers.delete(event.pointerId);
      if (["touch", "touch-zoom"].includes(objectDrag.current?.mode)) stopTouchObjectDrag(event);
      return;
    }
    if (!objectDrag.current || event.pointerId !== objectDrag.current.pointerId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    objectDrag.current = null;
    controls.enabled = true;
    canvas.classList.remove("dragging-object");
  };

  const drawExportBackground = (context, width, height) => {
    const diagonal = Math.hypot(width, height);
    const linear = context.createLinearGradient(width * 0.12, 0, width * 0.88, height);
    linear.addColorStop(0, "#1f303a");
    linear.addColorStop(0.58, "#101a22");
    linear.addColorStop(1, "#263b46");
    context.fillStyle = linear;
    context.fillRect(0, 0, width, height);
    const glow = context.createRadialGradient(width * 0.44, height * 0.3, 0, width * 0.44, height * 0.3, diagonal * 0.34);
    glow.addColorStop(0, "rgba(132, 169, 182, 0.38)");
    glow.addColorStop(1, "rgba(132, 169, 182, 0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    const shade = context.createRadialGradient(width * 0.72, height * 0.76, 0, width * 0.72, height * 0.76, diagonal * 0.34);
    shade.addColorStop(0, "rgba(30, 58, 70, 0.55)");
    shade.addColorStop(1, "rgba(30, 58, 70, 0)");
    context.fillStyle = shade;
    context.fillRect(0, 0, width, height);
  };
  const saveImage = fileBase => {
    cancelAnimationFrame(animation.id);
    const exportCanvas = document.createElement("canvas");
    const size = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const aspect = camera.aspect;
    hud.style.visibility = "hidden";
    renderer.setPixelRatio(EXPORT_PIXEL_RATIO);
    renderer.setSize(size.x, size.y, false);
    camera.aspect = size.x / size.y;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const context = exportCanvas.getContext("2d");
    drawExportBackground(context, exportCanvas.width, exportCanvas.height);
    context.drawImage(canvas, 0, 0);
    const dataURL = exportCanvas.toDataURL("image/png");
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(size.x, size.y, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    hud.style.visibility = "";
    animate();
    const link = document.createElement("a");
    link.download = `${fileBase}-${EXPORT_PIXEL_RATIO}x.png`;
    link.href = dataURL;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  const capturePreview = () => {
    const print = document.createElement("canvas");
    print.width = 480;
    print.height = 300;
    const context = print.getContext("2d");
    renderer.render(scene, camera);
    const scale = Math.min(print.height / canvas.height, 1.4 * print.width / canvas.width);
    const width = canvas.width * scale;
    const height = canvas.height * scale;
    context.drawImage(canvas, (print.width - width) / 2, (print.height - height) / 2, width, height);
    return print.toDataURL("image/webp", 0.78);
  };
  const backgroundImageCache = new Map();
  const loadBackgroundImage = id => {
    if (!backgroundImageCache.has(id)) {
      const image = new Image();
      image.src = new URL(`./backgrounds/background-${id}.png`, import.meta.url).href;
      backgroundImageCache.set(id, image);
    }
    return backgroundImageCache.get(id);
  };
  const drawCover = (context, image, width, height) => {
    if (!image.complete || !image.naturalWidth) return false;
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    return true;
  };
  const recording = { recorder: null, context: null, width: 0, height: 0 };
  const isRecording = () => recording.recorder?.state === "recording";
  const drawRecordingFrame = () => {
    const { context, width, height } = recording;
    const background = getBackground();
    if (background === "none") drawExportBackground(context, width, height);
    else if (!drawCover(context, loadBackgroundImage(background), width, height)) {
      context.fillStyle = "#101a22";
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, width, height);
  };
  const evenify = value => value - (value % 2);
  const recordingSize = targetLongEdge => {
    const longEdge = Number(targetLongEdge) || Math.max(canvas.width, canvas.height);
    const aspect = canvas.width / canvas.height;
    return aspect >= 1
      ? [evenify(Math.round(longEdge)), evenify(Math.round(longEdge / aspect))]
      : [evenify(Math.round(longEdge * aspect)), evenify(Math.round(longEdge))];
  };
  const startRecording = (fileBase, targetLongEdge) => {
    if (isRecording()) return;
    const [width, height] = recordingSize(targetLongEdge);
    const recordCanvas = document.createElement("canvas");
    recordCanvas.width = width;
    recordCanvas.height = height;
    recording.context = recordCanvas.getContext("2d");
    recording.width = width;
    recording.height = height;
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
      .find(type => MediaRecorder.isTypeSupported(type)) || "";
    const mediaRecorder = new MediaRecorder(recordCanvas.captureStream(VIDEO_FPS), mimeType ? { mimeType } : undefined);
    const chunks = [];
    mediaRecorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    mediaRecorder.onstop = () => {
      const url = URL.createObjectURL(new Blob(chunks, { type: mediaRecorder.mimeType || "video/webm" }));
      const link = document.createElement("a");
      link.download = `${fileBase}.webm`;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    };
    recording.recorder = mediaRecorder;
    mediaRecorder.start();
  };
  const stopRecording = () => isRecording() && recording.recorder.stop();

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const animate = () => {
    animation.id = requestAnimationFrame(animate);
    const delta = clock.getDelta();
    controls.update(delta);
    if (drone.active && !drone.paused) flyDrone(Math.min(delta, 0.1));
    if (controls.autoRotate) {
      autoRotation.angle += TAU / 60 * controls.autoRotateSpeed * delta;
      if (autoRotation.angle >= TAU * AUTO_ROTATION_TURNS) {
        autoRotation.angle = 0;
        onAutoRotationComplete();
      }
    }
    renderer.render(scene, camera);
    if (isRecording()) drawRecordingFrame();
  };
  const setAutoRotate = enabled => {
    autoRotation.enabled = enabled;
    controls.autoRotate = enabled;
    autoRotation.angle = 0;
  };
  const setDroneFlight = enabled => {
    Object.assign(drone, { active: enabled, paused: false, time: 0, seed: Math.random() });
  };
  const setAutoRotatePaused = paused => {
    controls.autoRotate = autoRotation.enabled && !paused;
    drone.paused = paused;
  };
  const setAutoRotateSpeed = factor => {
    controls.autoRotateSpeed = ROTATION_SPEED.base * factor;
    drone.speed = factor;
  };

  controls.addEventListener("change", onViewChange);
  canvas.addEventListener("pointerdown", startObjectDrag, { capture: true });
  canvas.addEventListener("pointermove", moveObjectDrag, { capture: true });
  canvas.addEventListener("pointerup", stopObjectDrag, { capture: true });
  canvas.addEventListener("pointercancel", stopObjectDrag, { capture: true });
  new ResizeObserver(resize).observe(canvas);

  return {
    applyView, currentView, defaultView, nudgeView, rotateObject, translateObject, renderSurface, resize, animate, saveImage, capturePreview,
    setObjectPosition, setAutoRotate, setDroneFlight, setAutoRotatePaused, setAutoRotateSpeed, startRecording, stopRecording, isRecording
  };
};
