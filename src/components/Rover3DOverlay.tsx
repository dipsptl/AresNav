import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface Rover3DOverlayProps {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  headingRad: number;
  pitchDeg: number;
  rollDeg: number;
  isMoving: boolean;
  isClear: boolean;
  relayActive: boolean;
}

function detectSoftwareWebGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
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

function createAmbientShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(3, 5, 10, 0.72)');
    grad.addColorStop(0.55, 'rgba(3, 5, 10, 0.36)');
    grad.addColorStop(1, 'rgba(3, 5, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

export const Rover3DOverlay: React.FC<Rover3DOverlayProps> = ({
  x,
  y,
  headingRad,
  pitchDeg,
  rollDeg,
  isMoving,
  isClear,
  relayActive,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const telemetryRef = useRef({
    headingRad,
    pitchDeg,
    rollDeg,
    isMoving,
    isClear,
    relayActive,
  });
  telemetryRef.current = {
    headingRad,
    pitchDeg,
    rollDeg,
    isMoving,
    isClear,
    relayActive,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const isSoftwareGl = detectSoftwareWebGl();
    const size = 140;

    const scene = new THREE.Scene();

    // Oblique 53° top-down tactical angle calibrated so rover chassis spans ~48px
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 4.4, 3.25);
    camera.lookAt(0, 0.16, 0);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    host.appendChild(renderer.domElement);

    // Mandatory RoomEnvironment IBL for realistic brushed titanium & gold-foil reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Martian sunlight + dusty ground bounce + cool fill rim
    const hemiLight = new THREE.HemisphereLight(0xffdfc9, 0x451f14, 0.78);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff3e0, 2.4);
    sunLight.position.set(-4.2, 6.4, -3.4);
    if (!isSoftwareGl) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.left = -2.2;
      sunLight.shadow.camera.right = 2.2;
      sunLight.shadow.camera.top = 2.2;
      sunLight.shadow.camera.bottom = -2.2;
      sunLight.shadow.camera.near = 1;
      sunLight.shadow.camera.far = 16;
      sunLight.shadow.bias = -0.0005;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.48);
    rimLight.position.set(3.5, 2.6, 3.8);
    scene.add(rimLight);

    // Transparent Shadow Receiver Plane on Mars surface
    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(4.5, 4.5),
      new THREE.ShadowMaterial({ opacity: 0.48 })
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.receiveShadow = !isSoftwareGl;
    scene.add(shadowCatcher);

    // Soft Ambient Shadow directly beneath the rover
    const ambientShadowTex = createAmbientShadowTexture();
    const ambientShadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.15),
      new THREE.MeshBasicMaterial({
        map: ambientShadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      })
    );
    ambientShadowMesh.rotation.x = -Math.PI / 2;
    ambientShadowMesh.position.y = 0.004;
    scene.add(ambientShadowMesh);

    // Composite 3D Metallic NASA Perseverance Scout Rover (~1.14 world units long -> ~48px)
    const roverGroup = new THREE.Group();
    scene.add(roverGroup);

    const bodyWhiteTitaniumMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.88,
      roughness: 0.22,
    });
    const brushedTitaniumMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.78,
      roughness: 0.28,
    });
    const goldFoilMat = new THREE.MeshStandardMaterial({
      color: 0xe5a92a,
      metalness: 0.88,
      roughness: 0.24,
    });
    const rubberWheelMat = new THREE.MeshStandardMaterial({
      color: 0x161b24,
      metalness: 0.1,
      roughness: 0.84,
    });
    const darkBayMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.45,
      roughness: 0.42,
    });
    const lensGlassMat = new THREE.MeshStandardMaterial({
      color: 0x091322,
      metalness: 0.25,
      roughness: 0.08,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.32,
    });
    const statusLedMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x14b8a6,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    // Main Warm Electronics Box (WEB) Chassis
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.22, 0.44),
      bodyWhiteTitaniumMat
    );
    chassis.position.set(0, 0.28, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    roverGroup.add(chassis);

    // Lower Gold-Foil Thermal Skirt & Aft Blanket
    const goldBelly = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.09, 0.46),
      goldFoilMat
    );
    goldBelly.position.set(-0.02, 0.21, 0);
    goldBelly.castShadow = true;
    roverGroup.add(goldBelly);

    // Top Recessed Dark Avionics Deck Plate
    const deckBay = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.03, 0.32),
      darkBayMat
    );
    deckBay.position.set(0.08, 0.395, 0);
    roverGroup.add(deckBay);

    // Aft Gold-Foil MMRTG Nuclear Power Cylinder + Radial Heat Fins
    const mmrtgGroup = new THREE.Group();
    mmrtgGroup.position.set(-0.42, 0.31, 0);
    mmrtgGroup.rotation.z = -0.32;
    const mmrtgCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.085, 0.27, 14),
      goldFoilMat
    );
    mmrtgCore.rotation.z = Math.PI / 2;
    mmrtgCore.castShadow = true;
    mmrtgGroup.add(mmrtgCore);

    const finGeom = new THREE.BoxGeometry(0.24, 0.014, 0.21);
    for (let f = 0; f < 4; f++) {
      const fin = new THREE.Mesh(finGeom, goldFoilMat);
      fin.rotation.x = (f * Math.PI) / 4;
      fin.castShadow = true;
      mmrtgGroup.add(fin);
    }
    roverGroup.add(mmrtgGroup);

    // Parabolic High-Gain UHF Dish Antenna
    const dishBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.03, 0.14, 10),
      brushedTitaniumMat
    );
    dishBase.position.set(-0.2, 0.45, -0.13);
    dishBase.castShadow = true;
    roverGroup.add(dishBase);

    const dishReflector = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.04, 0.04, 18),
      bodyWhiteTitaniumMat
    );
    dishReflector.position.set(-0.2, 0.52, -0.13);
    dishReflector.rotation.z = -0.28;
    dishReflector.castShadow = true;
    roverGroup.add(dishReflector);

    // White SuperCam Mast & Optical Head with Dark Camera Lens
    const mastPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 0.38, 10),
      bodyWhiteTitaniumMat
    );
    mastPost.position.set(0.19, 0.56, 0.12);
    mastPost.castShadow = true;
    roverGroup.add(mastPost);

    const superCamHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.11, 0.17),
      bodyWhiteTitaniumMat
    );
    superCamHead.position.set(0.22, 0.76, 0.12);
    superCamHead.castShadow = true;
    roverGroup.add(superCamHead);

    const cyclopsHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.042, 0.035, 14),
      brushedTitaniumMat
    );
    cyclopsHousing.rotation.z = Math.PI / 2;
    cyclopsHousing.position.set(0.3, 0.76, 0.12);
    roverGroup.add(cyclopsHousing);

    const darkLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.04, 14),
      lensGlassMat
    );
    darkLens.rotation.z = Math.PI / 2;
    darkLens.position.set(0.305, 0.76, 0.12);
    roverGroup.add(darkLens);

    // Twin NavCam Apertures on SuperCam Head
    for (const nz of [0.06, 0.18]) {
      const navCam = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.028, 0.028),
        darkBayMat
      );
      navCam.position.set(0.302, 0.79, nz);
      roverGroup.add(navCam);
    }

    // Forward Articulated Robotic Arm & PIXL/SHERLOC Coring Turret
    const armBeam = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.04, 0.048),
      brushedTitaniumMat
    );
    armBeam.position.set(0.42, 0.25, -0.05);
    armBeam.rotation.z = -0.18;
    armBeam.castShadow = true;
    roverGroup.add(armBeam);

    const turret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.064, 0.065, 12),
      goldFoilMat
    );
    turret.position.set(0.54, 0.22, -0.05);
    turret.castShadow = true;
    roverGroup.add(turret);

    // Front LiDAR/Hazcam Status Emitter Diode
    const lidarEmitter = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.028, 0.12),
      statusLedMat
    );
    lidarEmitter.position.set(0.345, 0.28, 0);
    roverGroup.add(lidarEmitter);

    // 6 Dark Rubber Wheels + Titanium Rocker-Bogie Suspension Struts
    const wheels: THREE.Group[] = [];
    const tireGeom = new THREE.CylinderGeometry(0.118, 0.118, 0.105, 18);
    tireGeom.rotateX(Math.PI / 2);
    const hubGeom = new THREE.CylinderGeometry(0.058, 0.058, 0.114, 12);
    hubGeom.rotateX(Math.PI / 2);
    const cleatGeom = new THREE.BoxGeometry(0.018, 0.018, 0.11);

    const wheelXs = [-0.28, 0.0, 0.28];
    const wheelZs = [-0.305, 0.305];

    for (const wx of wheelXs) {
      for (const wz of wheelZs) {
        const wheelUnit = new THREE.Group();
        wheelUnit.position.set(wx, 0.118, wz);

        const tire = new THREE.Mesh(tireGeom, rubberWheelMat);
        tire.castShadow = true;
        tire.receiveShadow = true;
        wheelUnit.add(tire);

        const hub = new THREE.Mesh(hubGeom, brushedTitaniumMat);
        wheelUnit.add(hub);

        // 4 subtle tread cleats so rotation is crisp and visible
        for (let c = 0; c < 4; c++) {
          const ang = (c * Math.PI) / 2;
          const cleat = new THREE.Mesh(cleatGeom, brushedTitaniumMat);
          cleat.position.set(Math.cos(ang) * 0.112, Math.sin(ang) * 0.112, 0);
          cleat.rotation.z = ang;
          wheelUnit.add(cleat);
        }

        roverGroup.add(wheelUnit);
        wheels.push(wheelUnit);

        // Titanium Rocker-Bogie Strut connecting wheel axle up to chassis
        const strut = new THREE.Mesh(
          new THREE.BoxGeometry(0.034, 0.22, 0.034),
          brushedTitaniumMat
        );
        strut.position.set(wx * 0.88, 0.205, wz * 0.8);
        strut.rotation.x = wz > 0 ? -0.44 : 0.44;
        strut.castShadow = true;
        roverGroup.add(strut);
      }
    }

    // Horizontal titanium rocker crossbars on both sides
    const barGeom = new THREE.BoxGeometry(0.56, 0.028, 0.028);
    for (const sz of [-0.24, 0.24]) {
      const bar = new THREE.Mesh(barGeom, brushedTitaniumMat);
      bar.position.set(0, 0.23, sz);
      bar.castShadow = true;
      roverGroup.add(bar);
    }

    const glCtx = isSoftwareGl ? renderer.getContext() : null;
    let cancelled = false;
    let rafId = 0;
    let timeoutId = 0;
    let lastTime = performance.now();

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

    let currentYaw = -telemetryRef.current.headingRad;

    const animate = () => {
      if (cancelled) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const t = telemetryRef.current;

      // Shortest-angle smooth yaw interpolation
      const targetYaw = -t.headingRad;
      let diff = targetYaw - currentYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      currentYaw += diff * Math.min(1, dt * 12);

      // Subtle terrain pitch & roll tilt in 3D space
      const pitchRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(t.pitchDeg, -22, 22)) * 0.75;
      const rollRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(t.rollDeg, -22, 22)) * 0.75;

      roverGroup.rotation.order = 'YXZ';
      roverGroup.rotation.y = currentYaw;
      roverGroup.rotation.z = pitchRad;
      roverGroup.rotation.x = rollRad;

      ambientShadowMesh.rotation.z = -currentYaw;

      // Spin all 6 wheels while driving or simulating
      if (t.isMoving) {
        for (let i = 0; i < wheels.length; i++) {
          wheels[i].rotation.z -= dt * 5.6;
        }
      }

      // Sync LiDAR emitter diode color
      if (t.relayActive) {
        statusLedMat.color.setHex(0x34d399);
        statusLedMat.emissive.setHex(0x10b981);
      } else if (t.isClear) {
        statusLedMat.color.setHex(0x2dd4bf);
        statusLedMat.emissive.setHex(0x14b8a6);
      } else {
        statusLedMat.color.setHex(0xfbbf24);
        statusLedMat.emissive.setHex(0xf59e0b);
      }

      renderer.render(scene, camera);
      afterDraw(animate);
    };

    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      envTarget.dispose();
      ambientShadowTex.dispose();
      disposeSubtree(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      style={{
        left: `${x * 100}%`,
        top: `${y * 100}%`,
        width: '140px',
        height: '140px',
      }}
      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-[15]"
      aria-hidden="true"
    />
  );
};
