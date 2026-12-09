/* ============================================================================
 * main.ts — isolated R03 preview entry. Modern Three.js only (pinned 0.187),
 * local GLTFLoader/MeshoptDecoder, no CDN, no gameplay imports. It renders one
 * asset or one declarative coherence scene and exposes an explicit ready/error
 * state for Playwright: no sleep-only success.
 * ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';

interface PreviewAsset {
  id: string;
  category: string;
  runtimePath: string;
  castShadow: boolean;
  receiveShadow: boolean;
  requiredExtensions: string[];
  bounds: { min: [number, number, number]; max: [number, number, number]; size: [number, number, number] } | null;
  materialProfile: string;
}

interface SceneInstance {
  id: string;
  assetId?: string;
  blockout?: { size: [number, number, number] };
  position: [number, number, number];
  rotationYDegrees: number;
  scale?: [number, number, number];
}

interface SceneDefinition {
  schemaVersion: 1;
  id: string;
  units: 'meters';
  description?: string;
  instances: SceneInstance[];
  cameraPreset: 'study-three-quarter' | 'study-wide' | 'study-front';
  lightingPreset: 'neutral-studio' | 'summer-afternoon';
  captures?: { id: string; view: PreviewView; lightingPreset: PreviewLighting }[];
}

interface PreviewManifest {
  generatedAt: string;
  assets: PreviewAsset[];
  scenes: SceneDefinition[];
}

type PreviewView = 'study-wide' | 'study-three-quarter' | 'study-front' | 'detail';
type PreviewLighting = 'neutral-studio' | 'summer-afternoon';

interface PreviewStatus {
  status: 'loading' | 'ready' | 'error';
  mode: 'asset' | 'scene';
  id: string;
  variant: string;
  view: PreviewView;
  lighting: PreviewLighting;
  error?: string;
  metadata?: Record<string, unknown>;
}

declare global {
  interface Window {
    __ASSET_PREVIEW_STATUS__?: PreviewStatus;
    __ASSET_PREVIEW_RENDERER__?: string;
  }
}

const status: PreviewStatus = {
  status: 'loading',
  mode: 'asset',
  id: '',
  variant: 'optimized',
  view: 'study-three-quarter',
  lighting: 'neutral-studio',
};
window.__ASSET_PREVIEW_STATUS__ = status;

const params = new URLSearchParams(window.location.search);
const requestedView = params.get('view');
const VIEWS: PreviewView[] = ['study-wide', 'study-three-quarter', 'study-front', 'detail'];
const view: PreviewView = VIEWS.includes(requestedView as PreviewView) ? (requestedView as PreviewView) : 'study-three-quarter';
const requestedLighting = params.get('preset');
const LIGHTING: PreviewLighting[] = ['neutral-studio', 'summer-afternoon'];
const initialLighting: PreviewLighting = LIGHTING.includes(requestedLighting as PreviewLighting)
  ? (requestedLighting as PreviewLighting)
  : 'neutral-studio';
status.view = view;
status.lighting = initialLighting;

const canvas = document.createElement('canvas');
canvas.className = 'preview-canvas';
document.body.appendChild(canvas);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const debugInfo = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
const gpuName =
  debugInfo === null
    ? 'masked'
    : String(renderer.getContext().getParameter(debugInfo.UNMASKED_RENDERER_WEBGL));
window.__ASSET_PREVIEW_RENDERER__ = gpuName;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 500);

const lights: THREE.Light[] = [];
const hemi = new THREE.HemisphereLight(0xbfd8e8, 0x6b6250, 1.15);
scene.add(hemi);
lights.push(hemi);
const key = new THREE.DirectionalLight(0xfff2df, 2.1);
key.position.set(4.5, 7, 4);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.near = 0.5;
key.shadow.camera.far = 40;
key.shadow.camera.left = -12;
key.shadow.camera.right = 12;
key.shadow.camera.top = 12;
key.shadow.camera.bottom = -12;
scene.add(key);
lights.push(key);
const fill = new THREE.DirectionalLight(0x9fb6c8, 0.55);
fill.position.set(-5, 3.5, -3);
scene.add(fill);
lights.push(fill);

const groundMaterial = new THREE.MeshStandardMaterial({ color: 0x8b8273, roughness: 0.95, metalness: 0 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), groundMaterial);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(20, 20, 0x6f6a60, 0x9c9487);
grid.position.y = 0.002;
scene.add(grid);

function buildRuler(): THREE.Group {
  const ruler = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.9 });
  for (let meter = 0; meter <= 10; meter += 1) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.04, meter % 5 === 0 ? 0.5 : 0.25, 0.04), material);
    tick.position.set(meter - 5, tick.geometry.parameters.height / 2, -3.2);
    ruler.add(tick);
  }
  return ruler;
}
const ruler = buildRuler();
scene.add(ruler);

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const assetCache = new Map<string, Promise<THREE.Group>>();

async function loadAsset(manifest: PreviewManifest, assetId: string, variant: string): Promise<THREE.Group> {
  const cacheKey = `${variant}:${assetId}`;
  const cached = assetCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const asset = manifest.assets.find((candidate) => candidate.id === assetId);
  if (asset === undefined) throw new Error(`asset ${assetId} not in preview manifest`);
  const url =
    variant === 'source'
      ? `/preview-source/${encodeURIComponent(assetId)}.glb`
      : `/${asset.runtimePath}`;
  const promise = loader
    .loadAsync(url)
    .then((gltf) => {
      const group = gltf.scene;
      for (const child of group.children) {
        child.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = asset.castShadow;
            object.receiveShadow = asset.receiveShadow;
          }
        });
      }
      if (gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(group);
        mixer.clipAction(gltf.animations[0] as THREE.AnimationClip).play();
        mixer.update(0.5);
      }
      return group;
    })
    .catch((error: Error) => {
      throw new Error(`failed to load ${url}: ${error.message}`);
    });
  assetCache.set(cacheKey, promise);
  return promise;
}

function frameCamera(object: THREE.Object3D, framing: PreviewView): THREE.Box3 {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) throw new Error('loaded object has empty bounds');
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDimension = Math.max(size.x, size.y, size.z, 0.5);
  const distance = (maxDimension / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.45;
  const height = Math.max(size.y, 0.4);
  const positions: Record<PreviewView, [number, number, number]> = {
    'study-front': [0, height * 0.55, distance],
    'study-three-quarter': [distance * 0.72, height * 0.65 + distance * 0.18, distance * 0.72],
    'study-wide': [distance * 0.85, height * 0.9 + distance * 0.28, distance * 0.95],
    detail: [distance * 0.32, height * 0.5, distance * 0.32],
  };
  const [x, y, z] = positions[framing];
  camera.position.set(center.x + x, center.y + y, center.z + z);
  camera.lookAt(center);
  camera.near = Math.max(0.03, distance / 100);
  camera.far = Math.max(60, distance * 6);
  camera.updateProjectionMatrix();
  return box;
}

function applyLighting(preset: PreviewLighting): void {
  status.lighting = preset;
  if (preset === 'summer-afternoon') {
    scene.background = new THREE.Color(0xcfe2ea);
    hemi.color.set(0xbcd6ea);
    hemi.groundColor.set(0x9a8a68);
    hemi.intensity = 1.05;
    key.color.set(0xffd9a8);
    key.intensity = 2.35;
    key.position.set(6, 4.2, 2.4);
    fill.color.set(0x9fb6c8);
    fill.intensity = 0.45;
    renderer.toneMappingExposure = 1.05;
    groundMaterial.color.set(0x9a8a68);
  } else {
    scene.background = new THREE.Color(0xd9d5cc);
    hemi.color.set(0xbfd8e8);
    hemi.groundColor.set(0x6b6250);
    hemi.intensity = 1.15;
    key.color.set(0xfff2df);
    key.intensity = 2.1;
    key.position.set(4.5, 7, 4);
    fill.color.set(0x9fb6c8);
    fill.intensity = 0.55;
    renderer.toneMappingExposure = 1;
    groundMaterial.color.set(0x8b8273);
  }
  key.shadow.needsUpdate = true;
}

async function waitFrames(count: number): Promise<void> {
  for (let frame = 0; frame < count; frame += 1) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
}

function describe(object: THREE.Object3D): Record<string, unknown> {
  let meshes = 0;
  let triangles = 0;
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      meshes += 1;
      const geometry = child.geometry;
      const index = geometry.getIndex();
      const position = geometry.getAttribute('position');
      triangles += Math.floor((index?.count ?? position?.count ?? 0) / 3);
    }
  });
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  return {
    meshes,
    triangles,
    bounds: {
      min: [box.min.x, box.min.y, box.min.z],
      max: [box.max.x, box.max.y, box.max.z],
      size: [size.x, size.y, size.z],
    },
    camera: { position: camera.position.toArray(), fov: camera.fov, near: camera.near, far: camera.far },
    renderer: {
      gpu: gpuName,
      three: THREE.REVISION,
      outputColorSpace: renderer.outputColorSpace,
      toneMapping: renderer.toneMapping,
      exposure: renderer.toneMappingExposure,
    },
    rendererInfo: {
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      drawCalls: renderer.info.render.calls,
      renderedTriangles: renderer.info.render.triangles,
    },
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
}

async function renderAsset(manifest: PreviewManifest): Promise<void> {
  const assetId = params.get('asset') ?? '';
  const variant = params.get('variant') === 'source' ? 'source' : 'optimized';
  status.mode = 'asset';
  status.id = assetId;
  status.variant = variant;
  const asset = manifest.assets.find((candidate) => candidate.id === assetId);
  if (asset === undefined) throw new Error(`unknown asset ${assetId}`);
  applyLighting(initialLighting);
  const object = await loadAsset(manifest, assetId, variant);
  scene.add(object);
  const box = frameCamera(object, view);
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  await waitFrames(3);
  status.metadata = {
    ...describe(object),
    id: assetId,
    variant,
    view,
    lighting: initialLighting,
    sourceBounds: asset.bounds,
    requiredExtensions: asset.requiredExtensions,
    framedBounds: { min: box.min.toArray(), max: box.max.toArray() },
  };
}

async function renderScene(manifest: PreviewManifest): Promise<void> {
  const sceneId = params.get('scene') ?? '';
  const definition = manifest.scenes.find((candidate) => candidate.id === sceneId);
  if (definition === undefined) throw new Error(`unknown scene ${sceneId}`);
  status.mode = 'scene';
  status.id = sceneId;
  status.variant = 'optimized';
  applyLighting(initialLighting);
  const container = new THREE.Group();
  container.name = sceneId;
  for (const instance of definition.instances) {
    let object: THREE.Object3D;
    if (instance.assetId !== undefined) {
      object = cloneSkeleton(await loadAsset(manifest, instance.assetId, 'optimized'));
    } else if (instance.blockout !== undefined) {
      const [x, y, z] = instance.blockout.size;
      const material = new THREE.MeshStandardMaterial({ color: 0xc9c0ad, roughness: 0.9, metalness: 0 });
      object = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), material);
      object.position.y = y / 2;
      object.castShadow = true;
      object.receiveShadow = true;
    } else {
      throw new Error(`instance ${instance.id} has neither assetId nor blockout`);
    }
    object.position.set(instance.position[0], instance.position[1] + object.position.y, instance.position[2]);
    object.rotation.y = (instance.rotationYDegrees * Math.PI) / 180;
    if (instance.scale !== undefined) object.scale.set(instance.scale[0], instance.scale[1], instance.scale[2]);
    container.add(object);
  }
  scene.add(container);
  frameCamera(container, view);
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera);
  await waitFrames(3);
  status.metadata = {
    ...describe(container),
    id: sceneId,
    view,
    lighting: initialLighting,
    instances: definition.instances.length,
  };
}

async function main(): Promise<void> {
  try {
    const response = await fetch('/asset-preview/manifest.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`preview manifest HTTP ${response.status}`);
    const manifest = (await response.json()) as PreviewManifest;
    if (params.get('scene') !== null) await renderScene(manifest);
    else await renderAsset(manifest);
    await waitFrames(2);
    status.status = 'ready';
  } catch (error) {
    status.status = 'error';
    status.error = error instanceof Error ? error.message : String(error);
    document.body.dataset.previewError = status.error;
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

void main();
