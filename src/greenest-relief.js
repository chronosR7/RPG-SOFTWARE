import * as THREE from 'three';

const MAP_WIDTH = 100;
const HEIGHT_SAMPLE_WIDTH = 288;
const MAX_BUILDINGS = 220;

// The campaign map is a single painted raster, not a vector/GIS source. These
// normalized points trace the visible western road and its branch toward the
// governor's keep. Each short dash is projected onto the sampled terrain.
const ROAD_ROUTE = [
  [0.000, 0.283], [0.035, 0.283], [0.070, 0.282], [0.105, 0.282], [0.140, 0.281],
  [0.175, 0.281], [0.210, 0.281], [0.245, 0.281], [0.275, 0.282], [0.292, 0.290],
  [0.301, 0.305], [0.307, 0.324], [0.314, 0.344], [0.321, 0.363], [0.329, 0.382],
  [0.336, 0.400], [0.343, 0.419], [0.350, 0.438], [0.358, 0.457], [0.367, 0.474],
  [0.379, 0.488], [0.393, 0.500], [0.408, 0.507], [0.424, 0.510], [0.440, 0.510],
  [0.456, 0.508], [0.472, 0.506], [0.488, 0.504], [0.504, 0.502], [0.520, 0.500],
];

function softenHeightField(values, width, height, passes = 4) {
  let source = values;
  for (let pass = 0; pass < passes; pass += 1) {
    const target = new Float32Array(source.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let total = 0;
        let weight = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const sx = Math.max(0, Math.min(width - 1, x + dx));
            const sy = Math.max(0, Math.min(height - 1, y + dy));
            const sampleWeight = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            total += source[sy * width + sx] * sampleWeight;
            weight += sampleWeight;
          }
        }
        target[y * width + x] = total / weight;
      }
    }
    source = target;
  }
  return source;
}

function sampleHeightField(source, width, height, u, v) {
  const x = THREE.MathUtils.clamp(u, 0, 1) * (width - 1);
  const y = (1 - THREE.MathUtils.clamp(v, 0, 1)) * (height - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const top = source[y0 * width + x0] * (1 - tx) + source[y0 * width + x1] * tx;
  const bottom = source[y1 * width + x0] * (1 - tx) + source[y1 * width + x1] * tx;
  return top * (1 - ty) + bottom * ty;
}

function readMapPixels(mapArt) {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = HEIGHT_SAMPLE_WIDTH;
  sampleCanvas.height = Math.round(HEIGHT_SAMPLE_WIDTH * mapArt.naturalHeight / mapArt.naturalWidth);
  const context = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D is unavailable for map relief sampling.');
  context.drawImage(mapArt, 0, 0, sampleCanvas.width, sampleCanvas.height);
  return { width: sampleCanvas.width, height: sampleCanvas.height, pixels: context.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data };
}

function createHeightField(pixels, width, height) {
  const field = new Float32Array(width * height);
  for (let i = 0; i < field.length; i += 1) {
    const offset = i * 4;
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    const brightness = (red + green + blue) / 3;
    const water = blue > red * 1.15 && green > red * 1.35 && blue > green * 1.04;
    const canopy = green > red * 1.07 && green > blue * 1.04;
    const warmRoof = brightness < 150 && red > green * 1.12 && green > blue * 1.04;
    const coolRoof = brightness < 150 && blue > red * 1.3 && blue > green * 1.06;
    field[i] = water ? -0.12 : canopy ? 0.28 : warmRoof || coolRoof ? 0.62 : 0;
  }
  return softenHeightField(field, width, height);
}

function roofKind(red, green, blue) {
  const brightness = (red + green + blue) / 3;
  if (brightness < 190 && red > green * 1.19 && red > blue * 1.2 && red > 58) return 'warm';
  if (brightness < 166 && blue > red * 1.24 && blue > green * 1.04 && blue > 46) return 'cool';
  return null;
}

/** Detect compact roof-colored regions in the raster and turn them into box footprints. */
function detectBuildings(pixels, width, height, softened) {
  const mapHeight = MAP_WIDTH * height / width;
  const kinds = new Uint8Array(width * height);
  for (let i = 0; i < kinds.length; i += 1) {
    const offset = i * 4;
    const kind = roofKind(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
    kinds[i] = kind === 'warm' ? 1 : kind === 'cool' ? 2 : 0;
  }

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const buildings = [];
  for (let start = 0; start < kinds.length; start += 1) {
    if (!kinds[start] || visited[start]) continue;
    const kind = kinds[start];
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;
    let sumXX = 0;
    let sumYY = 0;
    let sumXY = 0;
    let redSum = 0;
    let greenSum = 0;
    let blueSum = 0;

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      sumX += x; sumY += y; sumXX += x * x; sumYY += y * y; sumXY += x * y;
      const offset = index * 4;
      redSum += pixels[offset]; greenSum += pixels[offset + 1]; blueSum += pixels[offset + 2];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const neighbor = ny * width + nx;
          if (kinds[neighbor] !== kind || visited[neighbor]) continue;
          visited[neighbor] = 1;
          queue[tail++] = neighbor;
        }
      }
    }

    const boxWidth = maxX - minX + 1;
    const boxDepth = maxY - minY + 1;
    const boxArea = boxWidth * boxDepth;
    const aspect = Math.max(boxWidth / boxDepth, boxDepth / boxWidth);
    if (tail < 4 || boxWidth < 2 || boxDepth < 2 || boxArea < 6 || boxArea > 220 || aspect > 3.8) continue;

    const cx = sumX / tail;
    const cy = sumY / tail;
    const covarianceX = sumXX / tail - cx * cx;
    const covarianceY = sumYY / tail - cy * cy;
    const covarianceXY = sumXY / tail - cx * cy;
    const angle = 0.5 * Math.atan2(2 * covarianceXY, covarianceX - covarianceY);
    const u = cx / (width - 1);
    const v = cy / (height - 1);
    const pixelToWorld = MAP_WIDTH / width;
    const footprintWidth = THREE.MathUtils.clamp(boxWidth * pixelToWorld * 0.84, 0.72, 4.8);
    const footprintDepth = THREE.MathUtils.clamp(boxDepth * pixelToWorld * 0.84, 0.72, 4.2);
    const baseHeight = sampleHeightField(softened, width, height, u, v) + 0.018;
    const stories = THREE.MathUtils.clamp(0.76 + Math.sqrt(tail) * 0.15, 0.92, 2.35);
    const color = new THREE.Color().setRGB(redSum / tail / 255, greenSum / tail / 255, blueSum / tail / 255, THREE.SRGBColorSpace);
    buildings.push({
      x: (u - 0.5) * MAP_WIDTH,
      y: (0.5 - v) * mapHeight,
      u,
      v,
      width: footprintWidth,
      depth: footprintDepth,
      height: stories,
      baseHeight,
      angle,
      color,
      kind,
      area: tail,
    });
  }

  // Keep the largest roof regions as the distant LOD and cap draw work.
  return buildings.sort((a, b) => b.area - a.area).slice(0, MAX_BUILDINGS);
}

function createTerrainGeometry(width, height, mapHeight, softened) {
  const segmentsX = 288;
  const geometry = new THREE.PlaneGeometry(MAP_WIDTH, mapHeight, segmentsX, Math.round(segmentsX * mapHeight / MAP_WIDTH));
  const vertices = geometry.attributes.position;
  const uvs = geometry.attributes.uv;
  for (let i = 0; i < vertices.count; i += 1) {
    vertices.setZ(i, sampleHeightField(softened, width, height, uvs.getX(i), uvs.getY(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function applyMatrix(instance, index, position, quaternion, scale) {
  const matrix = new THREE.Matrix4().compose(position, quaternion, scale);
  instance.setMatrixAt(index, matrix);
}

function createBuildingInstances(scene, buildings) {
  if (!buildings.length) return;
  const bodyGeometry = new THREE.BoxGeometry(1, 1, 1);
  const roofGeometry = new THREE.BoxGeometry(1, 1, 1);
  const body = new THREE.InstancedMesh(bodyGeometry, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.91 }), buildings.length);
  const roofs = new THREE.InstancedMesh(roofGeometry, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), buildings.length);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const unitScale = new THREE.Vector3();
  for (let i = 0; i < buildings.length; i += 1) {
    const building = buildings[i];
    const rotation = new THREE.Quaternion().setFromAxisAngle(zAxis, building.angle);
    const bodyColor = building.color.clone().multiplyScalar(0.62);
    const roofColor = building.color.clone().multiplyScalar(1.12).clampScalar(0, 1);
    body.setColorAt(i, bodyColor);
    roofs.setColorAt(i, roofColor);
    applyMatrix(body, i,
      new THREE.Vector3(building.x, building.y, building.baseHeight + building.height / 2), rotation,
      new THREE.Vector3(building.width * 0.92, building.depth * 0.92, building.height));
    applyMatrix(roofs, i,
      new THREE.Vector3(building.x, building.y, building.baseHeight + building.height + 0.065), rotation,
      new THREE.Vector3(building.width * 1.02, building.depth * 1.02, 0.13));
  }
  body.instanceMatrix.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  body.castShadow = roofs.castShadow = true;
  body.receiveShadow = roofs.receiveShadow = true;
  body.frustumCulled = roofs.frustumCulled = false;
  scene.add(body, roofs);
}

function createRouteInstances(scene, width, height, softened) {
  const mapHeight = MAP_WIDTH * height / width;
  const controls = ROAD_ROUTE.map(([u, v]) => new THREE.Vector3((u - 0.5) * MAP_WIDTH, (0.5 - v) * mapHeight, sampleHeightField(softened, width, height, u, v) + 0.085));
  const cumulative = [0];
  for (let i = 1; i < controls.length; i += 1) cumulative.push(cumulative[i - 1] + controls[i].distanceTo(controls[i - 1]));
  const totalLength = cumulative.at(-1);
  const pointAt = (distance) => {
    const d = THREE.MathUtils.clamp(distance, 0, totalLength);
    let segment = 1;
    while (segment < cumulative.length - 1 && cumulative[segment] < d) segment += 1;
    const startDistance = cumulative[segment - 1];
    const span = Math.max(0.0001, cumulative[segment] - startDistance);
    return controls[segment - 1].clone().lerp(controls[segment], (d - startDistance) / span);
  };

  const dashLength = 0.76;
  const dashStride = 1.24;
  const dashCount = Math.ceil(totalLength / dashStride);
  const dashGeometry = new THREE.CylinderGeometry(0.085, 0.085, 1, 5, 1, true);
  const dashMaterial = new THREE.MeshBasicMaterial({ color: 0xffdc8c, transparent: true, opacity: 0.96, depthTest: true, depthWrite: false, toneMapped: false });
  const dashes = new THREE.InstancedMesh(dashGeometry, dashMaterial, dashCount);
  const direction = new THREE.Vector3();
  const center = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < dashCount; i += 1) {
    const start = pointAt(i * dashStride);
    const end = pointAt(Math.min(totalLength, i * dashStride + dashLength));
    direction.copy(end).sub(start);
    const length = direction.length();
    if (!length) continue;
    center.copy(start).add(end).multiplyScalar(0.5);
    quat.setFromUnitVectors(up, direction.normalize());
    scale.y = length;
    applyMatrix(dashes, i, center, quat, scale);
  }
  dashes.instanceMatrix.needsUpdate = true;
  dashes.frustumCulled = false;
  dashes.renderOrder = 3;
  scene.add(dashes);

  const endpoint = pointAt(totalLength);
  const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.25, 0), new THREE.MeshBasicMaterial({ color: 0xffe4a2, toneMapped: false }));
  beacon.position.copy(endpoint);
  beacon.position.z += 0.06;
  beacon.renderOrder = 4;
  scene.add(beacon);
}

function createTokenStands(scene, pins, mapWorld, width, height, softened, sampleWidth, sampleHeight) {
  if (!pins.length) return () => {};
  const geometry = new THREE.CylinderGeometry(1.22, 1.42, 0.22, 8, 1);
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.12 });
  const stands = new THREE.InstancedMesh(geometry, material, pins.length);
  stands.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const tokenColors = { diana: 0x90c6d1, sapolino: 0xaac57a, soulrak: 0xb08ad9, mestre: 0xd4ae66 };
  const rotateToMapUp = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  const scale = new THREE.Vector3(1, 1, 1);
  pins.forEach((pin, index) => {
    stands.setColorAt(index, new THREE.Color(tokenColors[pin.dataset.id] || 0xc9a96d));
  });
  stands.castShadow = true;
  stands.receiveShadow = true;
  stands.frustumCulled = false;
  scene.add(stands);

  const syncPins = () => {
    const pixelsPerUnit = mapWorld.clientWidth / MAP_WIDTH;
    const mapHeight = MAP_WIDTH * sampleHeight / sampleWidth;
    pins.forEach((pin, index) => {
      const u = Number.parseFloat(pin.style.left) / 100;
      const v = Number.parseFloat(pin.style.top) / 100;
      if (!Number.isFinite(u) || !Number.isFinite(v)) return;
      const ground = sampleHeightField(softened, sampleWidth, sampleHeight, u, v);
      const position = new THREE.Vector3((u - 0.5) * MAP_WIDTH, (0.5 - v) * mapHeight, ground + 0.13);
      applyMatrix(stands, index, position, rotateToMapUp, scale);
      // The HTML portrait stays draggable; this lift makes it sit on the 3D stand.
      pin.style.setProperty('--pin-lift', `${Math.max(0, ground + 0.25) * pixelsPerUnit}px`);
    });
    stands.instanceMatrix.needsUpdate = true;
  };
  syncPins();
  return syncPins;
}

const LIGHTING = [
  { name: 'Amanhecer', position: [-46, 28, 35], sun: 1.36, color: 0xffbd86, sky: 0xa9bdcf, ground: 0x384034, hemi: 1.05 },
  { name: 'Meio-dia', position: [-28, 58, 72], sun: 1.62, color: 0xffedce, sky: 0xe0e4d4, ground: 0x544538, hemi: 1.26 },
  { name: 'Entardecer', position: [42, 24, 34], sun: 1.28, color: 0xff9d69, sky: 0x98a5bd, ground: 0x3f3027, hemi: 1.08 },
  { name: 'Noite', position: [-38, 14, 42], sun: 0.68, color: 0x9eb6ff, sky: 0x8193b6, ground: 0x252b39, hemi: 0.83 },
];

/**
 * Batch-render terrain, raster-derived building volumes, raised token stands,
 * and a manually traced road route. Nothing is animated continuously: WebGL
 * redraws on resize or when the user changes the light preset.
 * @param {{canvas: HTMLCanvasElement, mapArt: HTMLImageElement, mapWorld: HTMLElement, viewport: HTMLElement, pins?: HTMLElement[], onReady?: () => void}} elements
 * @returns {(() => void) & {syncPins: () => void, setLightingPreset: (index: number) => number, getLightingPreset: () => number}}
 */
export function mountGreenestRelief({ canvas, mapArt, mapWorld, viewport, pins = [], onReady = () => {} }) {
  let renderer;
  let scene;
  let camera;
  let resizeObserver;
  let directionalLight;
  let hemisphereLight;
  let syncTokenStands = () => {};
  let lightingPreset = 1;
  let sampleWidth = 0;
  let sampleHeight = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  let renderFrame = 0;
  let mounted = false;

  const render = () => { if (mounted) renderer.render(scene, camera); };
  const scheduleRender = () => {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      render();
    });
  };
  const resize = () => {
    if (!mounted || !renderer) return;
    // clientWidth/clientHeight ignore the orbiting CSS transform.
    const width = mapWorld.clientWidth;
    const height = mapWorld.clientHeight;
    if (!width || !height) return;
    if (width !== lastWidth || height !== lastHeight) {
      lastWidth = width;
      lastHeight = height;
      renderer.setSize(width, height, false);
      const aspect = width / height;
      camera.left = -MAP_WIDTH / 2;
      camera.right = MAP_WIDTH / 2;
      camera.top = (MAP_WIDTH / aspect) / 2;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      const shadowResolution = width < 720 ? 512 : 1024;
      directionalLight.shadow.mapSize.set(shadowResolution, shadowResolution);
      directionalLight.shadow.map?.dispose();
      directionalLight.shadow.map = null;
      directionalLight.shadow.needsUpdate = true;
    }
    syncTokenStands();
    render();
  };

  const setLightingPreset = (index) => {
    lightingPreset = (index + LIGHTING.length) % LIGHTING.length;
    if (!mounted) return lightingPreset;
    const preset = LIGHTING[lightingPreset];
    directionalLight.position.set(...preset.position);
    directionalLight.color.setHex(preset.color);
    directionalLight.intensity = preset.sun;
    hemisphereLight.color.setHex(preset.sky);
    hemisphereLight.groundColor.setHex(preset.ground);
    hemisphereLight.intensity = preset.hemi;
    directionalLight.shadow.needsUpdate = true;
    render();
    return lightingPreset;
  };

  const mount = () => {
    if (mounted || !mapArt.naturalWidth) return;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x536052, 0.00125);
      const mapHeight = MAP_WIDTH * mapArt.naturalHeight / mapArt.naturalWidth;
      camera = new THREE.OrthographicCamera(-MAP_WIDTH / 2, MAP_WIDTH / 2, mapHeight / 2, -mapHeight / 2, 0.1, 200);
      camera.position.set(0, 0, 100);
      camera.lookAt(0, 0, 0);

      const { width, height, pixels } = readMapPixels(mapArt);
      sampleWidth = width;
      sampleHeight = height;
      const softened = createHeightField(pixels, width, height);
      const texture = new THREE.Texture(mapArt);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
      texture.needsUpdate = true;
      const terrain = new THREE.Mesh(
        createTerrainGeometry(width, height, mapHeight, softened),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.98, metalness: 0 }),
      );
      terrain.receiveShadow = true;
      terrain.castShadow = false;
      terrain.frustumCulled = false;
      scene.add(terrain);

      createBuildingInstances(scene, detectBuildings(pixels, width, height, softened));
      createRouteInstances(scene, width, height, softened);
      syncTokenStands = createTokenStands(scene, pins, mapWorld, MAP_WIDTH, mapHeight, softened, width, height);

      hemisphereLight = new THREE.HemisphereLight(0xe0e4d4, 0x544538, 1.26);
      scene.add(hemisphereLight);
      directionalLight = new THREE.DirectionalLight(0xffedce, 1.62);
      directionalLight.position.set(-28, 58, 72);
      directionalLight.castShadow = true;
      directionalLight.shadow.mapSize.set(mapWorld.clientWidth < 720 ? 512 : 1024, mapWorld.clientWidth < 720 ? 512 : 1024);
      directionalLight.shadow.camera.left = -56;
      directionalLight.shadow.camera.right = 56;
      directionalLight.shadow.camera.top = 42;
      directionalLight.shadow.camera.bottom = -42;
      directionalLight.shadow.camera.near = 0.1;
      directionalLight.shadow.camera.far = 180;
      directionalLight.shadow.bias = -0.0002;
      directionalLight.shadow.normalBias = 0.035;
      directionalLight.shadow.radius = 3;
      scene.add(directionalLight);

      mounted = true;
      viewport.classList.add('webgl-ready');
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(viewport);
      resizeObserver.observe(mapWorld);
      resize();
      setLightingPreset(lightingPreset);
      onReady();
    } catch (error) {
      renderer?.dispose();
      renderer = undefined;
      console.warn('Greenest 3D relief unavailable; showing the illustrated map.', error);
    }
  };

  if (mapArt.complete && mapArt.naturalWidth) mount();
  else mapArt.addEventListener('load', mount, { once: true });

  Object.assign(resize, {
    syncPins: () => { syncTokenStands(); scheduleRender(); },
    setLightingPreset,
    getLightingPreset: () => lightingPreset,
  });
  return resize;
}
