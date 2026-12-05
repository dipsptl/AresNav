import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CollectedSample,
  ComputedRoute,
  LandingZone,
  LayerId,
  MapClickMode,
  NormalizedCoord,
  RouteStrategy,
} from '../types/mars';
import { type HazardAlertState, interpolateAlongRoute } from '../utils/pathfinding';
import {
  buildSmoothTopographyOverlay,
  renderProceduralMarsTerrain,
} from '../utils/marsTerrainTexture';

export interface ScoutRoverState3D {
  active: boolean;
  x: number;
  y: number;
  headingRad: number;
  isClear: boolean;
  progressRatio: number;
  wheelSlipPct: number;
  pitchDeg: number;
  rollDeg: number;
  relayActive: boolean;
  relayModeLabel: string;
  isMoving?: boolean;
}

interface Mars3DTerrainViewportProps {
  zone: LandingZone;
  activeLayers: Record<LayerId, boolean>;
  clickMode: MapClickMode;
  startCoord: NormalizedCoord;
  targetCoord: NormalizedCoord;
  routes: Record<'safest' | 'fastest' | 'science', ComputedRoute>;
  selectedStrategy: 'safest' | 'fastest' | 'science';
  emergencyRoute: ComputedRoute | null;
  hazardAlert: HazardAlertState | null;
  uhfShadowGrid: number[][];
  astronautPos: NormalizedCoord;
  astronautHeadingRad: number;
  eva2Pos?: NormalizedCoord;
  eva2HeadingRad?: number;
  umbilicalShared?: boolean;
  scoutRover?: ScoutRoverState3D;
  manualRoverTrail?: NormalizedCoord[];
  driveRoverActive?: boolean;
  isSimulating: boolean;
  collectedSamples?: CollectedSample[];
  resetSignal: number;
  zoomSignal: { delta: number; seq: number } | null;
  onMapClick: (coord: NormalizedCoord) => void;
  onHoverNormChange?: (coord: NormalizedCoord | null) => void;
}

const WORLD_WIDTH = 40;
const SEGMENTS_X = 256;
const SEGMENTS_Z = 256;

const ROUTE_HEX: Record<RouteStrategy, number> = {
  safest: 0x10b981,
  fastest: 0x06b6d4,
  science: 0xa78bfa,
  emergency: 0xf59e0b,
};

function detectSoftwareWebGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : '';
    const isSoft = /SwiftShader|llvmpipe|Software Rasterizer|Microsoft Basic Render/i.test(
      rendererStr
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return isSoft;
  } catch {
    return false;
  }
}

function sampleElevationBilinear(zone: LandingZone, nx: number, ny: number): number {
  const rows = zone.gridRows;
  const cols = zone.gridCols;
  const gx = Math.max(0, Math.min(cols - 1.0001, nx * cols - 0.5));
  const gy = Math.max(0, Math.min(rows - 1.0001, ny * rows - 0.5));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(cols - 1, c0 + 1);
  const r1 = Math.min(rows - 1, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;

  const e00 = zone.grid[r0][c0].elevationM;
  const e10 = zone.grid[r0][c1].elevationM;
  const e01 = zone.grid[r1][c0].elevationM;
  const e11 = zone.grid[r1][c1].elevationM;

  const top = e00 + (e10 - e00) * tx;
  const bot = e01 + (e11 - e01) * tx;
  return top + (bot - top) * ty;
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(6, 3, 2, 0.72)');
    grad.addColorStop(0.55, 'rgba(6, 3, 2, 0.34)');
    grad.addColorStop(1, 'rgba(6, 3, 2, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLidarFanTexture(isClear: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(28, 128, 8, 28, 128, 224);
    const rgb = isClear ? '45, 212, 191' : '245, 158, 11';
    grad.addColorStop(0, `rgba(${rgb}, 0.62)`);
    grad.addColorStop(0.45, `rgba(${rgb}, 0.28)`);
    grad.addColorStop(0.85, `rgba(${rgb}, 0.08)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(28, 128);
    ctx.arc(28, 128, 224, -0.52, 0.52);
    ctx.closePath();
    ctx.fill();

    // Subtle concentric LiDAR sweep rings
    ctx.strokeStyle = `rgba(${rgb}, 0.36)`;
    ctx.lineWidth = 1.6;
    [76, 132, 188].forEach((r) => {
      ctx.beginPath();
      ctx.arc(28, 128, r, -0.48, 0.48);
      ctx.stroke();
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createScoutRoverModel(shadowTex: THREE.CanvasTexture): {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  lidarMat: THREE.MeshBasicMaterial;
  relayHalo: THREE.Mesh;
} {
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.1), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  group.add(contactShadow);

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.88,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.28,
    metalness: 0.85,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.45,
    metalness: 0.78,
  });
  const wheelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.48,
  });
  const cyanLensMat = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x14b8a6,
    emissiveIntensity: 1.4,
    roughness: 0.18,
    metalness: 0.3,
  });

  // Main warm electronics box (WEB)
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.46), whiteMat);
  chassis.position.set(0, 0.27, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  // Gold Kapton belly insulation foil
  const foilBelt = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.11, 0.48), kaptonMat);
  foilBelt.position.set(0, 0.22, 0);
  foilBelt.castShadow = true;
  group.add(foilBelt);

  // Rear MMRTG nuclear power cylinder
  const rtg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.28, 12), titaniumMat);
  rtg.rotation.z = Math.PI / 2.6;
  rtg.position.set(-0.4, 0.31, 0);
  rtg.castShadow = true;
  group.add(rtg);

  // High-Gain UHF Dish Antenna + Relay Lock Halo
  const dishPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.15, 8), titaniumMat);
  dishPedestal.position.set(-0.2, 0.44, -0.14);
  group.add(dishPedestal);

  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.04, 0.045, 16), whiteMat);
  dish.rotation.z = -0.32;
  dish.position.set(-0.2, 0.52, -0.14);
  dish.castShadow = true;
  group.add(dish);

  const relayHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.3, 28),
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  relayHalo.rotation.x = -Math.PI / 2;
  relayHalo.position.set(0, 0.04, 0);
  relayHalo.visible = false;
  group.add(relayHalo);

  // SuperCam Mast & Optical Head
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.4, 8), whiteMat);
  mast.position.set(0.2, 0.56, 0.12);
  mast.castShadow = true;
  group.add(mast);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.095, 0.15), whiteMat);
  head.position.set(0.22, 0.76, 0.12);
  head.castShadow = true;
  group.add(head);

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 12), cyanLensMat);
  lens.rotation.z = Math.PI / 2;
  lens.position.set(0.29, 0.76, 0.12);
  group.add(lens);

  // Forward Robotic Arm & Coring Turret
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.038, 0.045), titaniumMat);
  arm.position.set(0.42, 0.25, -0.05);
  arm.rotation.z = -0.22;
  group.add(arm);

  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 10), kaptonMat);
  turret.position.set(0.55, 0.22, -0.05);
  group.add(turret);

  // 6 Rocker-Bogie Wheels & Struts
  const wheelGeom = new THREE.CylinderGeometry(0.115, 0.115, 0.095, 16);
  wheelGeom.rotateX(Math.PI / 2);
  const strutGeom = new THREE.BoxGeometry(0.03, 0.2, 0.03);

  const wheelXs = [-0.28, 0.0, 0.28];
  const wheelZs = [-0.29, 0.29];
  for (const wx of wheelXs) {
    for (const wz of wheelZs) {
      const wheel = new THREE.Mesh(wheelGeom, wheelMat);
      wheel.position.set(wx, 0.115, wz);
      wheel.castShadow = true;
      wheel.receiveShadow = true;
      group.add(wheel);
      wheels.push(wheel);

      const strut = new THREE.Mesh(strutGeom, titaniumMat);
      strut.position.set(wx * 0.9, 0.19, wz * 0.85);
      strut.rotation.x = wz > 0 ? -0.35 : 0.35;
      group.add(strut);
    }
  }

  // Forward Glowing LiDAR Scan Cone grounded on surface ahead (+X)
  const lidarTex = createLidarFanTexture(true);
  const lidarMat = new THREE.MeshBasicMaterial({
    map: lidarTex,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lidarPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.7), lidarMat);
  lidarPlane.rotation.x = -Math.PI / 2;
  lidarPlane.position.set(1.65, 0.08, 0);
  group.add(lidarPlane);

  return { group, wheels, lidarMat, relayHalo };
}

function createAstronautModel(
  accentHex: number,
  shadowTex: THREE.CanvasTexture
): THREE.Group {
  const group = new THREE.Group();

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.7, 0.7),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  const ringHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.32, 24),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ringHalo.rotation.x = -Math.PI / 2;
  ringHalo.position.y = 0.035;
  group.add(ringHalo);

  const suitMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.52,
    metalness: 0.12,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.42,
    roughness: 0.35,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.14,
    metalness: 0.92,
  });
  const plssMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.45,
    metalness: 0.35,
  });

  // Boots + Legs
  for (const lz of [-0.07, 0.07]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.16, 4, 8), suitMat);
    leg.position.set(0, 0.14, lz);
    leg.castShadow = true;
    group.add(leg);
  }

  // Torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.16, 6, 12), suitMat);
  torso.position.set(0, 0.34, 0);
  torso.castShadow = true;
  group.add(torso);

  // Colored collar trim
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 8, 16), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.45, 0);
  group.add(collar);

  // PLSS Life-Support Backpack (-X)
  const plss = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.25, 0.18), plssMat);
  plss.position.set(-0.12, 0.37, 0);
  plss.castShadow = true;
  group.add(plss);

  // Helmet + Reflective Gold Visor facing +X
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 12), suitMat);
  helmet.position.set(0.01, 0.53, 0);
  helmet.castShadow = true;
  group.add(helmet);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), visorMat);
  visor.position.set(0.042, 0.53, 0);
  group.add(visor);

  return group;
}

export const Mars3DTerrainViewport: React.FC<Mars3DTerrainViewportProps> = ({
  zone,
  activeLayers,
  clickMode,
  startCoord,
  targetCoord,
  routes,
  selectedStrategy,
  emergencyRoute,
  hazardAlert,
  uhfShadowGrid,
  astronautPos,
  astronautHeadingRad,
  eva2Pos,
  eva2HeadingRad = 0,
  umbilicalShared = false,
  scoutRover,
  manualRoverTrail = [],
  driveRoverActive = false,
  isSimulating,
  collectedSamples = [],
  resetSignal,
  zoomSignal,
  onMapClick,
  onHoverNormChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Mutable live refs for 60fps animation frame reads with zero React/Three scene rebuilds
  const livePropsRef = useRef({
    astronautPos,
    astronautHeadingRad,
    eva2Pos,
    eva2HeadingRad,
    umbilicalShared,
    scoutRover,
    manualRoverTrail,
    driveRoverActive,
    isSimulating,
    hazardAlert,
    selectedStrategy,
    routes,
    emergencyRoute,
    clickMode,
    onMapClick,
    onHoverNormChange,
  });
  livePropsRef.current = {
    astronautPos,
    astronautHeadingRad,
    eva2Pos,
    eva2HeadingRad,
    umbilicalShared,
    scoutRover,
    manualRoverTrail,
    driveRoverActive,
    isSimulating,
    hazardAlert,
    selectedStrategy,
    routes,
    emergencyRoute,
    clickMode,
    onMapClick,
    onHoverNormChange,
  };

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const worldDepthRef = useRef<number>(
    WORLD_WIDTH * (zone.mapHeightKm / Math.max(0.1, zone.mapWidthKm))
  );
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const terrainMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const overlayTexRef = useRef<THREE.CanvasTexture | null>(null);
  const routeGroupRef = useRef<THREE.Group | null>(null);
  const markerGroupRef = useRef<THREE.Group | null>(null);
  const trailGroupRef = useRef<THREE.Group | null>(null);
  const lidarTexOkRef = useRef<THREE.CanvasTexture | null>(null);
  const lidarTexWarnRef = useRef<THREE.CanvasTexture | null>(null);

  // Heightfield query aligned 1:1 to vertex displacement
  const heightfieldQueryRef = useRef<(nx: number, ny: number) => number>(() => 0);

  // Main Three.js scene initialization (rebuilds only when zone changes)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGl();
    const worldDepth = WORLD_WIDTH * (zone.mapHeightKm / Math.max(0.1, zone.mapWidthKm));
    worldDepthRef.current = worldDepth;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x130907);
    scene.fog = new THREE.FogExp2(0x150a08, 0.0065);

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.25, 220);
    camera.position.set(0, 22.5, 24.5);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // Mandatory RoomEnvironment IBL
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Realistic Martian Atmosphere Lighting (NW Sunlight + Dusty Sky Bounce + Cool Rim)
    const hemiLight = new THREE.HemisphereLight(0xf6b995, 0x3b1a10, 0.62);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.45);
    sunLight.position.set(-28, 22, -18);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.camera.left = -26;
      sunLight.shadow.camera.right = 26;
      sunLight.shadow.camera.top = 20;
      sunLight.shadow.camera.bottom = -20;
      sunLight.shadow.camera.near = 6;
      sunLight.shadow.camera.far = 85;
      sunLight.shadow.bias = -0.0004;
      sunLight.shadow.normalBias = 0.025;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.34);
    rimLight.position.set(22, 11, 20);
    scene.add(rimLight);

    // OrbitControls locked cleanly to 30°–75° pitch above horizon & smooth crater zoom
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.2, 0);
    controls.enableRotate = true;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.minPolarAngle = THREE.MathUtils.degToRad(15); // ~75° pitch
    controls.maxPolarAngle = THREE.MathUtils.degToRad(62); // ~28° pitch
    controls.minDistance = 3.2;
    controls.maxDistance = 48;
    controls.update();
    controlsRef.current = controls;

    // Elevation normalization & high-density 256x256 PlaneGeometry displacement
    let minElev = Infinity;
    let maxElev = -Infinity;
    for (let r = 0; r < zone.gridRows; r++) {
      for (let c = 0; c < zone.gridCols; c++) {
        const e = zone.grid[r][c].elevationM;
        if (e < minElev) minElev = e;
        if (e > maxElev) maxElev = e;
      }
    }
    const elevSpan = Math.max(80, maxElev - minElev);
    const verticalScale =
      THREE.MathUtils.clamp(3.85 / elevSpan, 0.004, 0.03) *
      (zone.id === 'valles' ? 1.15 : 1.0);
    const baseElev = minElev;

    const elevArray = new Float32Array((SEGMENTS_X + 1) * (SEGMENTS_Z + 1));
    const terrainGeom = new THREE.PlaneGeometry(
      WORLD_WIDTH,
      worldDepth,
      SEGMENTS_X,
      SEGMENTS_Z
    );
    terrainGeom.rotateX(-Math.PI / 2);

    const posAttr = terrainGeom.attributes.position as THREE.BufferAttribute;
    let minWorldY = Infinity;
    for (let i = 0; i < posAttr.count; i++) {
      const wx = posAttr.getX(i);
      const wz = posAttr.getZ(i);
      const nx = THREE.MathUtils.clamp(wx / WORLD_WIDTH + 0.5, 0, 1);
      const ny = THREE.MathUtils.clamp(wz / worldDepth + 0.5, 0, 1);
      const elevM = sampleElevationBilinear(zone, nx, ny);
      const wy = (elevM - baseElev) * verticalScale;
      posAttr.setY(i, wy);
      elevArray[i] = wy;
      if (wy < minWorldY) minWorldY = wy;
    }
    posAttr.needsUpdate = true;
    terrainGeom.computeVertexNormals();

    // Fast bilinear height lookup matching the exact 256x256 displaced mesh
    const queryHeightAt = (nx: number, ny: number): number => {
      const cx = THREE.MathUtils.clamp(nx, 0, 1) * SEGMENTS_X;
      const cz = THREE.MathUtils.clamp(ny, 0, 1) * SEGMENTS_Z;
      const ix0 = Math.min(SEGMENTS_X, Math.floor(cx));
      const iz0 = Math.min(SEGMENTS_Z, Math.floor(cz));
      const ix1 = Math.min(SEGMENTS_X, ix0 + 1);
      const iz1 = Math.min(SEGMENTS_Z, iz0 + 1);
      const tx = cx - ix0;
      const tz = cz - iz0;
      const stride = SEGMENTS_X + 1;
      const y00 = elevArray[iz0 * stride + ix0];
      const y10 = elevArray[iz0 * stride + ix1];
      const y01 = elevArray[iz1 * stride + ix0];
      const y11 = elevArray[iz1 * stride + ix1];
      const top = y00 + (y10 - y00) * tx;
      const bot = y01 + (y11 - y01) * tx;
      return top + (bot - top) * tz;
    };
    heightfieldQueryRef.current = queryHeightAt;

    // Build initial crisp fallback texture from renderProceduralMarsTerrain immediately,
    // then drape exact NASA satellite image once decoded (zero blank frame)
    const compositeCanvas = document.createElement('canvas');
    compositeCanvas.width = 1600;
    compositeCanvas.height = 900;
    renderProceduralMarsTerrain(compositeCanvas, zone);

    const satelliteTexture = new THREE.CanvasTexture(compositeCanvas);
    satelliteTexture.colorSpace = THREE.SRGBColorSpace;
    satelliteTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // Build micro-surface bump map from luminance so craters & ridges catch crisp raking light
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = 1024;
    bumpCanvas.height = 576;
    const bumpCtx = bumpCanvas.getContext('2d');
    const bumpTexture = new THREE.CanvasTexture(bumpCanvas);

    const terrainMat = new THREE.MeshStandardMaterial({
      map: satelliteTexture,
      bumpMap: bumpTexture,
      bumpScale: 0.085,
      roughness: 0.91,
      metalness: 0.04,
    });
    terrainMatRef.current = terrainMat;

    const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
    terrainMesh.receiveShadow = !isSoftwareGl;
    terrainMesh.castShadow = !isSoftwareGl;
    scene.add(terrainMesh);
    terrainMeshRef.current = terrainMesh;

    // Decode exact NASA satellite orbital photo and upload to terrain + bump map
    let cancelled = false;
    const satImg = new Image();
    satImg.crossOrigin = 'anonymous';
    satImg.onload = () => {
      if (cancelled) return;
      const cctx = compositeCanvas.getContext('2d');
      if (cctx) {
        cctx.clearRect(0, 0, compositeCanvas.width, compositeCanvas.height);
        cctx.drawImage(satImg, 0, 0, compositeCanvas.width, compositeCanvas.height);
        satelliteTexture.needsUpdate = true;
      }
      if (bumpCtx) {
        bumpCtx.drawImage(satImg, 0, 0, bumpCanvas.width, bumpCanvas.height);
        bumpTexture.needsUpdate = true;
      }
    };
    satImg.src = zone.imageUrl;

    // Natural Martian regolith ground apron + subtle dark basalt skirt frame
    const apronMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshStandardMaterial({
        color: 0x26120d,
        roughness: 0.96,
        metalness: 0.02,
      })
    );
    apronMesh.rotation.x = -Math.PI / 2;
    apronMesh.position.y = minWorldY - 0.38;
    apronMesh.receiveShadow = !isSoftwareGl;
    scene.add(apronMesh);

    const skirtBox = new THREE.Mesh(
      new THREE.BoxGeometry(WORLD_WIDTH + 0.14, 0.72, worldDepth + 0.14),
      new THREE.MeshStandardMaterial({
        color: 0x1b0d09,
        roughness: 0.95,
        metalness: 0.05,
      })
    );
    skirtBox.position.y = minWorldY - 0.16;
    scene.add(skirtBox);

    // Dynamic Route, Marker, and Rover Trail Groups
    const routeGroup = new THREE.Group();
    scene.add(routeGroup);
    routeGroupRef.current = routeGroup;

    const markerGroup = new THREE.Group();
    scene.add(markerGroup);
    markerGroupRef.current = markerGroup;

    const trailGroup = new THREE.Group();
    scene.add(trailGroup);
    trailGroupRef.current = trailGroup;

    // Shared Contact Shadow & LiDAR Textures
    const contactShadowTex = createContactShadowTexture();
    const lidarOkTex = createLidarFanTexture(true);
    const lidarWarnTex = createLidarFanTexture(false);
    lidarTexOkRef.current = lidarOkTex;
    lidarTexWarnRef.current = lidarWarnTex;

    // Composite 3D Perseverance Scout Rover
    const roverRig = createScoutRoverModel(contactShadowTex);
    scene.add(roverRig.group);

    // Composite 3D EVA-1 & EVA-2 Astronauts
    const eva1Rig = createAstronautModel(0x38bdf8, contactShadowTex);
    scene.add(eva1Rig);

    const eva2Rig = createAstronautModel(0x10b981, contactShadowTex);
    scene.add(eva2Rig);

    // EVA-1 ↔ EVA-2 Buddy Tether Line
    const tetherGeom = new THREE.BufferGeometry();
    const tetherPositions = new Float32Array(2 * 3);
    tetherGeom.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
    const tetherMat = new THREE.LineBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.85,
    });
    const tetherLine = new THREE.Line(tetherGeom, tetherMat);
    scene.add(tetherLine);

    // Pointer Interaction (Raycasting for Click-to-Waypoint & Hover Probe Readout)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos: { x: number; y: number } | null = null;
    let lastHoverEmit = 0;

    const raycastTerrain = (clientX: number, clientY: number): NormalizedCoord | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(terrainMesh, false);
      if (hits.length === 0) return null;
      const p = hits[0].point;
      const nx = THREE.MathUtils.clamp(p.x / WORLD_WIDTH + 0.5, 0.01, 0.99);
      const ny = THREE.MathUtils.clamp(p.z / worldDepth + 0.5, 0.01, 0.99);
      return { x: nx, y: ny };
    };

    const onDomPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onDomPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverEmit < 65) return;
      lastHoverEmit = now;
      const norm = raycastTerrain(e.clientX, e.clientY);
      livePropsRef.current.onHoverNormChange?.(norm);
    };

    const onDomPointerLeave = () => {
      livePropsRef.current.onHoverNormChange?.(null);
    };

    const onDomPointerUp = (e: PointerEvent) => {
      if (!downPos) return;
      const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (dist < 5 && livePropsRef.current.clickMode !== 'inspect') {
        const norm = raycastTerrain(e.clientX, e.clientY);
        if (norm) {
          livePropsRef.current.onMapClick(norm);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onDomPointerDown);
    renderer.domElement.addEventListener('pointermove', onDomPointerMove);
    renderer.domElement.addEventListener('pointerleave', onDomPointerLeave);
    renderer.domElement.addEventListener('pointerup', onDomPointerUp);

    // ResizeObserver for clean container resizing
    const resizeObs = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(container);

    // Pre-allocated scratch helpers (zero per-frame heap allocations)
    const normToWorld = (nx: number, ny: number, target: THREE.Vector3): void => {
      target.set(
        (nx - 0.5) * WORLD_WIDTH,
        queryHeightAt(nx, ny),
        (ny - 0.5) * worldDepth
      );
    };
    const scratchEva1 = new THREE.Vector3();
    const scratchEva2 = new THREE.Vector3();
    const scratchRover = new THREE.Vector3();

    const glCtx = isSoftwareGl ? renderer.getContext() : null;
    const afterDraw = (fn: () => void) => {
      if (!isSoftwareGl || !glCtx) {
        rafId = requestAnimationFrame(fn);
        return;
      }
      const gl2 = glCtx as WebGL2RenderingContext;
      if (typeof gl2.fenceSync === 'function') {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        glCtx.flush();
        const check = () => {
          if (cancelled) {
            if (sync) gl2.deleteSync(sync);
            return;
          }
          const st = sync
            ? gl2.clientWaitSync(sync, 0, 0)
            : gl2.ALREADY_SIGNALED;
          if (st === gl2.TIMEOUT_EXPIRED) {
            timeoutId = window.setTimeout(check, 20);
          } else {
            if (sync) gl2.deleteSync(sync);
            timeoutId = window.setTimeout(() => {
              if (!cancelled) fn();
            }, 80);
          }
        };
        timeoutId = window.setTimeout(check, 20);
      } else {
        timeoutId = window.setTimeout(fn, 80);
      }
    };

    let rafId = 0;
    let timeoutId = 0;
    let lastTime = performance.now();

    const animate = () => {
      if (cancelled) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const props = livePropsRef.current;

      // Ground & orient EVA-1 Astronaut
      normToWorld(props.astronautPos.x, props.astronautPos.y, scratchEva1);
      eva1Rig.position.copy(scratchEva1);
      eva1Rig.rotation.y = -props.astronautHeadingRad;

      // Ground & orient EVA-2 Astronaut + Buddy Tether
      if (props.eva2Pos) {
        eva2Rig.visible = true;
        normToWorld(props.eva2Pos.x, props.eva2Pos.y, scratchEva2);
        eva2Rig.position.copy(scratchEva2);
        eva2Rig.rotation.y = -(props.eva2HeadingRad ?? props.astronautHeadingRad);

        tetherLine.visible = Boolean(props.umbilicalShared) || scratchEva1.distanceTo(scratchEva2) < 3.6;
        if (tetherLine.visible) {
          const posArr = tetherGeom.attributes.position as THREE.BufferAttribute;
          posArr.setXYZ(0, scratchEva1.x, scratchEva1.y + 0.34, scratchEva1.z);
          posArr.setXYZ(1, scratchEva2.x, scratchEva2.y + 0.34, scratchEva2.z);
          posArr.needsUpdate = true;
          tetherMat.color.setHex(props.umbilicalShared ? 0x38bdf8 : 0x2dd4bf);
        }
      } else {
        eva2Rig.visible = false;
        tetherLine.visible = false;
      }

      // Ground, tilt to terrain slope, & spin wheels of 3D Perseverance Scout Rover
      if (props.scoutRover && (props.scoutRover.active || props.driveRoverActive)) {
        roverRig.group.visible = true;
        const rx = props.scoutRover.x;
        const ry = props.scoutRover.y;
        normToWorld(rx, ry, scratchRover);
        roverRig.group.position.copy(scratchRover);

        // Compute terrain-aligned pitch and roll along heading vector
        const h = props.scoutRover.headingRad;
        const eps = 0.012;
        const cosH = Math.cos(h);
        const sinH = Math.sin(h);
        const hFwd = queryHeightAt(rx + cosH * eps, ry + sinH * eps);
        const hBack = queryHeightAt(rx - cosH * eps, ry - sinH * eps);
        const hRight = queryHeightAt(rx - sinH * eps, ry + cosH * eps);
        const hLeft = queryHeightAt(rx + sinH * eps, ry - cosH * eps);

        const spanFwd = Math.max(0.05, 2 * eps * Math.hypot(cosH * WORLD_WIDTH, sinH * worldDepth));
        const spanLat = Math.max(0.05, 2 * eps * Math.hypot(-sinH * WORLD_WIDTH, cosH * worldDepth));

        const pitch = Math.atan2(hFwd - hBack, spanFwd);
        const roll = Math.atan2(hLeft - hRight, spanLat);

        roverRig.group.rotation.order = 'YXZ';
        roverRig.group.rotation.y = -h;
        roverRig.group.rotation.x = roll;
        roverRig.group.rotation.z = pitch;

        // Spin all 6 rocker-bogie wheels during traversal
        if (props.scoutRover.isMoving || props.isSimulating) {
          for (let w = 0; w < roverRig.wheels.length; w++) {
            roverRig.wheels[w].rotation.z -= dt * 4.2;
          }
        }

        // Update LiDAR scan cone tint + relay lock ring
        const wantTex = props.scoutRover.isClear ? lidarOkTex : lidarWarnTex;
        if (roverRig.lidarMat.map !== wantTex) {
          roverRig.lidarMat.map = wantTex;
          roverRig.lidarMat.needsUpdate = true;
        }
        roverRig.relayHalo.visible = Boolean(props.scoutRover.relayActive);
      } else {
        roverRig.group.visible = false;
      }

      controls.update();
      renderer.render(scene, camera);
      afterDraw(animate);
    };

    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      resizeObs.disconnect();

      renderer.domElement.removeEventListener('pointerdown', onDomPointerDown);
      renderer.domElement.removeEventListener('pointermove', onDomPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onDomPointerLeave);
      renderer.domElement.removeEventListener('pointerup', onDomPointerUp);

      controls.dispose();
      envTarget.dispose();
      satelliteTexture.dispose();
      bumpTexture.dispose();
      if (overlayTexRef.current) {
        overlayTexRef.current.dispose();
        overlayTexRef.current = null;
      }
      contactShadowTex.dispose();
      lidarOkTex.dispose();
      lidarWarnTex.dispose();

      disposeObjectSubtree(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }

      controlsRef.current = null;
      cameraRef.current = null;
      terrainMeshRef.current = null;
      terrainMatRef.current = null;
      routeGroupRef.current = null;
      markerGroupRef.current = null;
      trailGroupRef.current = null;
    };
  }, [zone]);

  // Apply subtle optional telemetry overlay tint onto satellite texture if topography/weather/radiation toggled
  useEffect(() => {
    const mat = terrainMatRef.current;
    if (!mat) return;

    const anyOverlay =
      activeLayers.topography ||
      activeLayers.weather ||
      activeLayers.radiation ||
      Boolean(hazardAlert?.active);

    if (!anyOverlay) {
      if (mat.emissiveMap) {
        mat.emissiveMap = null;
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.needsUpdate = true;
      }
      return;
    }

    const ovCanvas = document.createElement('canvas');
    ovCanvas.width = 640;
    ovCanvas.height = 360;
    const octx = ovCanvas.getContext('2d');
    if (!octx) return;

    if (activeLayers.topography) {
      const topo = buildSmoothTopographyOverlay(zone, uhfShadowGrid);
      octx.save();
      octx.globalAlpha = 0.55;
      octx.drawImage(topo, 0, 0, ovCanvas.width, ovCanvas.height);
      octx.restore();
    }

    if (activeLayers.weather || hazardAlert?.active) {
      const df = zone.dustFront;
      const cx = df.centerX * ovCanvas.width;
      const cy = df.centerY * ovCanvas.height;
      const rx = df.radiusX * ovCanvas.width * (hazardAlert?.active ? 1.25 : 1);
      const ry = df.radiusY * ovCanvas.height * (hazardAlert?.active ? 1.25 : 1);
      octx.save();
      octx.translate(cx, cy);
      octx.rotate(df.angleRad);
      const grad = octx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
      grad.addColorStop(0, hazardAlert?.active ? 'rgba(249, 115, 22, 0.36)' : 'rgba(251, 146, 60, 0.24)');
      grad.addColorStop(1, 'rgba(251, 146, 60, 0)');
      octx.fillStyle = grad;
      octx.beginPath();
      octx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      octx.fill();
      octx.restore();
    }

    if (activeLayers.radiation) {
      zone.radiationZones.forEach((rz) => {
        const cx = rz.centerX * ovCanvas.width;
        const cy = rz.centerY * ovCanvas.height;
        const r = rz.radius * ovCanvas.width;
        const grad = octx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
        grad.addColorStop(0, 'rgba(245, 158, 11, 0.28)');
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        octx.fillStyle = grad;
        octx.beginPath();
        octx.arc(cx, cy, r, 0, Math.PI * 2);
        octx.fill();
      });
    }

    if (overlayTexRef.current) {
      overlayTexRef.current.dispose();
    }
    const ovTex = new THREE.CanvasTexture(ovCanvas);
    ovTex.colorSpace = THREE.SRGBColorSpace;
    overlayTexRef.current = ovTex;

    mat.emissiveMap = ovTex;
    mat.emissive.setHex(0xffffff);
    mat.emissiveIntensity = 0.65;
    mat.needsUpdate = true;
  }, [zone, activeLayers, uhfShadowGrid, hazardAlert]);

  // Rebuild grounded 3D A* routes whenever strategy, waypoints, or emergency route updates
  useEffect(() => {
    const group = routeGroupRef.current;
    if (!group) return;
    disposeObjectSubtree(group);
    group.clear();

    const queryH = heightfieldQueryRef.current;
    const worldDepth = worldDepthRef.current;

    const buildRouteTube = (
      route: ComputedRoute,
      colorHex: number,
      radius: number,
      opacity: number,
      hoverY: number
    ) => {
      if (route.points.length < 2) return;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < route.points.length; i++) {
        const p = route.points[i];
        pts.push(
          new THREE.Vector3(
            (p.x - 0.5) * WORLD_WIDTH,
            queryH(p.x, p.y) + hoverY,
            (p.y - 0.5) * worldDepth
          )
        );
      }
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25);
      const tubularSegs = Math.min(220, Math.max(40, pts.length * 3));
      const tubeGeom = new THREE.TubeGeometry(curve, tubularSegs, radius, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: opacity > 0.7 ? 1.1 : 0.45,
        roughness: 0.3,
        metalness: 0.1,
        transparent: opacity < 1,
        opacity,
      });
      const mesh = new THREE.Mesh(tubeGeom, tubeMat);
      group.add(mesh);
    };

    const strategies: ('safest' | 'fastest' | 'science')[] = ['safest', 'fastest', 'science'];
    for (const s of strategies) {
      const isPrimary = !hazardAlert?.active && selectedStrategy === s;
      buildRouteTube(
        routes[s],
        ROUTE_HEX[s],
        isPrimary ? 0.085 : 0.036,
        isPrimary ? 0.96 : 0.4,
        isPrimary ? 0.11 : 0.06
      );
    }

    if (hazardAlert?.active && emergencyRoute) {
      buildRouteTube(emergencyRoute, ROUTE_HEX.emergency, 0.105, 0.98, 0.13);
    }
  }, [zone, routes, selectedStrategy, emergencyRoute, hazardAlert]);

  // Rebuild grounded Start Base, Waypoint, Science & Shelter 3D markers
  useEffect(() => {
    const group = markerGroupRef.current;
    if (!group) return;
    disposeObjectSubtree(group);
    group.clear();

    const queryH = heightfieldQueryRef.current;
    const worldDepth = worldDepthRef.current;

    const placeAt = (nx: number, ny: number, obj: THREE.Object3D) => {
      obj.position.set(
        (nx - 0.5) * WORLD_WIDTH,
        queryH(nx, ny),
        (ny - 0.5) * worldDepth
      );
      group.add(obj);
    };

    // Start Base Habitat Dome + UHF Mast
    const baseGroup = new THREE.Group();
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.52, 0.08, 16),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.4 })
    );
    pad.position.y = 0.04;
    pad.castShadow = true;
    baseGroup.add(pad);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.25 })
    );
    dome.position.y = 0.08;
    dome.castShadow = true;
    baseGroup.add(dome);

    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.025, 0.65, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 })
    );
    mast.position.set(0.24, 0.34, -0.15);
    baseGroup.add(mast);

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 10, 10),
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 1.8,
      })
    );
    beacon.position.set(0.24, 0.68, -0.15);
    baseGroup.add(beacon);
    placeAt(startCoord.x, startCoord.y, baseGroup);

    // Target Waypoint Spire
    const wpGroup = new THREE.Group();
    const wpRing = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.36, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    wpRing.rotation.x = -Math.PI / 2;
    wpRing.position.y = 0.04;
    wpGroup.add(wpRing);

    const wpCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.42, 6),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.2,
      })
    );
    wpCone.rotation.x = Math.PI;
    wpCone.position.y = 0.38;
    wpGroup.add(wpCone);
    placeAt(targetCoord.x, targetCoord.y, wpGroup);

    // Science & Ice POIs
    if (activeLayers.science) {
      zone.scienceTargets.forEach((sci) => {
        const isCollected = collectedSamples.some((s) => s.targetId === sci.id);
        const col = isCollected
          ? 0x10b981
          : sci.kind === 'water_ice'
          ? 0x38bdf8
          : 0xa78bfa;
        const g = new THREE.Group();
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.14, 0),
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.85,
            roughness: 0.25,
          })
        );
        gem.position.y = 0.28;
        gem.castShadow = true;
        g.add(gem);
        placeAt(sci.x, sci.y, g);
      });
    }

    // Lava-Tube Shelters
    if (activeLayers.radiation || hazardAlert?.active) {
      zone.shelters.forEach((shelter) => {
        const isTarget =
          hazardAlert?.active && emergencyRoute?.targetShelter?.id === shelter.id;
        const col = isTarget ? 0xf59e0b : 0x10b981;
        const g = new THREE.Group();
        const arch = new THREE.Mesh(
          new THREE.TorusGeometry(0.24, 0.055, 8, 18, Math.PI),
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: isTarget ? 1.4 : 0.65,
          })
        );
        arch.position.y = 0.06;
        g.add(arch);
        placeAt(shelter.x, shelter.y, g);
      });
    }
  }, [
    zone,
    startCoord,
    targetCoord,
    activeLayers.science,
    activeLayers.radiation,
    hazardAlert,
    emergencyRoute,
    collectedSamples,
  ]);

  // Rebuild dual Rocker-Bogie tire track ribbons along the 3D surface
  useEffect(() => {
    const group = trailGroupRef.current;
    if (!group) return;
    disposeObjectSubtree(group);
    group.clear();

    if (!scoutRover) return;
    const activeRoute =
      hazardAlert?.active && emergencyRoute ? emergencyRoute : routes[selectedStrategy];

    const samples: { x: number; y: number }[] = [];
    if (manualRoverTrail.length >= 2) {
      const recent = manualRoverTrail.slice(-42);
      for (const p of recent) samples.push(p);
      samples.push({ x: scoutRover.x, y: scoutRover.y });
    } else if (scoutRover.active && scoutRover.progressRatio > 0.01) {
      const span = Math.min(0.28, scoutRover.progressRatio);
      const steps = 26;
      for (let i = 0; i <= steps; i++) {
        const t = Math.max(0, scoutRover.progressRatio - span * (1 - i / steps));
        const pt = interpolateAlongRoute(activeRoute, t);
        samples.push({ x: pt.x, y: pt.y });
      }
    }

    if (samples.length < 2) return;
    const queryH = heightfieldQueryRef.current;
    const worldDepth = worldDepthRef.current;
    const halfGauge = 0.29;

    const leftPts: THREE.Vector3[] = [];
    const rightPts: THREE.Vector3[] = [];

    for (let i = 0; i < samples.length; i++) {
      const curr = samples[i];
      const next = samples[i + 1] ?? samples[i];
      const prev = samples[i - 1] ?? curr;
      const dx = (next.x - prev.x) * WORLD_WIDTH;
      const dz = (next.y - prev.y) * worldDepth;
      const len = Math.hypot(dx, dz) || 1;
      const perpX = (-dz / len) * halfGauge;
      const perpZ = (dx / len) * halfGauge;

      const cx = (curr.x - 0.5) * WORLD_WIDTH;
      const cz = (curr.y - 0.5) * worldDepth;

      const lnx = THREE.MathUtils.clamp((cx + perpX) / WORLD_WIDTH + 0.5, 0, 1);
      const lny = THREE.MathUtils.clamp((cz + perpZ) / worldDepth + 0.5, 0, 1);
      const rnx = THREE.MathUtils.clamp((cx - perpX) / WORLD_WIDTH + 0.5, 0, 1);
      const rny = THREE.MathUtils.clamp((cz - perpZ) / worldDepth + 0.5, 0, 1);

      leftPts.push(new THREE.Vector3(cx + perpX, queryH(lnx, lny) + 0.035, cz + perpZ));
      rightPts.push(new THREE.Vector3(cx - perpX, queryH(rnx, rny) + 0.035, cz - perpZ));
    }

    const trackMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
    });

    const leftLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(leftPts),
      trackMat
    );
    const rightLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(rightPts),
      trackMat
    );
    group.add(leftLine);
    group.add(rightLine);
  }, [zone, scoutRover, manualRoverTrail, routes, selectedStrategy, emergencyRoute, hazardAlert]);

  // Handle Reset View button from parent toolbar
  useEffect(() => {
    if (resetSignal === 0) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.set(0, 22.5, 24.5);
    controls.target.set(0, 0.2, 0);
    controls.update();
  }, [resetSignal]);

  // Handle + / - zoom buttons from parent toolbar
  useEffect(() => {
    if (!zoomSignal) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
    const curDist = dir.length();
    const factor = zoomSignal.delta > 0 ? 0.8 : 1.25;
    const nextDist = THREE.MathUtils.clamp(curDist * factor, 3.2, 48);
    dir.normalize().multiplyScalar(nextDist);
    camera.position.copy(controls.target).add(dir);
    controls.update();
  }, [zoomSignal]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      aria-label={`${zone.name} Interactive 3D Martian Terrain`}
    >
      {/* Subtle 3D Orbit Navigation Hint */}
      <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-15 hidden md:flex items-center gap-2 px-2.5 py-1 rounded bg-[#050812]/90 border border-sky-400/30 font-mono text-[10px] text-sky-200/95">
        <span>Drag: Orbit / Tilt (30°–75°)</span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span>Scroll: Zoom Craters</span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span>Right-Drag: Pan</span>
      </div>
    </div>
  );
};
