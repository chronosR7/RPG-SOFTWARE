import * as THREE from 'three';

const MAP_WIDTH = 100;
const HEIGHT_SAMPLE_WIDTH = 192;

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
  const x = u * (width - 1);
  const y = (1 - v) * (height - 1);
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

function createTerrainGeometry(mapArt) {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = HEIGHT_SAMPLE_WIDTH;
  sampleCanvas.height = Math.round(HEIGHT_SAMPLE_WIDTH * mapArt.naturalHeight / mapArt.naturalWidth);
  const context = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas 2D indisponível para ler o relevo do mapa.');
  context.drawImage(mapArt, 0, 0, sampleCanvas.width, sampleCanvas.height);

  const pixels = context.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
  const field = new Float32Array(sampleCanvas.width * sampleCanvas.height);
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

  const softened = softenHeightField(field, sampleCanvas.width, sampleCanvas.height);
  const mapHeight = MAP_WIDTH * mapArt.naturalHeight / mapArt.naturalWidth;
  const segmentsX = 288;
  const geometry = new THREE.PlaneGeometry(MAP_WIDTH, mapHeight, segmentsX, Math.round(segmentsX * mapHeight / MAP_WIDTH));
  const vertices = geometry.attributes.position;
  const uvs = geometry.attributes.uv;
  for (let i = 0; i < vertices.count; i += 1) {
    vertices.setZ(i, sampleHeightField(softened, sampleCanvas.width, sampleCanvas.height, uvs.getX(i), uvs.getY(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Mount a static, lightweight Three.js relief. It renders only at mount or when
 * the map surface changes size; camera controls are handled by the DOM map layer.
 * @param {{canvas: HTMLCanvasElement, mapArt: HTMLImageElement, mapWorld: HTMLElement, viewport: HTMLElement, onReady?: () => void}} elements
 * @returns {() => void} Resize the renderer after layout/fullscreen changes.
 */
export function mountGreenestRelief({ canvas, mapArt, mapWorld, viewport, onReady = () => {} }) {
  let renderer;
  let scene;
  let camera;
  let resizeObserver;
  let lastWidth = 0;
  let lastHeight = 0;
  let mounted = false;

  const resize = () => {
    if (!mounted || !renderer) return;
    // clientWidth/clientHeight are layout dimensions and ignore the camera's
    // CSS perspective transform, preventing an aspect-ratio jump while orbiting.
    const width = mapWorld.clientWidth;
    const height = mapWorld.clientHeight;
    if (!width || !height || (width === lastWidth && height === lastHeight)) return;
    lastWidth = width;
    lastHeight = height;
    renderer.setSize(width, height, false);
    const aspect = width / height;
    camera.left = -MAP_WIDTH / 2;
    camera.right = MAP_WIDTH / 2;
    camera.top = (MAP_WIDTH / aspect) / 2;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };

  const mount = () => {
    if (mounted || !mapArt.naturalWidth) return;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      scene = new THREE.Scene();
      const mapHeight = MAP_WIDTH * mapArt.naturalHeight / mapArt.naturalWidth;
      camera = new THREE.OrthographicCamera(-MAP_WIDTH / 2, MAP_WIDTH / 2, mapHeight / 2, -mapHeight / 2, 0.1, 200);
      camera.position.set(0, 0, 100);
      camera.lookAt(0, 0, 0);

      const texture = new THREE.Texture(mapArt);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      const terrain = new THREE.Mesh(
        createTerrainGeometry(mapArt),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.98, metalness: 0 }),
      );
      scene.add(terrain);
      scene.add(new THREE.HemisphereLight(0xe5efdc, 0x392d20, 1.35));
      const sun = new THREE.DirectionalLight(0xffe1ac, 1.15);
      sun.position.set(-36, 42, 44);
      scene.add(sun);

      mounted = true;
      viewport.classList.add('webgl-ready');
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(viewport);
      resizeObserver.observe(mapWorld);
      resize();
      onReady();
    } catch (error) {
      renderer?.dispose();
      renderer = undefined;
      console.warn('Greenest 3D relief unavailable; showing the illustrated map.', error);
    }
  };

  if (mapArt.complete && mapArt.naturalWidth) mount();
  else mapArt.addEventListener('load', mount, { once: true });

  return () => {
    resizeObserver?.disconnect();
    renderer?.dispose();
  };
}
