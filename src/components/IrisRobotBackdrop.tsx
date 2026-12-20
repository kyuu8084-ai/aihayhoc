import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const HEAD_GLB =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261018_172206_0181329a-86e2-41c9-8ab8-c496f29aaa53.glb';
const ARM_GLB =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261018_172137_cd6086ec-07ef-44dc-bd15-95a450ddaa8c.glb';

interface IrisRobotBackdropProps {
  /** Keep the interactive canvas mounted inside a relative parent container */
  className?: string;
}

interface ArmEntry {
  obj: THREE.Group;
  restX: number;
  restY: number;
  restZ: number;
  restRz: number;
  phase: number;
}

interface EyeEntry {
  group: THREE.Group;
  pupilWrap: THREE.Group;
}

// Reusable module-level helpers to avoid per-frame allocations
const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _rayOrigin = new THREE.Vector3(0, 0, 5);
const _rayDir = new THREE.Vector3(0, 0, -1);
const _zAxis = new THREE.Vector3(0, 0, 1);

function radialTexture(stops: Array<[number, string]>, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    for (const [offset, color] of stops) {
      grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function rimMaterial(colorHex: number, power: number, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uStrength: { value: strength },
    },
    vertexShader: `
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uStrength;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 N = normalize(vViewNormal);
        vec3 V = normalize(vViewDir);
        float f = pow(1.0 - max(dot(N, V), 0.0), uPower);
        gl_FragColor = vec4(uColor * f * uStrength, f);
      }
    `,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const cr = Math.min(r, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return shape;
}

function subdivideMidpoints(geo: THREE.BufferGeometry, rounds: number): THREE.BufferGeometry {
  let current = geo.index ? geo.toNonIndexed() : geo.clone();
  for (let r = 0; r < rounds; r++) {
    const pos = current.getAttribute('position') as THREE.BufferAttribute;
    const triCount = pos.count / 3;
    const next = new Float32Array(triCount * 4 * 3 * 3);
    let ptr = 0;
    const writeTri = (
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      cx: number,
      cy: number,
      cz: number,
    ) => {
      next[ptr++] = ax;
      next[ptr++] = ay;
      next[ptr++] = az;
      next[ptr++] = bx;
      next[ptr++] = by;
      next[ptr++] = bz;
      next[ptr++] = cx;
      next[ptr++] = cy;
      next[ptr++] = cz;
    };
    for (let i = 0; i < pos.count; i += 3) {
      const ax = pos.getX(i);
      const ay = pos.getY(i);
      const az = pos.getZ(i);
      const bx = pos.getX(i + 1);
      const by = pos.getY(i + 1);
      const bz = pos.getZ(i + 1);
      const cx = pos.getX(i + 2);
      const cy = pos.getY(i + 2);
      const cz = pos.getZ(i + 2);
      const abx = (ax + bx) * 0.5;
      const aby = (ay + by) * 0.5;
      const abz = (az + bz) * 0.5;
      const bcx = (bx + cx) * 0.5;
      const bcy = (by + cy) * 0.5;
      const bcz = (bz + cz) * 0.5;
      const cax = (cx + ax) * 0.5;
      const cay = (cy + ay) * 0.5;
      const caz = (cz + az) * 0.5;
      writeTri(ax, ay, az, abx, aby, abz, cax, cay, caz);
      writeTri(abx, aby, abz, bx, by, bz, bcx, bcy, bcz);
      writeTri(cax, cay, caz, bcx, bcy, bcz, cx, cy, cz);
      writeTri(abx, aby, abz, bcx, bcy, bcz, cax, cay, caz);
    }
    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(next, 3));
    current.dispose();
    current = nextGeo;
  }
  return current;
}

function buildWrappedVisorGeometry(
  w: number,
  h: number,
  corner: number,
  centreY: number,
  radius: number,
): THREE.BufferGeometry {
  const shape = createRoundedRectShape(w, h, corner);
  const base = new THREE.ShapeGeometry(shape, 48);
  const dense = subdivideMidpoints(base, 3);
  base.dispose();

  const pos = dense.getAttribute('position') as THREE.BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  const rSq = radius * radius;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + centreY;
    const zSq = Math.max(0.0001, rSq - x * x - y * y);
    const z = Math.sqrt(zSq);
    pos.setXYZ(i, x, y, z);
    const len = Math.sqrt(x * x + y * y + z * z) || 1;
    normals[i * 3] = x / len;
    normals[i * 3 + 1] = y / len;
    normals[i * 3 + 2] = z / len;
  }
  pos.needsUpdate = true;
  dense.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return dense;
}

function prepareModel(
  root: THREE.Object3D,
  opts: {
    glossy: boolean;
    rim?: { color: number; power: number; strength: number };
    tint: string;
    useMap?: boolean;
    smooth?: boolean;
  },
): void {
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      meshes.push(child as THREE.Mesh);
    }
  });

  for (const mesh of meshes) {
    if (opts.smooth) {
      const g = mesh.geometry.clone();
      g.deleteAttribute('normal');
      g.deleteAttribute('uv');
      g.deleteAttribute('uv1');
      g.deleteAttribute('tangent');
      g.deleteAttribute('color');
      const merged = mergeVertices(g, 1e-3);
      g.dispose();
      merged.computeVertexNormals();
      mesh.geometry = merged;
    }

    const oldMat = mesh.material as THREE.MeshStandardMaterial | undefined;
    const map = opts.useMap && oldMat && 'map' in oldMat ? oldMat.map : null;

    mesh.material = opts.glossy
      ? new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(opts.tint),
          map,
          metalness: 0.1,
          roughness: 0.3,
          clearcoat: 1.0,
          clearcoatRoughness: 0.16,
          envMapIntensity: 0.9,
        })
      : new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(opts.tint),
          map,
          metalness: 0,
          roughness: 0.48,
          clearcoat: 0.3,
          clearcoatRoughness: 0.4,
          envMapIntensity: 0.55,
        });

    if (opts.rim) {
      const shell = new THREE.Mesh(
        mesh.geometry,
        rimMaterial(opts.rim.color, opts.rim.power, opts.rim.strength),
      );
      shell.renderOrder = 2;
      mesh.add(shell);
    }
  }
}

function buildFallbackHead(): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#2c2c35'),
    metalness: 0.1,
    roughness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.9,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 48), bodyMat);
  sphere.add(new THREE.Mesh(sphere.geometry, rimMaterial(0x8a5cff, 4.5, 0.32)));
  sphere.children[0].renderOrder = 2;
  group.add(sphere);

  const earGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 32);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, bodyMat);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(side * 0.96, -0.02, 0);
    const rim = new THREE.Mesh(earGeo, rimMaterial(0x8a5cff, 4.0, 0.4));
    rim.renderOrder = 2;
    ear.add(rim);
    group.add(ear);
  }

  const rodGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.55, 16);
  for (const side of [-1, 1]) {
    const rod = new THREE.Mesh(rodGeo, bodyMat);
    rod.position.set(side * 0.48, 0.98, -0.02);
    rod.rotation.z = side * -0.26;
    const rim = new THREE.Mesh(rodGeo, rimMaterial(0x8a5cff, 3.8, 0.45));
    rim.renderOrder = 2;
    rod.add(rim);
    group.add(rod);
  }
  return group;
}

function buildFallbackArm(): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.CapsuleGeometry(0.22, 0.42, 16, 32);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1b1b21'),
    metalness: 0,
    roughness: 0.48,
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
    envMapIntensity: 0.55,
  });
  const mesh = new THREE.Mesh(geo, mat);
  const rim = new THREE.Mesh(geo, rimMaterial(0x8a5cff, 2.6, 1.05));
  rim.renderOrder = 2;
  mesh.add(rim);
  group.add(mesh);
  return group;
}

function normaliseHead(model: THREE.Object3D): THREE.Group {
  const wrap = new THREE.Group();
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getSize(_size);
  const depth = _size.z || 1;
  const scale = 2 / depth;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getCenter(_center);
  model.position.set(-_center.x, -(_box.min.y + 1), -_center.z);
  wrap.add(model);
  return wrap;
}

function normaliseArm(model: THREE.Object3D): THREE.Group {
  const wrap = new THREE.Group();
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getSize(_size);
  const height = _size.y || 1;
  const scale = 0.78 / height;
  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getCenter(_center);
  model.position.sub(_center);
  wrap.add(model);
  return wrap;
}

export function IrisRobotBackdrop({ className = '' }: IrisRobotBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loaderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const loaderEl = loaderRef.current;
    if (!container || !canvas) return;

    let disposed = false;
    let inView = true;
    let frameId = 0;
    let timeoutId = 0;
    let isMobile = false;
    let viewW = container.clientWidth || window.innerWidth;
    let viewH = container.clientHeight || window.innerHeight;
    let anchorX = viewW * 0.695;
    let anchorY = viewH * 0.5 + 8;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionMult = prefersReduced ? 0.25 : 1;

    // Software WebGL guard (costs only; same scene, layout, and lighting)
    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b0b11');

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);

    const glowTex = radialTexture([
      [0, 'rgba(160,120,255,1)'],
      [0.25, 'rgba(124,77,255,.55)'],
      [0.6, 'rgba(90,50,230,.12)'],
      [1, 'rgba(60,30,200,0)'],
    ]);
    const irisTex = radialTexture([
      [0, '#d7c9ff'],
      [0.45, '#a07bff'],
      [0.8, '#7646f2'],
      [1, '#5c2fe0'],
    ]);

    // Studio environment with round softboxes (no planes, no point lights)
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#030305');
    const softboxGeo = new THREE.SphereGeometry(0.5, 32, 16);
    const softboxDefs: Array<{
      color: number;
      intensity: number;
      size: [number, number, number];
      pos: [number, number, number];
    }> = [
      { color: 0xffffff, intensity: 3.2, size: [5, 3.2, 0.3], pos: [-3, 4.5, 4] },
      { color: 0xffffff, intensity: 1.1, size: [1.2, 6, 0.3], pos: [6, 0.5, 2] },
      { color: 0xffffff, intensity: 0.8, size: [3, 1, 0.3], pos: [1.5, 5, -1] },
      { color: 0x7c4dff, intensity: 1.0, size: [4, 5, 0.3], pos: [-5, 0, -4] },
      { color: 0x7c4dff, intensity: 1.0, size: [4, 5, 0.3], pos: [5, 0, -4] },
      { color: 0x5b30ff, intensity: 0.35, size: [6, 3, 0.3], pos: [0, -5, 1] },
    ];
    for (const def of softboxDefs) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(def.color).multiplyScalar(def.intensity),
      });
      const mesh = new THREE.Mesh(softboxGeo, mat);
      mesh.scale.set(def.size[0], def.size[1], def.size[2]);
      mesh.position.set(def.pos[0], def.pos[1], def.pos[2]);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 1.0;
    pmrem.dispose();
    softboxGeo.dispose();
    envScene.traverse((obj) => {
      const m = (obj as THREE.Mesh).material;
      if (m && 'dispose' in m) (m as THREE.Material).dispose();
    });

    // Lights
    scene.add(new THREE.HemisphereLight(0xdcd8f0, 0x1a0f3a, 2.3));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.55);
    dirLight.position.set(-3, 4, 5);
    scene.add(dirLight);

    // Post-processing (GPU only; software WebGL renders directly to keep UI smooth)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(viewW, viewH), 0.55, 0.4, 0.92);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    }

    // Rig
    const robot = new THREE.Group();
    const body = new THREE.Group();
    const head = new THREE.Group();
    body.add(head);
    robot.add(body);
    scene.add(robot);

    // Background haze
    const hazeMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0x7a55ff,
      opacity: 0.06,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      depthWrite: false,
    });
    const haze = new THREE.Sprite(hazeMat);
    haze.scale.set(7.5, 7.5, 1);
    haze.position.set(0, 0.1, -3);
    scene.add(haze);

    // Floor glow facing camera
    const floorGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x8f6bff,
      opacity: 0.95,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), floorGlowMat);
    floorGlow.position.set(0, -2.05, -0.6);
    floorGlow.scale.set(3.4, 0.42, 1);
    scene.add(floorGlow);

    const arms: ArmEntry[] = [];
    const eyes: EyeEntry[] = [];
    const antennaGlows: THREE.SpriteMaterial[] = [];

    const mountHead = (headRoot: THREE.Group, isFallback: boolean) => {
      head.add(headRoot);
      headRoot.updateMatrixWorld(true);

      // Raycast sphere radius R from (0,0,5) -> (0,0,-1)
      let R = 1.0;
      const raycaster = new THREE.Raycaster(_rayOrigin, _rayDir);
      const hits = raycaster.intersectObject(headRoot, true);
      if (hits.length > 0) {
        R = THREE.MathUtils.clamp(hits[0].point.length(), 0.85, 1.1);
      }

      // Smooth sphere normals for specular continuity
      headRoot.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geo = mesh.geometry;
        const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
        const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
        if (!pos || !norm) return;
        _normalMat.getNormalMatrix(mesh.matrixWorld).invert();
        for (let i = 0; i < pos.count; i++) {
          _vecA.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
          const dist = _vecA.length();
          if (Math.abs(dist - R) <= R * 0.07) {
            _vecB.copy(_vecA).normalize().applyMatrix3(_normalMat).normalize();
            norm.setXYZ(i, _vecB.x, _vecB.y, _vecB.z);
          }
        }
        norm.needsUpdate = true;
      });

      // Visor bezel + glossy black glass
      const bezelGeo = buildWrappedVisorGeometry(1.86, 1.12, 0.46, -0.07, R * 1.03);
      const bezelMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#0c0c10'),
        roughness: 0.3,
        metalness: 0.3,
        clearcoat: 0.8,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
      });
      const bezel = new THREE.Mesh(bezelGeo, bezelMat);
      bezel.renderOrder = 3;
      head.add(bezel);

      const glassGeo = buildWrappedVisorGeometry(1.74, 1.0, 0.4, -0.07, R * 1.036);
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#000000'),
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1,
        envMapIntensity: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -8,
      });
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.renderOrder = 4;
      head.add(glass);

      // Procedural tracking eyes
      const eyeRadius = R * 1.055;
      const haloGeo = new THREE.CircleGeometry(0.42, 48);
      const ringGeo = new THREE.RingGeometry(0.168, 0.212, 64);
      const irisGeo = new THREE.CircleGeometry(0.17, 48);
      const pupilGeo = new THREE.CircleGeometry(0.083, 32);
      const glintGeo = new THREE.CircleGeometry(0.022, 24);

      for (const side of [-1, 1]) {
        const ex = side * 0.43;
        const ey = -0.08;
        const ez = Math.sqrt(Math.max(0.01, eyeRadius * eyeRadius - ex * ex - ey * ey));
        const eyeGroup = new THREE.Group();
        eyeGroup.position.set(ex, ey, ez);
        _vecA.set(ex, ey, ez).normalize();
        eyeGroup.quaternion.setFromUnitVectors(_zAxis, _vecA);

        const halo = new THREE.Mesh(
          haloGeo,
          new THREE.MeshBasicMaterial({
            map: glowTex,
            color: 0x8a5cff,
            opacity: 0.24,
            transparent: true,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            depthWrite: false,
            depthTest: false,
          }),
        );
        halo.position.z = -0.004;
        halo.renderOrder = 9;
        eyeGroup.add(halo);

        const ring = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(1.1, 0.88, 2.0),
            transparent: true,
            toneMapped: false,
            depthWrite: false,
            depthTest: false,
          }),
        );
        ring.renderOrder = 10;
        eyeGroup.add(ring);

        const iris = new THREE.Mesh(
          irisGeo,
          new THREE.MeshBasicMaterial({
            map: irisTex,
            color: new THREE.Color(1.0, 0.95, 1.15),
            transparent: true,
            toneMapped: false,
            depthWrite: false,
            depthTest: false,
          }),
        );
        iris.position.z = 0.001;
        iris.renderOrder = 10;
        eyeGroup.add(iris);

        const pupilWrap = new THREE.Group();
        const pupil = new THREE.Mesh(
          pupilGeo,
          new THREE.MeshBasicMaterial({
            color: new THREE.Color('#07040f'),
            toneMapped: false,
            depthWrite: false,
            depthTest: false,
          }),
        );
        pupil.position.z = 0.003;
        pupil.renderOrder = 10;
        pupilWrap.add(pupil);

        const glint = new THREE.Mesh(
          glintGeo,
          new THREE.MeshBasicMaterial({
            color: new THREE.Color(0xffffff),
            toneMapped: false,
            depthWrite: false,
            depthTest: false,
          }),
        );
        glint.position.set(0.032, 0.034, 0.005);
        glint.renderOrder = 10;
        pupilWrap.add(glint);

        eyeGroup.add(pupilWrap);
        head.add(eyeGroup);
        eyes.push({ group: eyeGroup, pupilWrap });
      }

      // Antenna glowing balls
      const ballGeo = new THREE.SphereGeometry(0.118, 24, 24);
      const ballMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#8b62ff'),
        emissive: new THREE.Color('#6a3dff'),
        emissiveIntensity: 1.5,
        roughness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.14,
      });

      const addBallAt = (pt: THREE.Vector3) => {
        const ball = new THREE.Mesh(ballGeo, ballMat);
        ball.position.copy(pt);
        head.add(ball);

        const sMat = new THREE.SpriteMaterial({
          map: glowTex,
          color: 0x9a6bff,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(sMat);
        sprite.scale.set(0.5, 0.5, 1);
        sprite.position.copy(pt);
        head.add(sprite);
        antennaGlows.push(sMat);
      };

      if (isFallback) {
        addBallAt(new THREE.Vector3(-0.56, 1.25, -0.02));
        addBallAt(new THREE.Vector3(0.56, 1.25, -0.02));
      } else {
        const leftCandidates: THREE.Vector3[] = [];
        const rightCandidates: THREE.Vector3[] = [];
        headRoot.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
          if (!pos) return;
          for (let i = 0; i < pos.count; i++) {
            const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            if (p.y > 0.75 && Math.abs(p.x) > 0.15) {
              if (p.x < 0) leftCandidates.push(p);
              else rightCandidates.push(p);
            }
          }
        });
        for (const list of [leftCandidates, rightCandidates]) {
          if (list.length === 0) continue;
          let top = list[0];
          for (const p of list) {
            if (p.y > top.y) top = p;
          }
          const avg = new THREE.Vector3();
          let count = 0;
          for (const p of list) {
            if (p.distanceTo(top) <= 0.2) {
              avg.add(p);
              count += 1;
            }
          }
          if (count > 0) avg.divideScalar(count);
          else avg.copy(top);
          avg.y = Math.max(avg.y, top.y - 0.1);
          addBallAt(avg);
        }
      }
    };

    const mountArms = (rawTemplates: THREE.Object3D[]) => {
      const specs = [
        { x: -1.32, y: -0.72, z: 0.15, rz: -0.62, phase: 0 },
        { x: 1.32, y: -0.72, z: 0.15, rz: 0.62, phase: Math.PI * 0.85 },
      ];
      specs.forEach((sp, i) => {
        const armObj = normaliseArm(rawTemplates[i]);
        armObj.position.set(sp.x, sp.y, sp.z);
        armObj.rotation.z = sp.rz;
        body.add(armObj);
        arms.push({
          obj: armObj,
          restX: sp.x,
          restY: sp.y,
          restZ: sp.z,
          restRz: sp.rz,
          phase: sp.phase,
        });
      });
    };

    // Layout & anchor positioning
    const layout = () => {
      viewW = container.clientWidth || window.innerWidth;
      viewH = container.clientHeight || window.innerHeight;
      isMobile = viewW <= 860;

      renderer.setSize(viewW, viewH, false);
      if (composer) composer.setSize(viewW, viewH);
      if (bloomPass) bloomPass.resolution.set(viewW, viewH);

      let robotPx: number;
      if (isMobile) {
        robotPx = Math.min(viewH * 0.45, viewW * 0.78);
        anchorX = viewW * 0.5;
        anchorY = viewH * 0.34;
      } else {
        robotPx = Math.min(viewH * 0.68, viewW * 0.44, 660);
        anchorX = viewW * 0.5;
        anchorY = viewH * 0.5;
      }

      const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
      camera.aspect = viewW / Math.max(1, viewH);
      camera.position.z = (3.4 * viewH) / Math.max(1, robotPx * 2 * Math.tan(halfFovRad));
      camera.setViewOffset(viewW, viewH, viewW / 2 - anchorX, viewH / 2 - anchorY, viewW, viewH);
      camera.updateProjectionMatrix();

      if (loaderEl) {
        loaderEl.style.left = `${anchorX}px`;
        loaderEl.style.top = `${anchorY}px`;
      }
    };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(container);

    // Load GLB assets with procedural fallback
    const gltfLoader = new GLTFLoader();
    gltfLoader.setCrossOrigin('anonymous');

    let ready = false;
    let intro = 0;
    const loadModel = (url: string) =>
      new Promise<THREE.Group>((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => reject(err),
        );
      });

    Promise.allSettled([loadModel(HEAD_GLB), loadModel(ARM_GLB)]).then(([headRes, armRes]) => {
      if (disposed) return;

      if (headRes.status === 'fulfilled') {
        const rawHead = headRes.value;
        prepareModel(rawHead, {
          glossy: true,
          useMap: false,
          tint: '#4a4a56',
          rim: { color: 0x8a5cff, power: 4.5, strength: 0.32 },
        });
        mountHead(normaliseHead(rawHead), false);
      } else {
        mountHead(buildFallbackHead(), true);
      }

      if (armRes.status === 'fulfilled') {
        const rawArm = armRes.value;
        prepareModel(rawArm, {
          glossy: false,
          useMap: false,
          smooth: true,
          tint: '#1d1d23',
          rim: { color: 0x8a5cff, power: 2.6, strength: 1.05 },
        });
        const copies = [rawArm, rawArm.clone(true)];
        mountArms(copies);
      } else {
        mountArms([buildFallbackArm(), buildFallbackArm()]);
      }

      robot.scale.setScalar(0.001);
      ready = true;
      intro = 0;
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      if (loaderEl) {
        loaderEl.classList.add('opacity-0');
      }
    });

    // Interaction & animation state
    let targetX = 0;
    let targetY = 0;
    let lookX = 0;
    let lookY = 0;
    let lastMoveTime = -10;
    let lastFrameTime = performance.now() / 1000;
    let elapsed = 0;

    let nextBlink = 2.5 + Math.random() * 3.5;
    let blinkProgress = -1;

    const updatePointer = (clientX: number, clientY: number) => {
      const rx = isMobile ? Math.max(viewW * 0.5, 220) : Math.max(viewW * 0.55, 500);
      const ry = isMobile ? Math.max(viewH * 0.5, 220) : Math.max(viewH * 0.55, 400);
      targetX = THREE.MathUtils.clamp((clientX - anchorX) / rx, -1.2, 1.2);
      targetY = THREE.MathUtils.clamp((clientY - anchorY) / ry, -1.2, 1.2);
      lastMoveTime = elapsed;
    };

    const onPointerMove = (e: PointerEvent) => updatePointer(e.clientX, e.clientY);
    const onPointerDown = (e: PointerEvent) => updatePointer(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) updatePointer(t.clientX, t.clientY);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });

    const io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((en) => en.isIntersecting);
      },
      { threshold: 0.01 },
    );
    io.observe(container);

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timeoutId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 5);
    };

    const renderFrame = () => {
      if (composer) composer.render();
      else renderer.render(scene, camera);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now() / 1000;
      const dt = Math.min(0.05, Math.max(0.001, now - lastFrameTime));
      lastFrameTime = now;

      if (inView) {
        elapsed += dt;

        if (elapsed - lastMoveTime > 3.5) {
          targetX = Math.sin(elapsed * 0.45) * 0.45;
          targetY = Math.sin(elapsed * 0.31 + 1.2) * 0.2;
        }

        const smooth = 1 - Math.pow(0.0025, dt);
        lookX += (targetX - lookX) * smooth;
        lookY += (targetY - lookY) * smooth;

        if (ready && intro < 1) {
          intro = Math.min(1, intro + dt * 1.4);
          const k = intro - 1;
          const easeBack = 1 + 2.4 * k * k * k + 1.4 * k * k;
          robot.scale.setScalar(Math.max(0.001, easeBack));
        }

        const bob = Math.sin(elapsed * 1.6) * 0.09 * motionMult;
        robot.position.y = bob;

        head.rotation.y = lookX * 0.5;
        head.rotation.x = lookY * 0.42;
        head.rotation.z = -lookX * 0.06 + Math.sin(elapsed * 1.1) * 0.015 * motionMult;

        body.rotation.y = lookX * 0.28;
        body.rotation.x = lookY * 0.12;

        for (const arm of arms) {
          const w = Math.sin(elapsed * 2.0 + arm.phase);
          const sign = Math.sign(arm.restX) || 1;
          arm.obj.position.y = arm.restY + w * 0.13 * motionMult - bob * 0.35;
          arm.obj.position.x = arm.restX + sign * lookX * -0.04;
          arm.obj.rotation.z = arm.restRz + w * 0.12 * sign * motionMult;
          arm.obj.rotation.x = Math.sin(elapsed * 1.3 + arm.phase) * 0.08 * motionMult;
        }

        // Blink every 2.5-6s over 0.32s
        if (blinkProgress < 0 && elapsed >= nextBlink) {
          blinkProgress = 0;
        }
        let eyeScaleY = 1;
        if (blinkProgress >= 0) {
          blinkProgress += dt / 0.32;
          if (blinkProgress >= 1) {
            blinkProgress = -1;
            nextBlink = elapsed + 2.5 + Math.random() * 3.5;
            eyeScaleY = 1;
          } else {
            const tri = blinkProgress < 0.5 ? blinkProgress * 2 : (1 - blinkProgress) * 2;
            eyeScaleY = 1 - tri * 0.92;
          }
        }

        const px = THREE.MathUtils.clamp(lookX * 0.075, -0.07, 0.07);
        const py = THREE.MathUtils.clamp(-lookY * 0.06, -0.06, 0.06);
        for (const eye of eyes) {
          eye.pupilWrap.position.set(px, py, 0);
          eye.group.scale.y = eyeScaleY;
        }

        floorGlow.scale.set(3.4 - bob * 3, 0.42 - bob * 0.4, 1);
        floorGlowMat.opacity = 0.7 + (0.09 - bob) * 1.5;

        const antOp = 0.7 * (0.85 + Math.sin(elapsed * 1.6) * 0.15) + 0.15;
        for (const sMat of antennaGlows) {
          sMat.opacity = antOp;
        }

        renderFrame();
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('touchmove', onTouchMove);

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat && 'dispose' in mat) mat.dispose();
      });
      glowTex.dispose();
      irisTex.dispose();
      envRT.dispose();
      composer?.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden bg-[#0b0b11] ${className}`}
    >
      <canvas ref={canvasRef} className="block w-full h-full touch-pan-y" />
      {/* Subtle vertical scanlines + vignette matching the Iris prompt */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'repeating-linear-gradient(90deg, rgba(255,255,255,0.012) 0 1px, transparent 1px 7px), radial-gradient(120% 80% at 50% 0%, transparent 55%, rgba(0,0,0,0.45) 100%)',
        }}
      />
      {/* Loader positioned at the robot anchor */}
      <div
        ref={loaderRef}
        className="absolute w-[46px] h-[46px] rounded-full border-2 border-[#8f66ff]/20 border-t-[#8f66ff] -translate-x-1/2 -translate-y-1/2 animate-spin transition-opacity duration-500"
        style={{ left: '50%', top: '50%' }}
      />
    </div>
  );
}
