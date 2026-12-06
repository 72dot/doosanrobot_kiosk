import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OBB } from 'three/addons/math/OBB.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';
import {
  EffectComposer as PPComposer,
  RenderPass as PPRenderPass,
  EffectPass as PPEffectPass,
  OutlineEffect as PPOutlineEffect,
  SMAAEffect as PPSMAAEffect,
  Effect,
  EffectAttribute,
  BlendFunction,
  KernelSize
} from 'postprocessing';
import gsap from 'gsap';
import { getDracoLoader } from './draco-loader';
import {
  VIEWER_CONFIG,
  ASSETS_BASE_URL,
  DEFAULT_BASE_PLATE_CONFIG,
  DEFAULT_CABLES_CONFIG,
  DEFAULT_PISTONS_CONFIG,
  DEFAULT_COLLISION_CONFIG,
  DEFAULT_LED_CONFIG,
  LedConfig,
  CablesConfig,
  CableItemConfig,
  PistonsConfig,
  PistonItemConfig,
  JointConfigItem,
  JointConstraintRule,
  JointTelemetry,
  MenuFloorConfig
} from './config';
import { CanvasTextScramble, TitleTextScramble } from './text-scramble';
import { useViewerStore } from '../store/useViewerStore';
import { handEngine } from './hand-engine';
import { resolveCssColor } from './color-utils';

export { resolveCssColor };

const toRad = (deg: number) => deg * (Math.PI / 180);
const toDeg = (rad: number) => rad * (180 / Math.PI);
const roundDeg = (deg: number) => Math.round(deg * 10) / 10;

const digitalGlitchFragmentShader = /* glsl */ `
uniform float uActive;
uniform float uAmount;
uniform float uAngle;
uniform float uSeed;
uniform float uSeedX;
uniform float uSeedY;
uniform float uDistortionX;
uniform float uDistortionY;
uniform float uColS;

float rand(vec2 co) {
  return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uActive < 0.5) {
    outputColor = inputColor;
    return;
  }
  vec2 p = uv;
  float xs = floor(gl_FragCoord.x / 0.5);
  float ys = floor(gl_FragCoord.y / 0.5);
  float disp = rand(p * uSeed);

  if (p.y < uDistortionX + uColS && p.y > uDistortionX - uColS * uSeed) {
    if (uSeedX > 0.0) {
      p.y = 1.0 - (p.y + uDistortionY);
    } else {
      p.y = uDistortionY;
    }
  }
  if (p.x < uDistortionY + uColS && p.x > uDistortionY - uColS * uSeed) {
    if (uSeedY > 0.0) {
      p.x = uDistortionX;
    } else {
      p.x = 1.0 - (p.x + uDistortionX);
    }
  }
  p.x += disp * uSeedX * (uSeed / 5.0);
  p.y += disp * uSeedY * (uSeed / 5.0);

  // RGB Shift (색수차 - Chromatic Aberration)
  vec2 offset = uAmount * vec2(cos(uAngle), sin(uAngle));
  vec4 cr = texture2D(inputBuffer, p + offset);
  vec4 cga = texture2D(inputBuffer, p);
  vec4 cb = texture2D(inputBuffer, p - offset);
  vec4 finalCol = vec4(cr.r, cga.g, cb.b, cga.a);

  // Mild noise
  vec4 snow = 200.0 * uAmount * vec4(rand(vec2(xs * uSeed, ys * uSeed * 50.0)) * 0.2);
  finalCol += snow;

  outputColor = finalCol;
}
`;

export class DigitalGlitchEffect extends Effect {
  private activeUniform: THREE.Uniform<number>;
  private amountUniform: THREE.Uniform<number>;
  private angleUniform: THREE.Uniform<number>;
  private seedUniform: THREE.Uniform<number>;
  private seedXUniform: THREE.Uniform<number>;
  private seedYUniform: THREE.Uniform<number>;
  private distortionXUniform: THREE.Uniform<number>;
  private distortionYUniform: THREE.Uniform<number>;
  private colSUniform: THREE.Uniform<number>;

  constructor() {
    const activeUniform = new THREE.Uniform(0.0);
    const amountUniform = new THREE.Uniform(0.008);
    const angleUniform = new THREE.Uniform(0.0);
    const seedUniform = new THREE.Uniform(0.02);
    const seedXUniform = new THREE.Uniform(0.02);
    const seedYUniform = new THREE.Uniform(0.02);
    const distortionXUniform = new THREE.Uniform(0.5);
    const distortionYUniform = new THREE.Uniform(0.6);
    const colSUniform = new THREE.Uniform(0.05);

    super('DigitalGlitchEffect', digitalGlitchFragmentShader, {
      uniforms: new Map([
        ['uActive', activeUniform],
        ['uAmount', amountUniform],
        ['uAngle', angleUniform],
        ['uSeed', seedUniform],
        ['uSeedX', seedXUniform],
        ['uSeedY', seedYUniform],
        ['uDistortionX', distortionXUniform],
        ['uDistortionY', distortionYUniform],
        ['uColS', colSUniform]
      ])
    });

    this.activeUniform = activeUniform;
    this.amountUniform = amountUniform;
    this.angleUniform = angleUniform;
    this.seedUniform = seedUniform;
    this.seedXUniform = seedXUniform;
    this.seedYUniform = seedYUniform;
    this.distortionXUniform = distortionXUniform;
    this.distortionYUniform = distortionYUniform;
    this.colSUniform = colSUniform;
  }

  setActive(active: boolean) {
    this.activeUniform.value = active ? 1.0 : 0.0;
  }

  get isActive(): boolean {
    return this.activeUniform.value > 0.5;
  }

  updateParameters(mode: 'mild' | 'wild' = 'mild') {
    if (!this.isActive) return;
    if (mode === 'mild') {
      this.amountUniform.value = Math.random() / 90.0;
      this.angleUniform.value = THREE.MathUtils.randFloat(-Math.PI, Math.PI);
      this.distortionXUniform.value = THREE.MathUtils.randFloat(0, 1);
      this.distortionYUniform.value = THREE.MathUtils.randFloat(0, 1);
      this.seedXUniform.value = THREE.MathUtils.randFloat(-0.3, 0.3);
      this.seedYUniform.value = THREE.MathUtils.randFloat(-0.3, 0.3);
      this.seedUniform.value = Math.random();
    } else {
      this.amountUniform.value = Math.random() / 30.0;
      this.angleUniform.value = THREE.MathUtils.randFloat(-Math.PI, Math.PI);
      this.distortionXUniform.value = THREE.MathUtils.randFloat(0, 1);
      this.distortionYUniform.value = THREE.MathUtils.randFloat(0, 1);
      this.seedXUniform.value = THREE.MathUtils.randFloat(-1.0, 1.0);
      this.seedYUniform.value = THREE.MathUtils.randFloat(-1.0, 1.0);
      this.seedUniform.value = Math.random();
    }
  }
}

export interface RenderStatsData {
  fps: number;
  frameTime: number;
  triangles: number;
  vertices: number;
  objects: number;
  calls: number;
  geometries: number;
  textures: number;
  programs: number;
  lines: number;
  points: number;
  resolution: string;
}

// ============================================================================
// [물리 충돌 엔진] 로컬 삼각형 BVH + 정확한 OBB 변환 + 양방향 삼각형 교차 검사
// ============================================================================
interface BVHNode {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  left: number;
  right: number;
  triStart: number;
  triCount: number;
}

class PartCollisionCollider {
  public jointId: string;
  public jointObj: THREE.Object3D;
  public localBox = new THREE.Box3();
  public localOBB = new OBB();
  public worldOBB = new OBB();

  public triVertices: Float32Array;
  public triIndices: Uint32Array;
  public nodes: BVHNode[] = [];
  public triangleCount = 0;

  private invJointMatrix = new THREE.Matrix4();
  private meshToJointMatrix = new THREE.Matrix4();
  private tempVecA = new THREE.Vector3();
  private tempVecB = new THREE.Vector3();
  private tempVecC = new THREE.Vector3();

  constructor(jointId: string, jointObj: THREE.Object3D, meshes: THREE.Mesh[]) {
    this.jointId = jointId;
    this.jointObj = jointObj;

    jointObj.updateWorldMatrix(true, false);
    this.invJointMatrix.copy(jointObj.matrixWorld).invert();

    let totalTriCount = 0;
    for (const mesh of meshes) {
      const geo = mesh.geometry;
      if (!geo || !geo.attributes.position) continue;
      totalTriCount += geo.index ? Math.floor(geo.index.count / 3) : Math.floor(geo.attributes.position.count / 3);
    }
    // BVH 탐색은 O(log N)이므로 60,000 삼각형까지는 100% 무손실 유지 (큰 평면 삼각형 누락 방지)
    const stride = Math.max(1, Math.ceil(totalTriCount / 60000));

    const rawTris: number[] = [];
    this.localBox.makeEmpty();

    for (const mesh of meshes) {
      const geo = mesh.geometry;
      if (!geo || !geo.attributes.position) continue;
      mesh.updateWorldMatrix(true, false);
      this.meshToJointMatrix.multiplyMatrices(this.invJointMatrix, mesh.matrixWorld);

      const pos = geo.attributes.position;
      const index = geo.index;
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

      for (let t = 0; t < triCount; t += stride) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        this.tempVecA.fromBufferAttribute(pos, i0).applyMatrix4(this.meshToJointMatrix);
        this.tempVecB.fromBufferAttribute(pos, i1).applyMatrix4(this.meshToJointMatrix);
        this.tempVecC.fromBufferAttribute(pos, i2).applyMatrix4(this.meshToJointMatrix);

        rawTris.push(
          this.tempVecA.x, this.tempVecA.y, this.tempVecA.z,
          this.tempVecB.x, this.tempVecB.y, this.tempVecB.z,
          this.tempVecC.x, this.tempVecC.y, this.tempVecC.z
        );
        this.localBox.expandByPoint(this.tempVecA);
        this.localBox.expandByPoint(this.tempVecB);
        this.localBox.expandByPoint(this.tempVecC);
      }
    }

    this.triVertices = new Float32Array(rawTris);
    const numTris = this.triVertices.length / 9;
    this.triangleCount = numTris;
    this.triIndices = new Uint32Array(numTris);
    for (let i = 0; i < numTris; i++) this.triIndices[i] = i;

    if (!this.localBox.isEmpty()) {
      this.localOBB.fromBox3(this.localBox);
    }
    if (numTris > 0) {
      this.buildBVH(0, numTris);
    }
  }

  /**
   * Three.js 내장 OBB.applyMatrix4()는 center에 회전/스케일을 적용하지 않고
   * 평행이동만 더하는 한계가 있어, 비원점 피벗 로봇 링크의 월드 OBB를 직접 정확히 계산
   */
  public updateWorldOBB(): void {
    const m = this.jointObj.matrixWorld;
    const e = m.elements;
    const sx = Math.hypot(e[0], e[1], e[2]);
    const sy = Math.hypot(e[4], e[5], e[6]);
    const sz = Math.hypot(e[8], e[9], e[10]);

    // 1. 중심점: 스케일 + 회전 + 평행이동 전체 변환
    this.worldOBB.center.copy(this.localOBB.center).applyMatrix4(m);

    // 2. 반지름: 양수 스케일 크기 적용 (음수 스케일 방어)
    this.worldOBB.halfSize.set(
      this.localOBB.halfSize.x * sx,
      this.localOBB.halfSize.y * sy,
      this.localOBB.halfSize.z * sz
    );

    // 3. 회전 기저: 스케일이 제거된 정규직교 3x3 행렬 (Matrix3.set은 row-major 입력)
    const invSx = sx > 1e-8 ? 1.0 / sx : 0.0;
    const invSy = sy > 1e-8 ? 1.0 / sy : 0.0;
    const invSz = sz > 1e-8 ? 1.0 / sz : 0.0;
    this.worldOBB.rotation.set(
      e[0] * invSx, e[4] * invSy, e[8] * invSz,
      e[1] * invSx, e[5] * invSy, e[9] * invSz,
      e[2] * invSx, e[6] * invSy, e[10] * invSz
    );
  }

  private buildBVH(start: number, count: number): number {
    const nodeIdx = this.nodes.length;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = start; i < start + count; i++) {
      const base = this.triIndices[i] * 9;
      for (let v = 0; v < 9; v += 3) {
        const x = this.triVertices[base + v];
        const y = this.triVertices[base + v + 1];
        const z = this.triVertices[base + v + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
    }

    const node: BVHNode = {
      minX, minY, minZ, maxX, maxY, maxZ,
      left: -1, right: -1,
      triStart: start, triCount: count
    };
    this.nodes.push(node);

    if (count <= 6) return nodeIdx;

    const extX = maxX - minX;
    const extY = maxY - minY;
    const extZ = maxZ - minZ;
    const axis = extX >= extY && extX >= extZ ? 0 : (extY >= extZ ? 1 : 2);
    const splitPos = axis === 0 ? (minX + maxX) * 0.5 : (axis === 1 ? (minY + maxY) * 0.5 : (minZ + maxZ) * 0.5);

    let mid = start;
    for (let i = start; i < start + count; i++) {
      const base = this.triIndices[i] * 9;
      const centroid = (this.triVertices[base + axis] + this.triVertices[base + 3 + axis] + this.triVertices[base + 6 + axis]) / 3;
      if (centroid < splitPos) {
        const tmp = this.triIndices[i];
        this.triIndices[i] = this.triIndices[mid];
        this.triIndices[mid] = tmp;
        mid++;
      }
    }

    if (mid === start || mid === start + count) {
      mid = start + (count >> 1);
    }

    node.left = this.buildBVH(start, mid - start);
    node.right = this.buildBVH(mid, start + count - mid);
    return nodeIdx;
  }

  public dispose(): void {
    this.nodes = [];
  }
}

/**
 * Zero-allocation 선분-삼각형 교차 판정 (Möller–Trumbore)
 */
function segmentIntersectsTriangle(
  sx: number, sy: number, sz: number,
  ex: number, ey: number, ez: number,
  v0x: number, v0y: number, v0z: number,
  e1x: number, e1y: number, e1z: number,
  e2x: number, e2y: number, e2z: number
): boolean {
  const dx = ex - sx, dy = ey - sy, dz = ez - sz;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-10) return false;

  const invDet = 1.0 / det;
  const tx = sx - v0x, ty = sy - v0y, tz = sz - v0z;
  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -1e-6 || u > 1.0 + 1e-6) return false;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -1e-6 || u + v > 1.0 + 1e-6) return false;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t >= -1e-6 && t <= 1.0 + 1e-6;
}

/**
 * 양방향(Symmetric) 3D 삼각형-삼각형 교차 판정 (Zero-allocation)
 * - B의 엣지 vs A 삼각형 + A의 엣지 vs B 삼각형 모두 검사하여
 *   작은 삼각형이 넓은 평면 삼각형 중앙을 관통하는 경우도 100% 포착
 */
function trianglesIntersect(
  ax0: number, ay0: number, az0: number,
  ax1: number, ay1: number, az1: number,
  ax2: number, ay2: number, az2: number,
  bx0: number, by0: number, bz0: number,
  bx1: number, by1: number, bz1: number,
  bx2: number, by2: number, bz2: number
): boolean {
  const e1x = ax1 - ax0, e1y = ay1 - ay0, e1z = az1 - az0;
  const e2x = ax2 - ax0, e2y = ay2 - ay0, e2z = az2 - az0;
  const nax = e1y * e2z - e1z * e2y;
  const nay = e1z * e2x - e1x * e2z;
  const naz = e1x * e2y - e1y * e2x;
  if (nax * nax + nay * nay + naz * naz < 1e-14) return false;

  const db0 = (bx0 - ax0) * nax + (by0 - ay0) * nay + (bz0 - az0) * naz;
  const db1 = (bx1 - ax0) * nax + (by1 - ay0) * nay + (bz1 - az0) * naz;
  const db2 = (bx2 - ax0) * nax + (by2 - ay0) * nay + (bz2 - az0) * naz;
  if ((db0 > 1e-7 && db1 > 1e-7 && db2 > 1e-7) || (db0 < -1e-7 && db1 < -1e-7 && db2 < -1e-7)) return false;

  const f1x = bx1 - bx0, f1y = by1 - by0, f1z = bz1 - bz0;
  const f2x = bx2 - bx0, f2y = by2 - by0, f2z = bz2 - bz0;
  const nbx = f1y * f2z - f1z * f2y;
  const nby = f1z * f2x - f1x * f2z;
  const nbz = f1x * f2y - f1y * f2x;
  if (nbx * nbx + nby * nby + nbz * nbz < 1e-14) return false;

  const da0 = (ax0 - bx0) * nbx + (ay0 - by0) * nby + (az0 - bz0) * nbz;
  const da1 = (ax1 - bx0) * nbx + (ay1 - by0) * nby + (az1 - bz0) * nbz;
  const da2 = (ax2 - bx0) * nbx + (ay2 - by0) * nby + (az2 - bz0) * nbz;
  if ((da0 > 1e-7 && da1 > 1e-7 && da2 > 1e-7) || (da0 < -1e-7 && da1 < -1e-7 && da2 < -1e-7)) return false;

  // 1) B의 3개 엣지 vs 삼각형 A (A 평면을 가로지르는 엣지만 검사)
  if (!((db0 > 1e-7 && db1 > 1e-7) || (db0 < -1e-7 && db1 < -1e-7))) {
    if (segmentIntersectsTriangle(bx0, by0, bz0, bx1, by1, bz1, ax0, ay0, az0, e1x, e1y, e1z, e2x, e2y, e2z)) return true;
  }
  if (!((db1 > 1e-7 && db2 > 1e-7) || (db1 < -1e-7 && db2 < -1e-7))) {
    if (segmentIntersectsTriangle(bx1, by1, bz1, bx2, by2, bz2, ax0, ay0, az0, e1x, e1y, e1z, e2x, e2y, e2z)) return true;
  }
  if (!((db2 > 1e-7 && db0 > 1e-7) || (db2 < -1e-7 && db0 < -1e-7))) {
    if (segmentIntersectsTriangle(bx2, by2, bz2, bx0, by0, bz0, ax0, ay0, az0, e1x, e1y, e1z, e2x, e2y, e2z)) return true;
  }

  // 2) A의 3개 엣지 vs 삼각형 B (B 평면을 가로지르는 엣지만 검사)
  if (!((da0 > 1e-7 && da1 > 1e-7) || (da0 < -1e-7 && da1 < -1e-7))) {
    if (segmentIntersectsTriangle(ax0, ay0, az0, ax1, ay1, az1, bx0, by0, bz0, f1x, f1y, f1z, f2x, f2y, f2z)) return true;
  }
  if (!((da1 > 1e-7 && da2 > 1e-7) || (da1 < -1e-7 && da2 < -1e-7))) {
    if (segmentIntersectsTriangle(ax1, ay1, az1, ax2, ay2, az2, bx0, by0, bz0, f1x, f1y, f1z, f2x, f2y, f2z)) return true;
  }
  if (!((da2 > 1e-7 && da0 > 1e-7) || (da2 < -1e-7 && da0 < -1e-7))) {
    if (segmentIntersectsTriangle(ax2, ay2, az2, ax0, ay0, az0, bx0, by0, bz0, f1x, f1y, f1z, f2x, f2y, f2z)) return true;
  }

  return false;
}

class HighPerfDynamicHose {
  private rootModel: THREE.Object3D;
  private anchorStart: THREE.Object3D;
  private anchorEnd: THREE.Object3D;
  public mesh: THREE.Mesh;
  private geometry: THREE.BufferGeometry;
  private curve: THREE.CubicBezierCurve3;

  private tubularSegments: number;
  private radius: number;
  private radialSegments: number;
  private tension: number;
  private startTension: number;
  private endTension: number;

  private localAxisStart = new THREE.Vector3(0, 1, 0);
  private localAxisEnd = new THREE.Vector3(0, 1, 0);
  private localRefAxis = new THREE.Vector3(1, 0, 0);

  private posAttr: THREE.BufferAttribute;
  private normAttr: THREE.BufferAttribute;
  private posArray: Float32Array;
  private normArray: Float32Array;

  private cosTable: Float32Array;
  private sinTable: Float32Array;

  private tangents: THREE.Vector3[];
  private normals: THREE.Vector3[];
  private binormals: THREE.Vector3[];

  private invRootMatrix = new THREE.Matrix4();
  private relMatrixStart = new THREE.Matrix4();
  private relMatrixEnd = new THREE.Matrix4();
  private vStart = new THREE.Vector3();
  private vEnd = new THREE.Vector3();
  private dirStart = new THREE.Vector3();
  private dirEnd = new THREE.Vector3();
  private refStart = new THREE.Vector3();
  private pCurr = new THREE.Vector3();
  private rotAxis = new THREE.Vector3();

  constructor(options: {
    name: string;
    rootModel: THREE.Object3D;
    anchorStart: THREE.Object3D;
    anchorEnd: THREE.Object3D;
    material: THREE.Material;
    radius?: number;
    tubularSegments?: number;
    radialSegments?: number;
    tension?: number;
    startTension?: number;
    endTension?: number;
  }) {
    this.rootModel = options.rootModel;
    this.anchorStart = options.anchorStart;
    this.anchorEnd = options.anchorEnd;
    this.radius = options.radius ?? 0.04;
    this.tubularSegments = options.tubularSegments ?? 32;
    this.radialSegments = options.radialSegments ?? 16;
    this.tension = options.tension ?? 0.45;
    this.startTension = options.startTension ?? this.tension;
    this.endTension = options.endTension ?? this.tension;

    this.curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3()
    );

    const pointCount = this.tubularSegments + 1;
    this.tangents = Array.from({ length: pointCount }, () => new THREE.Vector3());
    this.normals = Array.from({ length: pointCount }, () => new THREE.Vector3());
    this.binormals = Array.from({ length: pointCount }, () => new THREE.Vector3());

    this.cosTable = new Float32Array(this.radialSegments + 1);
    this.sinTable = new Float32Array(this.radialSegments + 1);
    for (let j = 0; j <= this.radialSegments; j++) {
      const v = (j / this.radialSegments) * Math.PI * 2;
      this.cosTable[j] = -Math.cos(v);
      this.sinTable[j] = Math.sin(v);
    }

    this.updateCurveControlPoints();

    this.geometry = new THREE.TubeGeometry(
      this.curve,
      this.tubularSegments,
      this.radius,
      this.radialSegments,
      false
    );

    this.posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    this.normAttr = this.geometry.attributes.normal as THREE.BufferAttribute;
    this.posArray = this.posAttr.array as Float32Array;
    this.normArray = this.normAttr.array as Float32Array;

    this.mesh = new THREE.Mesh(this.geometry, options.material);
    this.mesh.name = options.name;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;

    this.update();
  }

  private updateCurveControlPoints(): void {
    this.rootModel.updateWorldMatrix(true, false);
    this.anchorStart.updateWorldMatrix(true, false);
    this.anchorEnd.updateWorldMatrix(true, false);

    this.invRootMatrix.copy(this.rootModel.matrixWorld).invert();
    this.relMatrixStart.multiplyMatrices(this.invRootMatrix, this.anchorStart.matrixWorld);
    this.relMatrixEnd.multiplyMatrices(this.invRootMatrix, this.anchorEnd.matrixWorld);

    this.vStart.setFromMatrixPosition(this.relMatrixStart);
    this.vEnd.setFromMatrixPosition(this.relMatrixEnd);

    this.dirStart.copy(this.localAxisStart).transformDirection(this.relMatrixStart);
    this.dirEnd.copy(this.localAxisEnd).transformDirection(this.relMatrixEnd);

    this.refStart.copy(this.localRefAxis).transformDirection(this.relMatrixStart);

    const dist = this.vStart.distanceTo(this.vEnd);
    const handleLengthStart = Math.max(dist * this.startTension, this.radius * 0.5);
    const handleLengthEnd = Math.max(dist * this.endTension, this.radius * 0.5);

    this.curve.v0.copy(this.vStart);
    this.curve.v1.copy(this.vStart).addScaledVector(this.dirStart, handleLengthStart);
    this.curve.v2.copy(this.vEnd).addScaledVector(this.dirEnd, handleLengthEnd);
    this.curve.v3.copy(this.vEnd);
  }

  private computeFrames(): void {
    const segments = this.tubularSegments;

    for (let i = 0; i <= segments; i++) {
      this.curve.getTangentAt(i / segments, this.tangents[i]);
    }

    const t0 = this.tangents[0];
    this.normals[0].crossVectors(t0, this.refStart);
    if (this.normals[0].lengthSq() < 1e-6) {
      this.refStart.set(0, 1, 0);
      if (Math.abs(t0.y) > 0.9) this.refStart.set(1, 0, 0);
      this.normals[0].crossVectors(t0, this.refStart);
    }
    this.normals[0].normalize();
    this.binormals[0].crossVectors(t0, this.normals[0]).normalize();

    for (let i = 1; i <= segments; i++) {
      const prevT = this.tangents[i - 1];
      const currT = this.tangents[i];

      this.rotAxis.crossVectors(prevT, currT);
      const axisLen = this.rotAxis.length();

      if (axisLen > 1e-6) {
        this.rotAxis.multiplyScalar(1 / axisLen);
        const dot = THREE.MathUtils.clamp(prevT.dot(currT), -1, 1);
        const theta = Math.acos(dot);
        this.normals[i].copy(this.normals[i - 1]).applyAxisAngle(this.rotAxis, theta);
      } else {
        this.normals[i].copy(this.normals[i - 1]);
      }

      this.binormals[i].crossVectors(currT, this.normals[i]).normalize();
    }
  }

  public update(): void {
    this.updateCurveControlPoints();
    this.computeFrames();

    const segments = this.tubularSegments;
    const radial = this.radialSegments;
    const radius = this.radius;

    let ptr = 0;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      this.curve.getPointAt(u, this.pCurr);

      const Nx = this.normals[i].x;
      const Ny = this.normals[i].y;
      const Nz = this.normals[i].z;

      const Bx = this.binormals[i].x;
      const By = this.binormals[i].y;
      const Bz = this.binormals[i].z;

      for (let j = 0; j <= radial; j++) {
        const cos = this.cosTable[j];
        const sin = this.sinTable[j];

        let nx = cos * Nx + sin * Bx;
        let ny = cos * Ny + sin * By;
        let nz = cos * Nz + sin * Bz;

        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;

        this.normArray[ptr] = nx;
        this.normArray[ptr + 1] = ny;
        this.normArray[ptr + 2] = nz;

        this.posArray[ptr] = this.pCurr.x + radius * nx;
        this.posArray[ptr + 1] = this.pCurr.y + radius * ny;
        this.posArray[ptr + 2] = this.pCurr.z + radius * nz;

        ptr += 3;
      }
    }

    this.posAttr.needsUpdate = true;
    this.normAttr.needsUpdate = true;
  }

  public dispose(): void {
    if (this.geometry) this.geometry.dispose();
    if (this.mesh) {
      if (Array.isArray(this.mesh.material)) {
        this.mesh.material.forEach(m => m.dispose());
      } else if (this.mesh.material) {
        this.mesh.material.dispose();
      }
    }
  }
}

/**
 * 슬라이더-크랭크 / 텔레스코픽 유압 피스톤 동축 추적 링크
 * - 초기 0° 자세(Rest Pose)에서 두 앵커(Plain Axes)의 원점을 잇는 벡터를 기준으로 삼아,
 *   매 프레임 각 앵커의 부모 로컬 공간에서 최단 회전 쿼터니언(setFromUnitVectors)을 적용한다.
 * - lookAt() 대비 glTF 축 변환 오차, 롤(Roll) 뒤틀림, 180° 플립이 발생하지 않는다.
 */
class DynamicPistonLink {
  public readonly id: string;
  private readonly anchorA: THREE.Object3D;
  private readonly anchorB: THREE.Object3D;
  private readonly restQuatA = new THREE.Quaternion();
  private readonly restQuatB = new THREE.Quaternion();
  private readonly restDirA = new THREE.Vector3();
  private readonly restDirB = new THREE.Vector3();
  private readonly valid: boolean;

  private readonly _worldPosA = new THREE.Vector3();
  private readonly _worldPosB = new THREE.Vector3();
  private readonly _invParent = new THREE.Matrix4();
  private readonly _targetLocal = new THREE.Vector3();
  private readonly _currDir = new THREE.Vector3();
  private readonly _deltaQuat = new THREE.Quaternion();

  constructor(options: { id: string; anchorA: THREE.Object3D; anchorB: THREE.Object3D }) {
    this.id = options.id;
    this.anchorA = options.anchorA;
    this.anchorB = options.anchorB;

    const parentA = this.anchorA.parent;
    const parentB = this.anchorB.parent;
    if (!parentA || !parentB) {
      this.valid = false;
      return;
    }

    parentA.updateWorldMatrix(true, false);
    parentB.updateWorldMatrix(true, false);

    this.restQuatA.copy(this.anchorA.quaternion);
    this.restQuatB.copy(this.anchorB.quaternion);

    this._worldPosA.copy(this.anchorA.position).applyMatrix4(parentA.matrixWorld);
    this._worldPosB.copy(this.anchorB.position).applyMatrix4(parentB.matrixWorld);

    this._invParent.copy(parentA.matrixWorld).invert();
    this._targetLocal.copy(this._worldPosB).applyMatrix4(this._invParent);
    this.restDirA.subVectors(this._targetLocal, this.anchorA.position);

    this._invParent.copy(parentB.matrixWorld).invert();
    this._targetLocal.copy(this._worldPosA).applyMatrix4(this._invParent);
    this.restDirB.subVectors(this._targetLocal, this.anchorB.position);

    if (this.restDirA.lengthSq() < 1e-10 || this.restDirB.lengthSq() < 1e-10) {
      this.valid = false;
      return;
    }

    this.restDirA.normalize();
    this.restDirB.normalize();
    this.valid = true;
  }

  public update(): void {
    if (!this.valid) return;
    const parentA = this.anchorA.parent;
    const parentB = this.anchorB.parent;
    if (!parentA || !parentB) return;

    parentA.updateWorldMatrix(true, false);
    parentB.updateWorldMatrix(true, false);

    this._worldPosA.copy(this.anchorA.position).applyMatrix4(parentA.matrixWorld);
    this._worldPosB.copy(this.anchorB.position).applyMatrix4(parentB.matrixWorld);

    // 1. anchorA(하단 실린더)가 anchorB(상단 로드 핀)를 향하도록 최단 회전
    this._invParent.copy(parentA.matrixWorld).invert();
    this._targetLocal.copy(this._worldPosB).applyMatrix4(this._invParent);
    this._currDir.subVectors(this._targetLocal, this.anchorA.position);
    if (this._currDir.lengthSq() > 1e-10) {
      this._currDir.normalize();
      this._deltaQuat.setFromUnitVectors(this.restDirA, this._currDir);
      this.anchorA.quaternion.copy(this._deltaQuat).multiply(this.restQuatA);
      this.anchorA.updateMatrixWorld(true);
    }

    // 2. anchorB(상단 피스톤 로드)가 anchorA(하단 실린더 핀)를 향하도록 최단 회전
    this._invParent.copy(parentB.matrixWorld).invert();
    this._targetLocal.copy(this._worldPosA).applyMatrix4(this._invParent);
    this._currDir.subVectors(this._targetLocal, this.anchorB.position);
    if (this._currDir.lengthSq() > 1e-10) {
      this._currDir.normalize();
      this._deltaQuat.setFromUnitVectors(this.restDirB, this._currDir);
      this.anchorB.quaternion.copy(this._deltaQuat).multiply(this.restQuatB);
      this.anchorB.updateMatrixWorld(true);
    }
  }
}

const menuBokehFragmentShader = /* glsl */ `
uniform float uFocus;
uniform float uAperture;
uniform float uMaxblur;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  // 바닥면(depthWrite: false) 및 무한 배경 픽셀은 DOF 블러 연산 제외 (퍼포먼스 최적화 및 블러 중복 방지)
  if (depth >= 0.999999) {
    outputColor = inputColor;
    return;
  }
  float viewZ = getViewZ(depth);
  float factor = (uFocus + viewZ);

  // 광학적 피사계 심도 허용 범위(Depth of Field deadzone): 초점면 전후 20cm는 무손실 핀포커스 100% 보장
  float dofDeadzone = 0.20;
  float blurFactor = max(0.0, abs(factor) - dofDeadzone) * sign(factor);
  vec2 dofblur = vec2(clamp(blurFactor * uAperture, -uMaxblur, uMaxblur));

  if (abs(dofblur.x) < 0.00001) {
    outputColor = inputColor;
    return;
  }

  vec2 aspectcorrect = vec2(1.0, aspect);
  vec4 col = inputColor;

  vec2 dofblur9 = dofblur * 0.9;
  vec2 dofblur6 = dofblur * 0.6;
  vec2 dofblur3 = dofblur * 0.3;

  // Outer Ring (반경 0.9, 5-tap 황금각 분포)
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.00,  0.40) * aspectcorrect) * dofblur9, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.38,  0.12) * aspectcorrect) * dofblur9, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.24, -0.32) * aspectcorrect) * dofblur9, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2(-0.24, -0.32) * aspectcorrect) * dofblur9, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2(-0.38,  0.12) * aspectcorrect) * dofblur9, 0.0, 1.0));

  // Mid Ring (반경 0.6, 4-tap 대칭 분포)
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.29,  0.29) * aspectcorrect) * dofblur6, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2(-0.29,  0.29) * aspectcorrect) * dofblur6, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.29, -0.29) * aspectcorrect) * dofblur6, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2(-0.29, -0.29) * aspectcorrect) * dofblur6, 0.0, 1.0));

  // Inner Ring (반경 0.3, 3-tap 삼각 분포)
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.00,  0.35) * aspectcorrect) * dofblur3, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2( 0.30, -0.18) * aspectcorrect) * dofblur3, 0.0, 1.0));
  col += texture2D(inputBuffer, clamp(uv + (vec2(-0.30, -0.18) * aspectcorrect) * dofblur3, 0.0, 1.0));

  outputColor = vec4((col / 13.0).rgb, inputColor.a);
}
`;

class MenuBokehEffect extends Effect {
  private focusUniform: THREE.Uniform<number>;
  private apertureUniform: THREE.Uniform<number>;
  private maxblurUniform: THREE.Uniform<number>;

  constructor(params: { focus?: number; aperture?: number; maxblur?: number } = {}) {
    const focusUniform = new THREE.Uniform(params.focus ?? 2.0);
    const apertureUniform = new THREE.Uniform(params.aperture ?? 0.003);
    const maxblurUniform = new THREE.Uniform(params.maxblur ?? 0.003);

    super('MenuBokehEffect', menuBokehFragmentShader, {
      attributes: EffectAttribute.CONVOLUTION | EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform<any>>([
        ['uFocus', focusUniform],
        ['uAperture', apertureUniform],
        ['uMaxblur', maxblurUniform]
      ])
    });

    this.focusUniform = focusUniform;
    this.apertureUniform = apertureUniform;
    this.maxblurUniform = maxblurUniform;
  }

  set focus(val: number) { this.focusUniform.value = val; }
  get focus(): number { return this.focusUniform.value; }

  set aperture(val: number) { this.apertureUniform.value = val; }
  get aperture(): number { return this.apertureUniform.value; }

  set maxblur(val: number) { this.maxblurUniform.value = val; }
  get maxblur(): number { return this.maxblurUniform.value; }
}

const contactShadowHorizontalBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    hStep: { value: new THREE.Vector4(0.15 / 256.0, 1.2 / 256.0, 2.3 / 256.0, 3.5 / 256.0) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec4 hStep;
    varying vec2 vUv;

    float blurChannelX(float stepX, int ch) {
      if (stepX <= 0.00001) {
        vec4 c = texture2D(tDiffuse, vUv);
        return ch == 0 ? c.r : (ch == 1 ? c.g : (ch == 2 ? c.b : c.a));
      }
      float s0 = ch == 0 ? texture2D(tDiffuse, vUv).r
               : (ch == 1 ? texture2D(tDiffuse, vUv).g
               : (ch == 2 ? texture2D(tDiffuse, vUv).b
               : texture2D(tDiffuse, vUv).a));
      float sum = s0 * 0.25604;

      vec2 uv1p = vec2(vUv.x + stepX, vUv.y);
      vec2 uv1m = vec2(vUv.x - stepX, vUv.y);
      vec2 uv2p = vec2(vUv.x + 2.0 * stepX, vUv.y);
      vec2 uv2m = vec2(vUv.x - 2.0 * stepX, vUv.y);
      vec2 uv3p = vec2(vUv.x + 3.0 * stepX, vUv.y);
      vec2 uv3m = vec2(vUv.x - 3.0 * stepX, vUv.y);

      if (ch == 0) {
        sum += (texture2D(tDiffuse, uv1p).r + texture2D(tDiffuse, uv1m).r) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).r + texture2D(tDiffuse, uv2m).r) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).r + texture2D(tDiffuse, uv3m).r) * 0.04414;
      } else if (ch == 1) {
        sum += (texture2D(tDiffuse, uv1p).g + texture2D(tDiffuse, uv1m).g) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).g + texture2D(tDiffuse, uv2m).g) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).g + texture2D(tDiffuse, uv3m).g) * 0.04414;
      } else if (ch == 2) {
        sum += (texture2D(tDiffuse, uv1p).b + texture2D(tDiffuse, uv1m).b) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).b + texture2D(tDiffuse, uv2m).b) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).b + texture2D(tDiffuse, uv3m).b) * 0.04414;
      } else {
        sum += (texture2D(tDiffuse, uv1p).a + texture2D(tDiffuse, uv1m).a) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).a + texture2D(tDiffuse, uv2m).a) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).a + texture2D(tDiffuse, uv3m).a) * 0.04414;
      }
      return sum;
    }

    void main() {
      float r = blurChannelX(hStep.x, 0);
      float g = blurChannelX(hStep.y, 1);
      float b = blurChannelX(hStep.z, 2);
      float a = blurChannelX(hStep.w, 3);
      gl_FragColor = vec4(r, g, b, a);
    }
  `
};

const contactShadowVerticalBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vStep: { value: new THREE.Vector4(0.15 / 256.0, 1.2 / 256.0, 2.3 / 256.0, 3.5 / 256.0) }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec4 vStep;
    varying vec2 vUv;

    float blurChannelY(float stepY, int ch) {
      if (stepY <= 0.00001) {
        vec4 c = texture2D(tDiffuse, vUv);
        return ch == 0 ? c.r : (ch == 1 ? c.g : (ch == 2 ? c.b : c.a));
      }
      float s0 = ch == 0 ? texture2D(tDiffuse, vUv).r
               : (ch == 1 ? texture2D(tDiffuse, vUv).g
               : (ch == 2 ? texture2D(tDiffuse, vUv).b
               : texture2D(tDiffuse, vUv).a));
      float sum = s0 * 0.25604;

      vec2 uv1p = vec2(vUv.x, vUv.y + stepY);
      vec2 uv1m = vec2(vUv.x, vUv.y - stepY);
      vec2 uv2p = vec2(vUv.x, vUv.y + 2.0 * stepY);
      vec2 uv2m = vec2(vUv.x, vUv.y - 2.0 * stepY);
      vec2 uv3p = vec2(vUv.x, vUv.y + 3.0 * stepY);
      vec2 uv3m = vec2(vUv.x, vUv.y - 3.0 * stepY);

      if (ch == 0) {
        sum += (texture2D(tDiffuse, uv1p).r + texture2D(tDiffuse, uv1m).r) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).r + texture2D(tDiffuse, uv2m).r) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).r + texture2D(tDiffuse, uv3m).r) * 0.04414;
      } else if (ch == 1) {
        sum += (texture2D(tDiffuse, uv1p).g + texture2D(tDiffuse, uv1m).g) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).g + texture2D(tDiffuse, uv2m).g) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).g + texture2D(tDiffuse, uv3m).g) * 0.04414;
      } else if (ch == 2) {
        sum += (texture2D(tDiffuse, uv1p).b + texture2D(tDiffuse, uv1m).b) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).b + texture2D(tDiffuse, uv2m).b) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).b + texture2D(tDiffuse, uv3m).b) * 0.04414;
      } else {
        sum += (texture2D(tDiffuse, uv1p).a + texture2D(tDiffuse, uv1m).a) * 0.21062;
        sum += (texture2D(tDiffuse, uv2p).a + texture2D(tDiffuse, uv2m).a) * 0.11722;
        sum += (texture2D(tDiffuse, uv3p).a + texture2D(tDiffuse, uv3m).a) * 0.04414;
      }
      return sum;
    }

    void main() {
      float r = blurChannelY(vStep.x, 0);
      float g = blurChannelY(vStep.y, 1);
      float b = blurChannelY(vStep.z, 2);
      float a = blurChannelY(vStep.w, 3);
      gl_FragColor = vec4(r, g, b, a);
    }
  `
};

class ContactShadowFloor {
  public group = new THREE.Group();
  public cubeMesh: THREE.Mesh;
  public fillPlane: THREE.Mesh;
  public shadowPlane: THREE.Mesh;
  private blurPlane: THREE.Mesh;
  private blurCamera: THREE.OrthographicCamera;
  private shadowCamera: THREE.OrthographicCamera;
  private renderTarget: THREE.WebGLRenderTarget;
  private renderTargetBlur: THREE.WebGLRenderTarget;
  private depthMaterial: THREE.MeshDepthMaterial;
  private horizontalBlurMaterial: THREE.ShaderMaterial;
  private verticalBlurMaterial: THREE.ShaderMaterial;

  private blurBands: THREE.Vector4;
  private shadowOpacity: number;
  private resolvedShadowFar: number;
  public planeSize: number;

  constructor(config: any, autoShadowFar = 0, renderer?: THREE.WebGLRenderer) {
    const radius = Number(config.radius ?? 2.5);
    const size = radius * 2;
    this.planeSize = size;

    const shadowRadius = Number(config.shadow_radius ?? 0) > 0 ? Number(config.shadow_radius) : radius;
    const offsetX = Number(config.shadow_offset_x ?? 0);
    const offsetZ = Number(config.shadow_offset_z ?? 0);
    const configuredShadowFar = Number(config.shadow_far ?? 0);
    this.resolvedShadowFar = configuredShadowFar > 0
      ? configuredShadowFar
      : (autoShadowFar > 0 ? autoShadowFar : 1.0);

    const fallbackBlur = Number(config.shadow_blur ?? 0.5);
    const blurMin = Math.max(0, Number(config.shadow_blur_min ?? fallbackBlur));
    const blurMax = Math.max(blurMin, Number(config.shadow_blur_max ?? Math.max(fallbackBlur, 3.5)));
    // 4-Band 연속 블러 반경: Band0(바닥 밀착=blurMin) -> Band1 -> Band2 -> Band3(최대 높이=blurMax)
    this.blurBands = new THREE.Vector4(
      blurMin,
      blurMin + (blurMax - blurMin) * (1 / 3),
      blurMin + (blurMax - blurMin) * (2 / 3),
      blurMax
    );
    const shadowFalloff = Math.max(0.01, Number(config.shadow_falloff ?? 2.2));
    const blurFalloff = Math.max(0.01, Number(config.shadow_blur_falloff ?? 1.5));

    const darkness = Number(config.shadow_darkness ?? 1.0);
    this.shadowOpacity = Number(config.shadow_opacity ?? 1.0);
    const planeColor = resolveCssColor(config.plane_color, '#ffffff');
    const planeOpacity = Number(config.plane_opacity ?? 1.0);

    const RT_SIZE = Math.max(128, Number(config.rt_size ?? 1024));
    const supportsHalfFloat = !!(
      renderer &&
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'))
    );
    const rtType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.renderTarget = new THREE.WebGLRenderTarget(RT_SIZE, RT_SIZE, {
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false
    });
    this.renderTarget.texture.generateMipmaps = false;

    this.renderTargetBlur = new THREE.WebGLRenderTarget(RT_SIZE, RT_SIZE, {
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false
    });
    this.renderTargetBlur.texture.generateMipmaps = false;

    // 1. BVH 물리 충돌용 Cube (화면 미출력, visible = false)
    // 윗면이 정확히 y = 0에 오도록 translate
    const cubeThickness = 0.04;
    const cubeGeo = new THREE.BoxGeometry(size, cubeThickness, size);
    cubeGeo.translate(0, -cubeThickness * 0.5, 0);

    const cubeMat = new THREE.MeshBasicMaterial({ visible: false });
    this.cubeMesh = new THREE.Mesh(cubeGeo, cubeMat);
    this.cubeMesh.name = 'base_plate_cube';
    this.cubeMesh.visible = false;
    this.cubeMesh.castShadow = false;
    this.cubeMesh.receiveShadow = false;
    this.group.add(this.cubeMesh);

    // 2. 바닥 평면 지오메트리 (원형으로 XZ 평면에 배치)
    const fillGeometry = new THREE.CircleGeometry(radius, 64).rotateX(Math.PI / 2);

    // 2-1. 바닥 색상 채움 평면 (fillPlane) — 원형
    // rotateX(Math.PI)로 윗면(FrontSide, +Y)을 향하게 함
    // 카메라가 바닥 아래(-Y)로 내려가면 백페이스 컬링으로 100% 자동 투명화!
    const fillPlaneMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(planeColor),
      opacity: planeOpacity,
      transparent: planeOpacity < 1.0,
      depthWrite: false,
      side: THREE.FrontSide
    });
    this.fillPlane = new THREE.Mesh(fillGeometry, fillPlaneMat);
    this.fillPlane.name = 'base_plate_fill';
    this.fillPlane.rotateX(Math.PI);
    this.fillPlane.position.y = -0.0001; // 그림자 평면 바로 아래
    this.fillPlane.renderOrder = 0;
    this.fillPlane.castShadow = false;
    this.fillPlane.receiveShadow = false;
    this.group.add(this.fillPlane);

    // 2-2. Contact Shadow 텍스처 수용 평면 (4-Band R+G+B+A 연속 합성 후 darkness & shadow_opacity 적용)
    const shadowGeometry = (shadowRadius === radius && offsetX === 0 && offsetZ === 0)
      ? fillGeometry
      : new THREE.CircleGeometry(shadowRadius, 64).rotateX(Math.PI / 2);

    const shadowPlaneMat = new THREE.ShaderMaterial({
      uniforms: {
        tShadow: { value: this.renderTarget.texture },
        uDarkness: { value: darkness },
        uShadowOpacity: { value: this.shadowOpacity }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tShadow;
        uniform float uDarkness;
        uniform float uShadowOpacity;
        varying vec2 vUv;
        void main() {
          vec4 s = texture2D(tShadow, vUv);
          float combined = (s.r + s.g + s.b + s.a) * uDarkness;
          float alpha = clamp(combined, 0.0, 1.0) * uShadowOpacity;
          gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide
    });
    this.shadowPlane = new THREE.Mesh(shadowGeometry, shadowPlaneMat);
    this.shadowPlane.name = 'base_plate_shadow';
    this.shadowPlane.position.set(offsetX, 0, offsetZ);
    this.shadowPlane.scale.y = -1;
    this.shadowPlane.renderOrder = 1;
    this.shadowPlane.castShadow = false;
    this.shadowPlane.receiveShadow = false;
    this.group.add(this.shadowPlane);

    // 4. 가우시안 블러용 독립 단위 쿼드 및 카메라
    this.blurPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    this.blurPlane.visible = false;

    this.blurCamera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
    this.blurCamera.position.set(0, 0, 0.5);
    this.blurCamera.lookAt(0, 0, 0);

    // 5. 그림자 캡처용 Orthographic 카메라 (바닥 중심/오프셋에서 위(+Y)를 바라봄)
    this.shadowCamera = new THREE.OrthographicCamera(
      -shadowRadius,
      shadowRadius,
      shadowRadius,
      -shadowRadius,
      0,
      this.resolvedShadowFar
    );
    this.shadowCamera.position.set(offsetX, 0, offsetZ);
    this.shadowCamera.rotation.x = Math.PI / 2;
    this.group.add(this.shadowCamera);

    // 6. 거리 비례 4-Band (RGBA) DepthMaterial (중간~상공에서 blur_min 코어 완전 제거 + depthTest로 바닥 밀착 우선 보존)
    this.depthMaterial = new THREE.MeshDepthMaterial();
    this.depthMaterial.userData.shadowFalloff = { value: shadowFalloff };
    this.depthMaterial.userData.blurFalloff = { value: blurFalloff };
    this.depthMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.shadowFalloff = this.depthMaterial.userData.shadowFalloff;
      shader.uniforms.blurFalloff = this.depthMaterial.userData.blurFalloff;
      shader.fragmentShader = /* glsl */ `
        uniform float shadowFalloff;
        uniform float blurFalloff;
        ${shader.fragmentShader.replace(
          'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
          `float distNorm = clamp( fragCoordZ, 0.0, 1.0 );
          float baseAlpha = pow( max( 0.0, 1.0 - distNorm ), shadowFalloff );
          float blurT = clamp( pow( distNorm, blurFalloff ), 0.0, 1.0 );
          float s = blurT * 3.0;
          float w0 = max( 0.0, 1.0 - abs( s - 0.0 ) );
          float w1 = max( 0.0, 1.0 - abs( s - 1.0 ) );
          float w2 = max( 0.0, 1.0 - abs( s - 2.0 ) );
          float w3 = max( 0.0, 1.0 - abs( s - 3.0 ) );
          gl_FragColor = vec4( baseAlpha * w0, baseAlpha * w1, baseAlpha * w2, baseAlpha * w3 );`
        )}
      `;
    };
    this.depthMaterial.depthTest = true;
    this.depthMaterial.depthWrite = true;
    this.depthMaterial.transparent = false;
    this.depthMaterial.blending = THREE.NoBlending;
    this.depthMaterial.side = THREE.DoubleSide;

    // 7. 4-Band 독립 반경 수평/수직 블러 셰이더 머티리얼 (A 채널 보존을 위해 NoBlending 강제)
    this.horizontalBlurMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(contactShadowHorizontalBlurShader.uniforms),
      vertexShader: contactShadowHorizontalBlurShader.vertexShader,
      fragmentShader: contactShadowHorizontalBlurShader.fragmentShader,
      transparent: false,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false
    });

    this.verticalBlurMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(contactShadowVerticalBlurShader.uniforms),
      vertexShader: contactShadowVerticalBlurShader.vertexShader,
      fragmentShader: contactShadowVerticalBlurShader.fragmentShader,
      transparent: false,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false
    });
  }

  private blurShadow(renderer: THREE.WebGLRenderer, scale: number) {
    this.blurPlane.visible = true;
    const k = (scale * 1.25) / 256.0;

    // 수평 블러 (4-Band 독립 반경)
    this.blurPlane.material = this.horizontalBlurMaterial;
    this.horizontalBlurMaterial.uniforms.tDiffuse.value = this.renderTarget.texture;
    this.horizontalBlurMaterial.uniforms.hStep.value.set(
      this.blurBands.x * k,
      this.blurBands.y * k,
      this.blurBands.z * k,
      this.blurBands.w * k
    );

    renderer.setRenderTarget(this.renderTargetBlur);
    renderer.render(this.blurPlane, this.blurCamera);

    // 수직 블러 (4-Band 독립 반경)
    this.blurPlane.material = this.verticalBlurMaterial;
    this.verticalBlurMaterial.uniforms.tDiffuse.value = this.renderTargetBlur.texture;
    this.verticalBlurMaterial.uniforms.vStep.value.set(
      this.blurBands.x * k,
      this.blurBands.y * k,
      this.blurBands.z * k,
      this.blurBands.w * k
    );

    renderer.setRenderTarget(this.renderTarget);
    renderer.render(this.blurPlane, this.blurCamera);

    this.blurPlane.visible = false;
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    modelGroup: THREE.Object3D,
    jointRings: Record<string, THREE.Mesh>
  ) {
    if (!renderer || !scene || !modelGroup) return;

    // 기준 shadowFar 유지 (수동 설정 또는 로드 시 1회 측정된 로봇 높이 기반) + 그룹 스케일 보정만 반영
    const scaleY = Math.max(0.001, this.group.scale.y);
    const targetFar = Math.max(0.25, this.resolvedShadowFar / scaleY);
    if (Math.abs(this.shadowCamera.far - targetFar) > 0.005) {
      this.shadowCamera.far = targetFar;
      this.shadowCamera.updateProjectionMatrix();
    }

    // 배경 및 바닥 메쉬, 조인트 링 임시 숨김 (로봇 본체만 깊이 버퍼에 투영)
    const initialBackground = scene.background;
    const initialClearAlpha = renderer.getClearAlpha();
    const initialClearColor = new THREE.Color();
    renderer.getClearColor(initialClearColor);
    const initialShadowAutoUpdate = renderer.shadowMap.autoUpdate;

    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);

    this.cubeMesh.visible = false;
    this.fillPlane.visible = false;
    this.shadowPlane.visible = false;
    this.blurPlane.visible = false;

    const hiddenRings: THREE.Mesh[] = [];
    for (const key in jointRings) {
      if (jointRings[key] && jointRings[key].visible) {
        jointRings[key].visible = false;
        hiddenRings.push(jointRings[key]);
      }
    }

    // 모델 월드 행렬 업데이트 보장
    scene.updateMatrixWorld(true);

    scene.overrideMaterial = this.depthMaterial;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, this.shadowCamera);

    scene.overrideMaterial = null;

    // 3단계 캐스케이드 가우시안 블러 (얇은 상공 파츠의 큰 blurMax에서도 고스팅/줄무늬 없이 매끄러운 확산)
    if (this.blurBands.x > 0 || this.blurBands.w > 0) {
      this.blurShadow(renderer, 0.28);
      this.blurShadow(renderer, 0.56);
      this.blurShadow(renderer, 0.90);
    }

    // 원상 복구
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(initialClearColor, initialClearAlpha);
    scene.background = initialBackground;
    renderer.shadowMap.autoUpdate = initialShadowAutoUpdate;

    this.cubeMesh.visible = false; // 충돌체는 항상 비가시
    this.fillPlane.visible = true;
    this.shadowPlane.visible = true;
    for (let i = 0; i < hiddenRings.length; i++) {
      hiddenRings[i].visible = true;
    }
  }

  public dispose() {
    this.renderTarget.dispose();
    this.renderTargetBlur.dispose();
    this.depthMaterial.dispose();
    this.horizontalBlurMaterial.dispose();
    this.verticalBlurMaterial.dispose();
    this.cubeMesh.geometry.dispose();
    if (Array.isArray(this.cubeMesh.material)) {
      this.cubeMesh.material.forEach(m => m.dispose());
    } else {
      this.cubeMesh.material.dispose();
    }
    this.fillPlane.geometry.dispose();
    if (Array.isArray(this.fillPlane.material)) {
      this.fillPlane.material.forEach(m => m.dispose());
    } else {
      this.fillPlane.material.dispose();
    }
    if (this.shadowPlane.geometry && this.shadowPlane.geometry !== this.fillPlane.geometry) {
      this.shadowPlane.geometry.dispose();
    }
    if (Array.isArray(this.shadowPlane.material)) {
      this.shadowPlane.material.forEach(m => m.dispose());
    } else {
      this.shadowPlane.material.dispose();
    }
    this.blurPlane.geometry.dispose();
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}

const MENU_SHADOW_PROXY_LAYER = 15;

class MenuContactShadowFloor {
  public group = new THREE.Group();
  public fillPlane: THREE.Mesh;
  public shadowPlane: THREE.Mesh;
  private blurPlane: THREE.Mesh;
  private blurCamera: THREE.OrthographicCamera;
  private shadowCamera: THREE.OrthographicCamera;
  private renderTarget: THREE.WebGLRenderTarget;
  private renderTargetBlur: THREE.WebGLRenderTarget;
  public depthMaterial: THREE.MeshDepthMaterial;
  public transitionDepthMaterial: THREE.MeshDepthMaterial;
  private horizontalBlurMaterial: THREE.ShaderMaterial;
  private verticalBlurMaterial: THREE.ShaderMaterial;

  private blurBands: THREE.Vector4;
  private shadowOpacity: number;
  public readonly floorY: number;
  public readonly perspectiveScaleX: number;
  public readonly perspectiveScaleZ: number;
  private shadowPlaneMat: THREE.ShaderMaterial;
  private fillPlaneMat: THREE.MeshBasicMaterial;

  constructor(config: MenuFloorConfig, renderer?: THREE.WebGLRenderer) {
    const floorY = Number(config.floorY ?? -9.0);
    this.floorY = floorY;
    const baseScale = Math.max(0, Number(config.shadow_perspective_scale ?? 0.18));
    this.perspectiveScaleX = Math.max(0, Number(config.shadow_perspective_scale_x ?? baseScale));
    this.perspectiveScaleZ = Math.max(0, Number(config.shadow_perspective_scale_z ?? baseScale));
    const floorSize = Number(config.floorSize ?? 150);
    const shadowWidth = Number(config.shadowWidth ?? 12.0);
    const shadowDepth = Number(config.shadowDepth ?? 22.0);
    const shadowCenterZ = Number(config.shadowCenterZ ?? 1.0);
    const shadowFar = Number(config.shadowFar ?? 10.0);
    const RT_SIZE = Math.max(128, Number(config.rtSize ?? 1024));

    const fallbackBlur = Number(config.shadow_blur ?? 2.8);
    const blurMin = Math.max(0, Number(config.shadow_blur_min ?? Math.min(fallbackBlur, 0.4)));
    const blurMax = Math.max(blurMin, Number(config.shadow_blur_max ?? Math.max(fallbackBlur, 4.5)));
    this.blurBands = new THREE.Vector4(
      blurMin,
      blurMin + (blurMax - blurMin) * (1 / 3),
      blurMin + (blurMax - blurMin) * (2 / 3),
      blurMax
    );
    const shadowFalloff = Math.max(0.01, Number(config.shadow_falloff ?? 1.5));
    const blurFalloff = Math.max(0.01, Number(config.shadow_blur_falloff ?? 1.2));

    const darkness = Number(config.shadow_darkness ?? 0.75);
    this.shadowOpacity = Number(config.shadow_opacity ?? 0.35);
    const planeColor = resolveCssColor(config.plane_color, '#ffffff');
    const planeOpacity = Number(config.plane_opacity ?? 1.0);

    this.group.position.set(0, floorY, 0);

    const supportsHalfFloat = !!(
      renderer &&
      renderer.capabilities.isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'))
    );
    const rtType = supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.renderTarget = new THREE.WebGLRenderTarget(RT_SIZE, RT_SIZE, {
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false
    });
    this.renderTarget.texture.generateMipmaps = false;

    this.renderTargetBlur = new THREE.WebGLRenderTarget(RT_SIZE, RT_SIZE, {
      type: rtType,
      depthBuffer: false,
      stencilBuffer: false
    });
    this.renderTargetBlur.texture.generateMipmaps = false;

    // 1. 화면 전체를 덮는 대형 배경 바닥면 (depthWrite: false로 DOF 배제 + Opaque 버킷 유지로 유리 투과 보장)
    const fillGeo = new THREE.PlaneGeometry(floorSize, floorSize).rotateX(Math.PI / 2);
    this.fillPlaneMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(planeColor),
      opacity: planeOpacity,
      transparent: planeOpacity < 1.0,
      depthWrite: false,
      toneMapped: false,
      side: THREE.FrontSide
    });
    this.fillPlane = new THREE.Mesh(fillGeo, this.fillPlaneMat);
    this.fillPlane.name = 'menu_floor_fill';
    this.fillPlane.rotateX(Math.PI); // +Y 윗면이 FrontSide가 되도록 회전
    this.fillPlane.renderOrder = -20;
    this.fillPlane.castShadow = false;
    this.fillPlane.receiveShadow = false;
    this.group.add(this.fillPlane);

    // 2. Contact Shadow 텍스처 수용 평면 (4-Band R+G+B+A 연속 합성 + Opaque 합성 셰이더)
    const shadowGeo = new THREE.PlaneGeometry(shadowWidth, shadowDepth).rotateX(Math.PI / 2);
    this.shadowPlaneMat = new THREE.ShaderMaterial({
      uniforms: {
        tShadow: { value: this.renderTarget.texture },
        uPlaneColor: { value: new THREE.Color(planeColor) },
        uDarkness: { value: darkness },
        uShadowOpacity: { value: this.shadowOpacity },
        uPlaneOpacity: { value: planeOpacity }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tShadow;
        uniform vec3 uPlaneColor;
        uniform float uDarkness;
        uniform float uShadowOpacity;
        uniform float uPlaneOpacity;
        varying vec2 vUv;
        void main() {
          vec4 s = texture2D(tShadow, vUv);
          float combined = (s.r + s.g + s.b + s.a) * uDarkness;
          float edgeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          float edgeY = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
          float factor = clamp(combined * edgeX * edgeY * uShadowOpacity, 0.0, 1.0);
          if (uPlaneOpacity >= 1.0) {
            gl_FragColor = vec4(mix(uPlaneColor, vec3(0.0), factor), 1.0);
          } else {
            gl_FragColor = vec4(vec3(0.0), factor);
          }
          #include <colorspace_fragment>
        }
      `,
      transparent: planeOpacity < 1.0,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.FrontSide
    });
    this.shadowPlane = new THREE.Mesh(shadowGeo, this.shadowPlaneMat);
    this.shadowPlane.name = 'menu_floor_shadow';
    this.shadowPlane.position.set(0, 0.002, shadowCenterZ);
    this.shadowPlane.scale.y = -1;
    this.shadowPlane.renderOrder = -19;
    this.shadowPlane.castShadow = false;
    this.shadowPlane.receiveShadow = false;
    this.group.add(this.shadowPlane);

    // 3. 가우시안 블러용 단위 쿼드 및 카메라
    this.blurPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    this.blurPlane.visible = false;

    this.blurCamera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
    this.blurCamera.position.set(0, 0, 0.5);
    this.blurCamera.lookAt(0, 0, 0);

    // 4. 바닥에서 위(+Y)를 올려다보는 Orthographic 그림자 카메라 (전용 Proxy Layer 15만 격리 캡처)
    this.shadowCamera = new THREE.OrthographicCamera(
      -shadowWidth / 2,
      shadowWidth / 2,
      shadowDepth / 2,
      -shadowDepth / 2,
      0,
      shadowFar
    );
    this.shadowCamera.position.set(0, 0, shadowCenterZ);
    this.shadowCamera.rotation.x = Math.PI / 2;
    this.shadowCamera.layers.set(MENU_SHADOW_PROXY_LAYER);
    this.group.add(this.shadowCamera);

    // 5. 거리 비례 4-Band (RGBA) DepthMaterial (공용 기본 + 전환 카드 개별 페이드용)
    this.depthMaterial = this.createDepthMaterial(shadowFalloff, blurFalloff, 1.0, floorY, this.perspectiveScaleX, this.perspectiveScaleZ);
    this.transitionDepthMaterial = this.createDepthMaterial(shadowFalloff, blurFalloff, 1.0, floorY, this.perspectiveScaleX, this.perspectiveScaleZ);

    this.horizontalBlurMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(contactShadowHorizontalBlurShader.uniforms),
      vertexShader: contactShadowHorizontalBlurShader.vertexShader,
      fragmentShader: contactShadowHorizontalBlurShader.fragmentShader,
      transparent: false,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false
    });

    this.verticalBlurMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(contactShadowVerticalBlurShader.uniforms),
      vertexShader: contactShadowVerticalBlurShader.vertexShader,
      fragmentShader: contactShadowVerticalBlurShader.fragmentShader,
      transparent: false,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false
    });
  }

  private createDepthMaterial(
    shadowFalloff: number,
    blurFalloff: number,
    initialFactor: number,
    floorY: number,
    perspectiveScaleX: number,
    perspectiveScaleZ: number
  ): THREE.MeshDepthMaterial {
    const mat = new THREE.MeshDepthMaterial();
    mat.userData.shadowFalloff = { value: shadowFalloff };
    mat.userData.blurFalloff = { value: blurFalloff };
    mat.userData.uFactor = { value: initialFactor };
    mat.userData.uFloorY = { value: floorY };
    mat.userData.uPerspectiveScaleX = { value: perspectiveScaleX };
    mat.userData.uPerspectiveScaleZ = { value: perspectiveScaleZ };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.shadowFalloff = mat.userData.shadowFalloff;
      shader.uniforms.blurFalloff = mat.userData.blurFalloff;
      shader.uniforms.uFactor = mat.userData.uFactor;
      shader.uniforms.uFloorY = mat.userData.uFloorY;
      shader.uniforms.uPerspectiveScaleX = mat.userData.uPerspectiveScaleX;
      shader.uniforms.uPerspectiveScaleZ = mat.userData.uPerspectiveScaleZ;
      shader.vertexShader = /* glsl */ `
        uniform float uFloorY;
        uniform float uPerspectiveScaleX;
        uniform float uPerspectiveScaleZ;
        ${shader.vertexShader.replace(
          '#include <project_vertex>',
          `vec4 shadowWorldPos = modelMatrix * vec4( transformed, 1.0 );
          float shadowHeight = max( 0.0, shadowWorldPos.y - uFloorY );
          float shadowPScaleX = 1.0 + shadowHeight * uPerspectiveScaleX;
          float shadowPScaleZ = 1.0 + shadowHeight * uPerspectiveScaleZ;
          shadowWorldPos.x *= shadowPScaleX;
          shadowWorldPos.z *= shadowPScaleZ;
          vec4 mvPosition = viewMatrix * shadowWorldPos;
          gl_Position = projectionMatrix * mvPosition;`
        )}
      `;
      shader.fragmentShader = /* glsl */ `
        uniform float shadowFalloff;
        uniform float blurFalloff;
        uniform float uFactor;
        ${shader.fragmentShader.replace(
          'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
          `float distNorm = clamp( fragCoordZ, 0.0, 1.0 );
          float baseAlpha = pow( max( 0.0, 1.0 - distNorm ), shadowFalloff ) * uFactor;
          float blurT = clamp( pow( distNorm, blurFalloff ), 0.0, 1.0 );
          float s = blurT * 3.0;
          float w0 = max( 0.0, 1.0 - abs( s - 0.0 ) );
          float w1 = max( 0.0, 1.0 - abs( s - 1.0 ) );
          float w2 = max( 0.0, 1.0 - abs( s - 2.0 ) );
          float w3 = max( 0.0, 1.0 - abs( s - 3.0 ) );
          gl_FragColor = vec4( baseAlpha * w0, baseAlpha * w1, baseAlpha * w2, baseAlpha * w3 );`
        )}
      `;
    };
    mat.depthTest = true;
    mat.depthWrite = true;
    mat.transparent = false;
    mat.blending = THREE.NoBlending;
    mat.side = THREE.DoubleSide;
    return mat;
  }

  public setTransitionShadowFactor(factor: number) {
    const clamped = Math.max(0, Math.min(1, factor));
    this.transitionDepthMaterial.userData.uFactor.value = clamped;
  }

  public setFloorColor(hex: string) {
    const resolved = resolveCssColor(hex, '#ffffff');
    this.fillPlaneMat.color.set(resolved);
    this.shadowPlaneMat.uniforms.uPlaneColor.value.set(resolved);
  }

  public setFade(factor: number) {
    const clamped = Math.max(0, Math.min(1, factor));
    this.shadowPlaneMat.uniforms.uShadowOpacity.value = this.shadowOpacity * clamped;
  }

  public clearShadow(renderer: THREE.WebGLRenderer) {
    if (!renderer) return;
    const initialClearAlpha = renderer.getClearAlpha();
    const initialClearColor = new THREE.Color();
    renderer.getClearColor(initialClearColor);
    const prevTarget = renderer.getRenderTarget();

    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.setRenderTarget(this.renderTargetBlur);
    renderer.clear();

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(initialClearColor, initialClearAlpha);
  }

  private blurShadow(renderer: THREE.WebGLRenderer, scale: number) {
    this.blurPlane.visible = true;
    const k = (scale * 1.25) / 256.0;

    this.blurPlane.material = this.horizontalBlurMaterial;
    this.horizontalBlurMaterial.uniforms.tDiffuse.value = this.renderTarget.texture;
    this.horizontalBlurMaterial.uniforms.hStep.value.set(
      this.blurBands.x * k,
      this.blurBands.y * k,
      this.blurBands.z * k,
      this.blurBands.w * k
    );

    renderer.setRenderTarget(this.renderTargetBlur);
    renderer.render(this.blurPlane, this.blurCamera);

    this.blurPlane.material = this.verticalBlurMaterial;
    this.verticalBlurMaterial.uniforms.tDiffuse.value = this.renderTargetBlur.texture;
    this.verticalBlurMaterial.uniforms.vStep.value.set(
      this.blurBands.x * k,
      this.blurBands.y * k,
      this.blurBands.z * k,
      this.blurBands.w * k
    );

    renderer.setRenderTarget(this.renderTarget);
    renderer.render(this.blurPlane, this.blurCamera);

    this.blurPlane.visible = false;
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene
  ) {
    if (!renderer || !scene) return;

    const initialBackground = scene.background;
    const initialClearAlpha = renderer.getClearAlpha();
    const initialClearColor = new THREE.Color();
    renderer.getClearColor(initialClearColor);
    const initialShadowAutoUpdate = renderer.shadowMap.autoUpdate;

    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);

    this.blurPlane.visible = false;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    // shadowCamera가 Layer 15(Shadow Proxy)만 보므로 overrideMaterial이나 다른 객체 숨김 없이 직접 렌더
    renderer.render(scene, this.shadowCamera);

    // 3단계 캐스케이드 가우시안 블러 (4-Band 거리 가변 블러)
    if (this.blurBands.x > 0 || this.blurBands.w > 0) {
      this.blurShadow(renderer, 0.28);
      this.blurShadow(renderer, 0.56);
      this.blurShadow(renderer, 0.90);
    }

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(initialClearColor, initialClearAlpha);
    scene.background = initialBackground;
    renderer.shadowMap.autoUpdate = initialShadowAutoUpdate;
  }

  public dispose() {
    this.renderTarget.dispose();
    this.renderTargetBlur.dispose();
    this.depthMaterial.dispose();
    this.transitionDepthMaterial.dispose();
    this.horizontalBlurMaterial.dispose();
    this.verticalBlurMaterial.dispose();
    this.fillPlane.geometry.dispose();
    this.fillPlaneMat.dispose();
    this.shadowPlane.geometry.dispose();
    this.shadowPlaneMat.dispose();
    this.blurPlane.geometry.dispose();
    if (this.group.parent) {
      this.group.parent.remove(this.group);
    }
  }
}

class ThreeEngine {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(80, 1, 0.1, 1000);
  renderer!: THREE.WebGLRenderer;
  handRenderer: THREE.WebGLRenderer | null = null;
  menuComposer!: PPComposer;
  menuOutlineEffect!: PPOutlineEffect;
  menuBokehEffect!: MenuBokehEffect;
  menuBokehPass!: PPEffectPass;

  viewerComposer!: PPComposer;
  viewerOutlineEffect!: PPOutlineEffect;
  viewerGlitchEffect!: DigitalGlitchEffect;
  glitchEndTime = 0;
  wasLimitOrCollisionActive = false;
  get composer() { return this.menuComposer; }
  set composer(val: PPComposer) { this.menuComposer = val; }

  menuGroup = new THREE.Group();
  helixGroup = new THREE.Group();
  menuShadowProxyGroup = new THREE.Group();
  private menuShadowProxyGeo: THREE.BufferGeometry | null = null;
  private menuShadowProxyMat: THREE.MeshBasicMaterial | null = null;
  private ledMaterials: (THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial)[] = [];
  private catalogLedConfig: Partial<LedConfig> = {};
  private activeLedConfig: LedConfig = { ...DEFAULT_LED_CONFIG };
  private _ledOffColor = new THREE.Color('#c8c8c8');
  private _ledBlackColor = new THREE.Color(0x000000);
  modelGroup = new THREE.Group();
  viewerLightGroup = new THREE.Group();
  menuLightGroup = new THREE.Group();

  handScene = new THREE.Scene();
  handCamera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
  lastRenderTime = performance.now();
  lastStatsTime = 0;
  fpsFrameCount = 0;
  fpsLastCalcTime = performance.now();
  currentFPS = 60;
  currentFrameTime = 16.6;
  mixer: THREE.AnimationMixer | null = null;

  CATALOG_DATA: any[] = [];
  JOINT_CONFIG: JointConfigItem[] = [];
  rawConfigVariables: Record<string, number> = {};
  loadedJoints: Record<string, THREE.Object3D> = {};
  jointRings: Record<string, THREE.Mesh> = {};
  logicalTargets: Record<string, number> = {};
  jointAnimations: Record<string, any> = {};

  // ====================================================
  // [관절 텔레메트리, 캘리브레이션 & 물리 충돌 프로퍼티]
  // ====================================================
  jointTelemetry: Record<string, JointTelemetry> = {};
  partColliders: Record<string, PartCollisionCollider> = {};
  activeCollisionPairs: [string, string][] = [];
  pairMaskedTrianglesA = new Map<string, Set<number>>();
  pairMaskedTrianglesB = new Map<string, Set<number>>();
  isCalibrationBypass = false;
  lastCollisionPair: [string, string] | null = null;

  private statusHudEl: HTMLDivElement | null = null;
  private statusHudVisible = true;
  private keydownHandler: (e: KeyboardEvent) => void;
  private bToAMatrix = new THREE.Matrix4();
  private invAMatrix = new THREE.Matrix4();
  private bvhStackA = new Int32Array(4096);
  private bvhStackB = new Int32Array(4096);

  dynamicHoses: HighPerfDynamicHose[] = [];
  dynamicPistons: DynamicPistonLink[] = [];
  currentModelRoot: THREE.Object3D | null = null;
  contactShadowFloor: ContactShadowFloor | null = null;
  contactShadowTargetJoint: THREE.Object3D | null = null;
  menuFloor: MenuContactShadowFloor | null = null;
  private _tempFloorPos = new THREE.Vector3();

  selectableNodeNames: string[] = [];
  selectedMesh: THREE.Object3D | null = null;
  selectionColor = new THREE.Color(resolveCssColor(VIEWER_CONFIG.visuals.selection?.tint_color, '#00a141')).getHex();
  selectionAlpha = Number(VIEWER_CONFIG.visuals.selection?.tint_alpha ?? 1.0);
  selectionFades = new Map<string, any>();
  SELECTION_FADE_DURATION = 0.5;
  private _tempSelectionColor = new THREE.Color();
  private _tempTargetModelPos = new THREE.Vector3();
  private _tempHoverWorldPos = new THREE.Vector3();

  currentHoverMesh: THREE.Object3D | null = null;

  raycaster = new THREE.Raycaster();
  menuRaycaster = new THREE.Raycaster();

  isTransitioning = false;
  isResetSequenceActive = false;
  isFirstMenuLoad = true;
  isIntroAnimating = false;
  introCameraLookAt = new THREE.Vector3(0, -5, 12);
  introCameraUp = new THREE.Vector3(0, 0, -1);

  targetCamPos = new THREE.Vector3(0, 0, 0);
  targetFOV = 80;
  targetScrollIndex = 0;
  currentMenuFocusDistance = 2.0;
  private focusCardWorldPos = new THREE.Vector3();

  baseScale = 1.0;
  currentZoomPercent = 100;

  overlayProgress = 0;
  OVERLAY_DURATION = 1000;

  menuThumbnailCache = new Map<string, HTMLImageElement>();

  transitionData = {
    isActive: false, mode: null as string | null, mesh: null as any, meshId: null as string | null, meshName: null as string | null, startTime: 0, duration: 1000,
    startWorldPos: new THREE.Vector3(), startWorldRot: new THREE.Quaternion(), startWorldScale: new THREE.Vector3(),
    targetLocalPos: new THREE.Vector3(), targetLocalRot: new THREE.Euler(), targetLocalScale: new THREE.Vector3()
  };

  animationId: number | null = null;
  resizeHandler: () => void;

  updateBackgroundColorFromCSS() {
    if (typeof window === 'undefined') return;
    const rawHex = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#ffffff';
    if (this.renderer) {
      this.renderer.setClearColor(rawHex, 1.0);
    }
    if (this.menuFloor) {
      this.menuFloor.setFloorColor(rawHex);
    }
  }

  constructor() {
    this.scene.background = null;
    this.scene.add(this.modelGroup);
    this.menuGroup.add(this.helixGroup);
    this.scene.add(this.menuGroup);
    this.scene.add(this.menuShadowProxyGroup);
    this.scene.add(this.viewerLightGroup);
    this.scene.add(this.menuLightGroup);

    this.camera.layers.enable(1);
    this.menuRaycaster.layers.set(1);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    this.viewerLightGroup.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(2.2, 3.2, 2.2);
    keyLight.target.position.set(0, 0.25, 0);
    this.viewerLightGroup.add(keyLight.target);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0001;
    keyLight.shadow.normalBias = 0.008;
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 6.0;
    keyLight.shadow.camera.left = -0.65;
    keyLight.shadow.camera.right = 0.65;
    keyLight.shadow.camera.top = 0.85;
    keyLight.shadow.camera.bottom = -0.15;
    this.viewerLightGroup.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd0e0ff, 0.8);
    fillLight.position.set(-3.0, 1.5, 2.0);
    fillLight.castShadow = false;
    this.viewerLightGroup.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.8);
    rimLight.position.set(0, 3.5, -4.5);
    rimLight.castShadow = false;
    this.viewerLightGroup.add(rimLight);

    const menuAmbient = new THREE.AmbientLight(0xffffff, 0.9);
    this.menuLightGroup.add(menuAmbient);

    // 나선형 갤러리 카드 궤적(X축 -90도 회전 구도, 중심 (0,-5,0), 0번 카드 (0,-2,0))에 맞춰 투영 각도 정밀 정렬
    const menuKeyLight = new THREE.DirectionalLight(0xffffff, 9.5);
    menuKeyLight.position.set(-3.5, -0.6, -2.0);
    menuKeyLight.target.position.set(1.8, -2.6, 0.8);
    menuKeyLight.castShadow = true;
    menuKeyLight.shadow.mapSize.width = 1024;
    menuKeyLight.shadow.mapSize.height = 1024;
    menuKeyLight.shadow.bias = -0.0001;
    menuKeyLight.shadow.normalBias = 0.015;
    menuKeyLight.shadow.camera.near = 0.5;
    menuKeyLight.shadow.camera.far = 14.0;
    menuKeyLight.shadow.camera.left = -4.5;
    menuKeyLight.shadow.camera.right = 4.5;
    menuKeyLight.shadow.camera.top = 4.0;
    menuKeyLight.shadow.camera.bottom = -4.0;
    this.menuLightGroup.add(menuKeyLight);
    this.menuLightGroup.add(menuKeyLight.target);

    const menuTopRim = new THREE.DirectionalLight(0xffffff, 1.8);
    menuTopRim.position.set(0, -0.5, -4.5);
    menuTopRim.target.position.set(0, -2.0, 0);
    this.menuLightGroup.add(menuTopRim);
    this.menuLightGroup.add(menuTopRim.target);

    const menuRightFill = new THREE.DirectionalLight(0xffffff, 1.0);
    menuRightFill.position.set(4.0, -0.5, -1.5);
    menuRightFill.target.position.set(0, -2.0, 0);
    this.menuLightGroup.add(menuRightFill);
    this.menuLightGroup.add(menuRightFill.target);

    const menuLeftFill = new THREE.DirectionalLight(0xffffff, 0.8);
    menuLeftFill.position.set(-4.0, -0.5, -1.5);
    menuLeftFill.target.position.set(0, -2.0, 0);
    this.menuLightGroup.add(menuLeftFill);
    this.menuLightGroup.add(menuLeftFill.target);

    const menuBottomUp = new THREE.DirectionalLight(0xffffff, 0.8);
    menuBottomUp.position.set(0, 0.0, 3.5);
    menuBottomUp.target.position.set(0, -2.0, 0);
    this.menuLightGroup.add(menuBottomUp);
    this.menuLightGroup.add(menuBottomUp.target);

    [menuAmbient, menuKeyLight, menuTopRim, menuRightFill, menuLeftFill, menuBottomUp].forEach(l => {
      l.layers.enable(0);
      l.layers.enable(1);
    });

    this.menuLightGroup.visible = true;
    this.viewerLightGroup.visible = false;

    this.resizeHandler = this.onWindowResize.bind(this);
    this.keydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'F2' && VIEWER_CONFIG.visuals.status_hud?.allowHotkeyToggle !== false) {
        e.preventDefault();
        this.toggleStatusHud();
      }
    };
  }

  init(container: HTMLElement, handContainer?: HTMLElement | null) {
    if (this.renderer) return;

    this.updateBackgroundColorFromCSS();

    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();

    const rawBgHex = typeof window !== 'undefined'
      ? (getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim() || '#ffffff')
      : '#ffffff';

    this.renderer = new THREE.WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      alpha: true
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(rawBgHex, 1.0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    if (handContainer) {
      this.handRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.handRenderer.setSize(window.innerWidth, window.innerHeight);
      this.handRenderer.setPixelRatio(window.devicePixelRatio);
      this.handRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.handRenderer.setClearColor(0x000000, 0);
      handContainer.appendChild(this.handRenderer.domElement);
    }

    const viewerOutlineConf = (VIEWER_CONFIG.visuals as any).viewer_outline;
    const viewerOutlineOptions = {
      blendFunction: BlendFunction.ALPHA,
      edgeStrength: Number(viewerOutlineConf?.edgeStrength ?? 10.0),
      pulseSpeed: Number(viewerOutlineConf?.pulsePeriod ?? 0) > 0 ? (1.0 / Number(viewerOutlineConf?.pulsePeriod)) : 0.0,
      visibleEdgeColor: new THREE.Color(resolveCssColor(viewerOutlineConf?.visibleEdgeColor, '#00a141')).getHex(),
      hiddenEdgeColor: new THREE.Color(resolveCssColor(viewerOutlineConf?.hiddenEdgeColor, '#006529')).getHex(),
      kernelSize: KernelSize.VERY_LARGE,
      blur: true,
      xRay: viewerOutlineConf?.xRay !== false
    };

    const menuOutlineConf = (VIEWER_CONFIG.visuals as any).menu_outline;
    const menuOutlineOptions = {
      blendFunction: BlendFunction.ALPHA,
      edgeStrength: Number(menuOutlineConf?.edgeStrength ?? 25.0),
      pulseSpeed: Number(menuOutlineConf?.pulsePeriod ?? 0) > 0 ? (1.0 / Number(menuOutlineConf?.pulsePeriod)) : 0.0,
      visibleEdgeColor: new THREE.Color(resolveCssColor(menuOutlineConf?.visibleEdgeColor, '#7bff47')).getHex(),
      hiddenEdgeColor: new THREE.Color(resolveCssColor(menuOutlineConf?.hiddenEdgeColor, '#000000')).getHex(),
      kernelSize: KernelSize.VERY_LARGE,
      blur: true,
      xRay: Boolean(menuOutlineConf?.xRay ?? false)
    };

    // ====================================================
    // [1] 메뉴 모드 전용 pmndrs/postprocessing 파이프라인 (Bloom 제거, Bokeh DOF + OutlineEffect + SMAA)
    // ====================================================
    this.menuComposer = new PPComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 0
    });
    const menuRenderPass = new PPRenderPass(this.scene, this.camera);
    this.menuComposer.addPass(menuRenderPass);

    const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
    this.menuBokehEffect = new MenuBokehEffect({
      focus: dofConf.focus ?? 2.0,
      aperture: dofConf.aperture ?? 0.003,
      maxblur: dofConf.maxblur ?? 0.003
    });
    this.menuBokehPass = new PPEffectPass(this.camera, this.menuBokehEffect);
    this.menuBokehPass.enabled = dofConf.enabled !== false;
    this.menuComposer.addPass(this.menuBokehPass);

    this.menuOutlineEffect = new PPOutlineEffect(this.scene, this.camera, { ...menuOutlineOptions });
    this.menuOutlineEffect.selectionLayer = 11;

    const menuSmaaEffect = new PPSMAAEffect();
    const menuEffectPass = new PPEffectPass(
      this.camera,
      this.menuOutlineEffect,
      menuSmaaEffect
    );
    this.menuComposer.addPass(menuEffectPass);

    // ====================================================
    // [2] 뷰어 모드 전용 pmndrs/postprocessing 파이프라인
    // ====================================================
    this.viewerComposer = new PPComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 2
    });
    const viewerRenderPass = new PPRenderPass(this.scene, this.camera);
    this.viewerComposer.addPass(viewerRenderPass);

    this.viewerOutlineEffect = new PPOutlineEffect(this.scene, this.camera, { ...viewerOutlineOptions });
    this.viewerGlitchEffect = new DigitalGlitchEffect();

    const viewerSmaaEffect = new PPSMAAEffect();
    const viewerEffectPass = new PPEffectPass(
      this.camera,
      this.viewerOutlineEffect,
      this.viewerGlitchEffect,
      viewerSmaaEffect
    );
    this.viewerComposer.addPass(viewerEffectPass);

    this.syncSelectionConfig();
    this.updateOutlineConfig();

    const menuFloorConf = VIEWER_CONFIG.visuals.menu_floor;
    if (menuFloorConf && menuFloorConf.enabled !== false) {
      this.syncMenuFloorConfig({ ...menuFloorConf, plane_color: menuFloorConf.plane_color || rawBgHex });
    }

    window.addEventListener('resize', this.resizeHandler);
    window.addEventListener('keydown', this.keydownHandler);

    this.handCamera.aspect = window.innerWidth / window.innerHeight;
    this.handCamera.position.set(0, 0, 2.0);
    this.handCamera.updateProjectionMatrix();
    handEngine.init(this.handScene, this.handCamera);

    this.initStatusHudDom();

    if (typeof window !== 'undefined') {
      (window as any).threeEngine = this;
    }

    this.startLoop();
  }

  dispose() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    window.removeEventListener('resize', this.resizeHandler);
    window.removeEventListener('keydown', this.keydownHandler);
    if (this.statusHudEl && this.statusHudEl.parentNode) {
      this.statusHudEl.parentNode.removeChild(this.statusHudEl);
      this.statusHudEl = null;
    }
    this.renderer?.dispose();
    this.handRenderer?.dispose();
    this.menuBokehEffect?.dispose();
    this.menuOutlineEffect?.dispose();
    this.menuComposer?.dispose();
    this.viewerComposer?.dispose();
    this.viewerOutlineEffect?.dispose();
    this.viewerGlitchEffect?.dispose();
    this.contactShadowFloor?.dispose();
    this.contactShadowFloor = null;
    this.contactShadowTargetJoint = null;
    this.menuShadowProxyGroup.clear();
    this.menuShadowProxyGeo?.dispose();
    this.menuShadowProxyGeo = null;
    this.menuShadowProxyMat?.dispose();
    this.menuShadowProxyMat = null;
    this.menuFloor?.dispose();
    this.menuFloor = null;
    handEngine.dispose();
  }

  onWindowResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();

    this.handCamera.aspect = window.innerWidth / window.innerHeight;
    this.handCamera.updateProjectionMatrix();

    this.renderer?.setSize(window.innerWidth, window.innerHeight);
    this.handRenderer?.setSize(window.innerWidth, window.innerHeight);
    this.menuComposer?.setSize(window.innerWidth, window.innerHeight);
    this.viewerComposer?.setSize(window.innerWidth, window.innerHeight);
  }

  syncSelectionConfig(config?: any) {
    const conf = config || VIEWER_CONFIG.visuals.selection;
    if (!conf) return;
    if (conf.tint_color) this.selectionColor = new THREE.Color(resolveCssColor(conf.tint_color, '#00a141')).getHex();
    if (conf.tint_alpha !== undefined) this.selectionAlpha = parseFloat(String(conf.tint_alpha));
  }

  updateOutlineConfig(config?: any, menuConfig?: any) {
    const vConf = config || (VIEWER_CONFIG.visuals as any).viewer_outline;
    if (vConf && this.viewerOutlineEffect) {
      if (vConf.edgeStrength !== undefined) this.viewerOutlineEffect.edgeStrength = Number(vConf.edgeStrength);
      if (vConf.visibleEdgeColor) this.viewerOutlineEffect.visibleEdgeColor.set(vConf.visibleEdgeColor);
      if (vConf.hiddenEdgeColor) this.viewerOutlineEffect.hiddenEdgeColor.set(vConf.hiddenEdgeColor);
      if (vConf.pulsePeriod !== undefined) {
        this.viewerOutlineEffect.pulseSpeed = Number(vConf.pulsePeriod) > 0 ? (1.0 / Number(vConf.pulsePeriod)) : 0.0;
      }
    }

    const mConf = menuConfig || (VIEWER_CONFIG.visuals as any).menu_outline || vConf;
    if (mConf && this.menuOutlineEffect) {
      if (mConf.edgeStrength !== undefined) this.menuOutlineEffect.edgeStrength = Number(mConf.edgeStrength);
      if (mConf.visibleEdgeColor) this.menuOutlineEffect.visibleEdgeColor.set(mConf.visibleEdgeColor);
      if (mConf.hiddenEdgeColor) this.menuOutlineEffect.hiddenEdgeColor.set(mConf.hiddenEdgeColor);
      if (mConf.pulsePeriod !== undefined) {
        this.menuOutlineEffect.pulseSpeed = Number(mConf.pulsePeriod) > 0 ? (1.0 / Number(mConf.pulsePeriod)) : 0.0;
      }
    }
  }

  syncMenuFloorConfig(config: MenuFloorConfig) {
    if (this.menuFloor) {
      this.menuFloor.dispose();
      this.menuFloor = null;
    }
    if (config && config.enabled !== false) {
      this.menuFloor = new MenuContactShadowFloor(config, this.renderer);
      const isMenuVisible = useViewerStore.getState().appState === 'MENU' && !this.isIntroAnimating && !this.isFirstMenuLoad;
      this.menuFloor.group.visible = isMenuVisible;
      this.menuShadowProxyGroup.visible = isMenuVisible;
      if (this.isIntroAnimating || this.isFirstMenuLoad) {
        this.menuFloor.setFade(0);
      }
      this.scene.add(this.menuFloor.group);
    } else {
      this.menuShadowProxyGroup.visible = false;
    }
    this.syncMenuShadowProxyMaterials();
  }

  private getDefaultShadowProxyMaterial(): THREE.Material {
    if (this.menuFloor) {
      return this.menuFloor.depthMaterial;
    }
    if (!this.menuShadowProxyMat) {
      this.menuShadowProxyMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: false,
        side: THREE.DoubleSide
      });
    }
    return this.menuShadowProxyMat;
  }

  private syncMenuShadowProxyMaterials() {
    const defaultMat = this.getDefaultShadowProxyMaterial();
    this.menuShadowProxyGroup.children.forEach((proxy: any) => {
      if (proxy.isMesh) {
        proxy.material = proxy.userData?.useTransitionFade && this.menuFloor
          ? this.menuFloor.transitionDepthMaterial
          : defaultMat;
      }
    });
  }

  private applyMenuShadowProxyTransform(card: any) {
    const proxy = card?.userData?.shadowProxy as THREE.Mesh | undefined;
    if (!proxy) return;
    proxy.visible = card.visible && !card.userData.suppressShadow;
    if (!proxy.visible) return;
    proxy.matrix.copy(card.matrixWorld);
    proxy.matrixWorld.copy(card.matrixWorld);
  }

  private syncMenuShadowProxies() {
    this.helixGroup.updateMatrixWorld(true);
    if (this.transitionData.mesh && this.transitionData.mesh.parent !== this.helixGroup) {
      this.transitionData.mesh.updateMatrixWorld(true, false);
    }
    const items = this.helixGroup.children;
    for (let i = 0; i < items.length; i++) {
      this.applyMenuShadowProxyTransform(items[i]);
    }
    if (this.transitionData.mesh && this.transitionData.mesh.parent !== this.helixGroup) {
      this.applyMenuShadowProxyTransform(this.transitionData.mesh);
    }
  }

  triggerViewerGlitch(durationSec?: number) {
    if (!this.viewerGlitchEffect) return;
    const glitchConf = (VIEWER_CONFIG.visuals as any).glitch;
    if (glitchConf && glitchConf.enabled === false) return;
    const dur = durationSec ?? (glitchConf?.duration ?? 0.2);
    const mode = glitchConf?.mode ?? 'mild';
    this.viewerGlitchEffect.setActive(true);
    this.viewerGlitchEffect.updateParameters(mode);
    this.glitchEndTime = performance.now() + (dur * 1000);
  }

  async loadCatalogData(onProgress: (p: number) => void) {
    try {
      const jsonRes = await fetch(`${VIEWER_CONFIG.modelPath}DOOSAN_catalog.json?v=${Date.now()}`);
      if (!jsonRes.ok) throw new Error("DOOSAN_catalog.json 파일을 찾을 수 없습니다.");
      const rawData = await jsonRes.json();
      let robotList = [];
      if (Array.isArray(rawData)) { robotList = rawData; }
      else if (rawData.robots) {
        robotList = rawData.robots;
        if (rawData.settings) {
          const s = rawData.settings;
          if (s.mediapipe) {
            if (s.mediapipe.connectors) Object.assign(VIEWER_CONFIG.visuals.mediapipe.connectors, s.mediapipe.connectors);
            if (s.mediapipe.landmarks) Object.assign(VIEWER_CONFIG.visuals.mediapipe.landmarks, s.mediapipe.landmarks);
          }
          if (s.holo_hand) {
            VIEWER_CONFIG.visuals.holo_hand = Object.assign(VIEWER_CONFIG.visuals.holo_hand || {}, s.holo_hand);
            handEngine.updateHoloStyle(VIEWER_CONFIG.visuals.holo_hand);
          }
          if (s.selection) {
            VIEWER_CONFIG.visuals.selection = Object.assign(VIEWER_CONFIG.visuals.selection || {}, s.selection);
            this.syncSelectionConfig(VIEWER_CONFIG.visuals.selection);
          }
          if (s.viewer_outline) {
            (VIEWER_CONFIG.visuals as any).viewer_outline = Object.assign((VIEWER_CONFIG.visuals as any).viewer_outline || {}, s.viewer_outline);
          }
          if (s.menu_outline) {
            (VIEWER_CONFIG.visuals as any).menu_outline = Object.assign((VIEWER_CONFIG.visuals as any).menu_outline || {}, s.menu_outline);
          }
          const vConf = (VIEWER_CONFIG.visuals as any).viewer_outline;
          this.updateOutlineConfig(vConf, (VIEWER_CONFIG.visuals as any).menu_outline);

          const contactShadowConf = s.contact_shadow || s.menu_floor;
          if (contactShadowConf) {
            VIEWER_CONFIG.visuals.menu_floor = Object.assign(VIEWER_CONFIG.visuals.menu_floor || {}, contactShadowConf);
            this.syncMenuFloorConfig(VIEWER_CONFIG.visuals.menu_floor);
          }
          if (s.led) {
            this.catalogLedConfig = { ...s.led };
            (VIEWER_CONFIG.visuals as any).led = Object.assign((VIEWER_CONFIG.visuals as any).led || { ...DEFAULT_LED_CONFIG }, s.led);
          }
        }
      }
      this.CATALOG_DATA = robotList.map((item: any, index: number) => ({ ...item, no: String(index + 1).padStart(2, '0') }));
      await this.buildMenuGallery(onProgress);
      onProgress(100);
    } catch (e) {
      console.error("[DEBUG] 카탈로그 로드 실패:", e);
      onProgress(100);
    }
  }

  createRoundedRectShape(width: number, height: number, radius: number) {
    const shape = new THREE.Shape(); const x = -width / 2; const y = -height / 2;
    shape.moveTo(x, y + radius); shape.lineTo(x, y + height - radius); shape.quadraticCurveTo(x, y + height, x + radius, y + height);
    shape.lineTo(x + width - radius, y + height); shape.quadraticCurveTo(x + width, y + height, x + width, y + height - radius);
    shape.lineTo(x + width, y + radius); shape.quadraticCurveTo(x + width, y, x + width - radius, y); shape.lineTo(x + radius, y); shape.quadraticCurveTo(x, y, x, y + radius);
    return shape;
  }

  async buildMenuGallery(onProgress?: (p: number) => void): Promise<void> {
    const RADIUS = 3.0; const Y_STEP = -0.7; const THETA_STEP = 0.6; const TOTAL_COUNT = this.CATALOG_DATA.length;
    const panelWidth = 1.2; const panelHeight = 1.2; const shape = this.createRoundedRectShape(panelWidth, panelHeight, 0.08);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 5 });
    geometry.center();

    // 복제 오브젝트(Shadow Proxy) 정리 및 유리판과 동일한 둥근 모서리 ExtrudeGeometry 공유 생성 (불투명/비가시)
    this.menuShadowProxyGroup.clear();
    if (!this.menuShadowProxyGeo) {
      const proxyGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3 });
      proxyGeo.center();
      this.menuShadowProxyGeo = proxyGeo;
    }
    const defaultProxyMat = this.getDefaultShadowProxyMaterial();
    const posAttribute = geometry.attributes.position; const uvAttribute = geometry.attributes.uv;
    for (let i = 0; i < posAttribute.count; i++) {
      const x = posAttribute.getX(i); const y = posAttribute.getY(i); const z = posAttribute.getZ(i);
      if (z > 0) { const u = (x + (panelWidth / 2)) / panelWidth; const v = (y + (panelHeight / 2)) / panelHeight; uvAttribute.setXY(i, u, v); }
      else { uvAttribute.setXY(i, 0, 0); }
    }
    uvAttribute.needsUpdate = true;

    if (TOTAL_COUNT === 0) {
      onProgress?.(100);
      return;
    }

    let loadedCount = 0;
    const updateProgress = () => {
      loadedCount++;
      const pct = Math.min(100, Math.round((loadedCount / TOTAL_COUNT) * 100));
      onProgress?.(pct);
    };

    // 동일 썸네일 중복 다운로드 방지용 이미지 캐시
    const sharedImageCache = this.menuThumbnailCache;
    const imagePromises: Promise<void>[] = [];

    this.CATALOG_DATA.forEach((item, index) => {
      const theta = index * THETA_STEP; const x = RADIUS * Math.sin(theta); const z = RADIUS * Math.cos(theta); const y = index * Y_STEP;
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512; const ctx = canvas.getContext('2d')!;
      const texture = new THREE.CanvasTexture(canvas);
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.colorSpace = THREE.SRGBColorSpace;
      if (this.renderer) {
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      }
      const baseCanvas = document.createElement('canvas'); baseCanvas.width = 512; baseCanvas.height = 512; const baseCtx = baseCanvas.getContext('2d')!;

      const drawContent = (textData: any) => {
        const dataArray = Array.isArray(textData) ? textData : textData.split('').map((c: string) => ({ char: c, isScrambled: false }));
        ctx.clearRect(0, 0, 512, 512); ctx.drawImage(baseCanvas, 0, 0);
        ctx.font = 'bold 36px SCDream, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        let currentX = 30; const baseY = 30;
        dataArray.forEach((d: any) => { if (d.isScrambled) { ctx.fillStyle = resolveCssColor('var(--color-secondary)', '#00ff24'); ctx.globalAlpha = 0.8; } else { ctx.fillStyle = resolveCssColor('var(--color-primary)', '#00a141'); ctx.globalAlpha = 1.0; } ctx.fillText(d.char, currentX, baseY); currentX += ctx.measureText(d.char).width; });
        ctx.globalAlpha = 1.0; texture.needsUpdate = true;
      };

      const paintCardImage = (img: HTMLImageElement) => {
        const cornerRadius = 20; baseCtx.clearRect(0, 0, 512, 512); baseCtx.fillStyle = "rgba(255, 255, 255, 0.08)"; baseCtx.beginPath(); baseCtx.roundRect(0, 0, 512, 512, cornerRadius); baseCtx.fill();
        baseCtx.save(); baseCtx.clip();
        const imgPadding = 40; baseCtx.drawImage(img, 0, 0, 512, 512); // baseCtx.drawImage(img, imgPadding, imgPadding, 512 - imgPadding * 2, 512 - imgPadding * 2);
        baseCtx.restore();
        baseCtx.lineWidth = 4; baseCtx.strokeStyle = "rgba(255, 255, 255, 0.1)"; baseCtx.stroke();
        const currentNo = String(index + 1).padStart(2, '0'); const totalNo = String(TOTAL_COUNT).padStart(2, '0'); const totalSuffix = ` ⁄ ${totalNo}`;
        baseCtx.textBaseline = 'bottom'; baseCtx.textAlign = 'right'; baseCtx.font = '24px SCDream, sans-serif'; baseCtx.fillStyle = resolveCssColor('var(--color-gray)', '#999'); baseCtx.fillText(`${totalSuffix}`, 512 - 30, 512 - 30);
        const suffixWidth = baseCtx.measureText(`${totalSuffix}`).width; baseCtx.font = 'bold 24px SCDream, sans-serif'; baseCtx.fillStyle = resolveCssColor('var(--color-primary)', '#00a141'); baseCtx.fillText(`${currentNo}`, 512 - 30 - suffixWidth, 512 - 30);
        drawContent(item.name);
      };

      const paintNoImage = () => {
        baseCtx.fillStyle = "rgba(255, 255, 255, 1)"; baseCtx.fillRect(0, 0, 512, 512); baseCtx.fillStyle = "#333"; baseCtx.textAlign = "center"; baseCtx.font = 'bold 36px SCDream, sans-serif'; baseCtx.fillText("NO IMAGE", 256, 256);
        drawContent(item.name);
      };

      const imgUrl = `${ASSETS_BASE_URL}textures/${item.id}.webp`;

      const imgPromise = new Promise<void>((res) => {
        let isDone = false;
        const done = () => {
          if (!isDone) {
            isDone = true;
            updateProgress();
            res();
          }
        };

        const cachedImg = sharedImageCache.get(imgUrl);
        if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
          paintCardImage(cachedImg);
          done();
          return;
        }

        const img = cachedImg || new Image();
        if (!cachedImg) {
          img.crossOrigin = 'anonymous';
          sharedImageCache.set(imgUrl, img);
        }

        if (img.complete && img.naturalWidth > 0) {
          paintCardImage(img);
          done();
          return;
        }

        const onLoad = () => {
          paintCardImage(img);
          done();
        };

        const onError = () => {
          paintNoImage();
          done();
        };

        img.addEventListener('load', onLoad, { once: true });
        img.addEventListener('error', onError, { once: true });

        if (!cachedImg) {
          img.src = imgUrl;
        }

        // 안전 타임아웃 1.5초 (느린 네트워크나 지연 시 무한대기 방지)
        setTimeout(() => {
          if (!isDone) {
            paintNoImage();
            done();
          }
        }, 1500);
      });
      imagePromises.push(imgPromise);

      const glassConf = (VIEWER_CONFIG.visuals as any).menu_glass || {};
      const faceConf = glassConf.face || {};
      const sideConf = glassConf.side || {};

      const glassFaceMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: texture,
        metalness: faceConf.metalness ?? 0.0,
        roughness: faceConf.roughness ?? 0.04,
        transmission: faceConf.transmission ?? 0.86,
        thickness: faceConf.thickness ?? 0.15,
        ior: faceConf.ior ?? 1.52,
        dispersion: faceConf.dispersion ?? 0.08,
        clearcoat: faceConf.clearcoat ?? 1.0,
        clearcoatRoughness: faceConf.clearcoatRoughness ?? 0.02,
        specularIntensity: faceConf.specularIntensity ?? 1.0,
        specularColor: new THREE.Color(resolveCssColor(faceConf.specularColor, '#ffffff')),
        attenuationColor: new THREE.Color(resolveCssColor(faceConf.attenuationColor, '#edf7f6')),
        attenuationDistance: faceConf.attenuationDistance ?? 0.8,
        envMapIntensity: faceConf.envMapIntensity ?? 1.2,
        transparent: true,
        side: THREE.DoubleSide
      });

      const glassSideMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        metalness: sideConf.metalness ?? 0.0,
        roughness: sideConf.roughness ?? 0.08,
        transmission: sideConf.transmission ?? 0.92,
        thickness: sideConf.thickness ?? 0.28,
        ior: sideConf.ior ?? 1.54,
        dispersion: sideConf.dispersion ?? 0.14,
        clearcoat: sideConf.clearcoat ?? 1.0,
        clearcoatRoughness: sideConf.clearcoatRoughness ?? 0.04,
        specularIntensity: sideConf.specularIntensity ?? 1.4,
        specularColor: new THREE.Color(resolveCssColor(sideConf.specularColor, '#ffffff')),
        attenuationColor: new THREE.Color(resolveCssColor(sideConf.attenuationColor, '#d4f0ec')),
        attenuationDistance: sideConf.attenuationDistance ?? 0.35,
        envMapIntensity: sideConf.envMapIntensity ?? 1.5,
        transparent: true,
        side: THREE.DoubleSide
      });

      glassSideMat.shadowSide = THREE.BackSide;
      glassFaceMat.shadowSide = THREE.BackSide;
      const mesh = new THREE.Mesh(geometry, [glassFaceMat, glassSideMat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      mesh.layers.enable(0);
      mesh.layers.enable(1);

      mesh.position.set(x, y, z); mesh.lookAt(0, y, 0); mesh.rotation.y += Math.PI;
      const finalPos = new THREE.Vector3(x, y, z); const dir = new THREE.Vector3(x, 0, z).normalize(); const offsetPos = new THREE.Vector3(x, y, z).add(dir.multiplyScalar(6.0));
      mesh.userData = { isMenuItem: true, menuIndex: index, id: item.id, name: item.name, originalName: item.name, scrambler: new CanvasTextScramble(drawContent, item.name), finalPos: finalPos, offsetPos: offsetPos, finalRot: mesh.rotation.clone() };
      if (this.isFirstMenuLoad) {
        mesh.visible = false;
        mesh.position.copy(offsetPos);
        glassFaceMat.opacity = 0;
        glassSideMat.opacity = 0;
      } else {
        mesh.visible = true;
        mesh.position.copy(finalPos);
      }
      this.helixGroup.add(mesh);

      // 1:1 추종 불투명 Shadow Proxy 생성 (Layer 15 격리: 메인 카메라/DOF/레이캐스트 제외)
      const proxyMesh = new THREE.Mesh(this.menuShadowProxyGeo!, defaultProxyMat);
      proxyMesh.layers.set(MENU_SHADOW_PROXY_LAYER);
      proxyMesh.matrixAutoUpdate = false;
      proxyMesh.visible = false;
      proxyMesh.castShadow = false;
      proxyMesh.receiveShadow = false;
      this.menuShadowProxyGroup.add(proxyMesh);
      mesh.userData.shadowProxy = proxyMesh;
    });
    // 메뉴 나선 전체를 X축 기준 시계 방향 90도 회전 (-PI/2) 및 아래쪽 중심 (0, -5, 0) 배치
    this.menuGroup.position.set(0, -5.0, 0);
    this.menuGroup.rotation.set(-Math.PI / 2, 0, 0);
    this.helixGroup.position.set(0, 0, 0);
    this.helixGroup.rotation.set(0, 0, 0);
    await Promise.all(imagePromises);
  }

  async loadEnvAssets(onProgress: (p: number) => void) {
    return new Promise<void>((resolve, reject) => {
      new HDRLoader().setPath(VIEWER_CONFIG.envPath).load(VIEWER_CONFIG.envFile, (env) => {
        env.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = env;
        (this.scene as any).environmentIntensity = 0.45;
        onProgress(100);
        resolve();
      }, (xhr) => { if (xhr.total > 0) onProgress((xhr.loaded / xhr.total) * 100); }, (err) => { console.error(err); reject(err); });
    });
  }

  resolveConfigVariables(data: any) {
    const vars = data?.variables;
    this.rawConfigVariables = vars ? { ...vars } : {};
    const compute = (expr: string) => {
      if (!vars) return 0;
      let processed = expr.replace(/\$([a-zA-Z0-9_]+)/g, (m, varName) => (vars[varName] === undefined) ? '0' : String(vars[varName]));
      try { return new Function('return ' + processed)(); } catch (e) { return 0; }
    };
    const traverse = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;
      for (let key in obj) {
        const val = obj[key];
        if (typeof val === 'string' && val.includes('$')) obj[key] = compute(val);
        else if (typeof val === 'object' && val !== null) traverse(val);
      }
    };

    if (vars) {
      if (data.visuals) traverse(data.visuals);
      if (data.cables) traverse(data.cables);
      if (data.pistons) traverse(data.pistons);
      if (data.collision) traverse(data.collision);
      if (data.joints) traverse(data.joints);
    }

    VIEWER_CONFIG.visuals.base_plate = { ...DEFAULT_BASE_PLATE_CONFIG };
    (VIEWER_CONFIG.visuals as any).led = { ...DEFAULT_LED_CONFIG, ...this.catalogLedConfig };
    if (data.visuals) {
      if (data.visuals.base_plate) Object.assign(VIEWER_CONFIG.visuals.base_plate, data.visuals.base_plate);
      if (data.visuals.joint_rings) Object.assign(VIEWER_CONFIG.visuals.joint_rings, data.visuals.joint_rings);
      if (data.visuals.debug !== undefined) VIEWER_CONFIG.visuals.debug = data.visuals.debug;
      if (data.visuals.cables) Object.assign(VIEWER_CONFIG.visuals.cables, data.visuals.cables);
      if (data.visuals.pistons) Object.assign(VIEWER_CONFIG.visuals.pistons, data.visuals.pistons);
      if (data.visuals.collision) Object.assign(VIEWER_CONFIG.visuals.collision, data.visuals.collision);
      if (data.visuals.status_hud) Object.assign(VIEWER_CONFIG.visuals.status_hud, data.visuals.status_hud);
      if (data.visuals.led) Object.assign((VIEWER_CONFIG.visuals as any).led, data.visuals.led);
    }
    if (data.cables) {
      Object.assign(VIEWER_CONFIG.visuals.cables, data.cables);
    }
    if (data.pistons) {
      Object.assign(VIEWER_CONFIG.visuals.pistons, data.pistons);
    }
    if (data.collision) {
      Object.assign(VIEWER_CONFIG.visuals.collision, data.collision);
    }

    return data.joints || data;
  }

  private normalizeConstraintTargetExpr(targetExpr: string): string {
    return targetExpr
      .split(/([+\-])/)
      .map(token => {
        const trimmed = token.trim();
        if (!trimmed || trimmed === '+' || trimmed === '-') return trimmed;
        return trimmed.endsWith('_joint') ? trimmed : `${trimmed}_joint`;
      })
      .join('');
  }

  async loadJointConfig() {
    VIEWER_CONFIG.visuals.cables = { ...DEFAULT_CABLES_CONFIG, items: [] };
    VIEWER_CONFIG.visuals.pistons = { ...DEFAULT_PISTONS_CONFIG, items: [] };
    VIEWER_CONFIG.visuals.collision = {
      ...DEFAULT_COLLISION_CONFIG,
      pairs: DEFAULT_COLLISION_CONFIG.pairs ? [...DEFAULT_COLLISION_CONFIG.pairs] : []
    };

    if (!VIEWER_CONFIG.configFile) return;
    try {
      const jsonRes = await fetch(`${VIEWER_CONFIG.modelPath}${VIEWER_CONFIG.configFile}?v=${Date.now()}`);
      if (!jsonRes.ok) throw new Error(`Config ${VIEWER_CONFIG.configFile} not found`);
      const rawData = await jsonRes.json();
      let finalJointConfig: JointConfigItem[] = [];
      if (rawData.selection) {
        if (rawData.selection.tint_color) this.selectionColor = new THREE.Color(resolveCssColor(rawData.selection.tint_color, '#00a141')).getHex();
        if (rawData.selection.tint_alpha !== undefined) this.selectionAlpha = parseFloat(rawData.selection.tint_alpha);
      }
      if (rawData && (rawData.variables || rawData.visuals || rawData.cables || rawData.collision)) {
        finalJointConfig = this.resolveConfigVariables(rawData);
      } else if (Array.isArray(rawData)) {
        finalJointConfig = rawData;
      } else if (rawData && rawData.joints) {
        finalJointConfig = rawData.joints;
      }

      if (finalJointConfig && finalJointConfig.length > 0) {
        finalJointConfig.forEach((joint: JointConfigItem) => {
          if (joint.id !== undefined) {
            joint.id = String(joint.id);
            if (!joint.id.endsWith('_joint')) joint.id = `${joint.id}_joint`;
          }
          const rules: JointConstraintRule[] = [];
          if (joint.constraint && joint.constraint.target !== undefined) {
            joint.constraint.target = this.normalizeConstraintTargetExpr(String(joint.constraint.target));
            rules.push(joint.constraint);
          }
          if (Array.isArray(joint.constraints)) {
            joint.constraints.forEach(rule => {
              if (rule && rule.target !== undefined) {
                rule.target = this.normalizeConstraintTargetExpr(String(rule.target));
                rules.push(rule);
              }
            });
          }
          joint.constraints = rules;
        });

        this.JOINT_CONFIG = finalJointConfig;
        this.selectableNodeNames = this.JOINT_CONFIG.map(joint => joint.id.replace('_joint', ''));
      }
    } catch (e) {
      console.warn("Config Load Error", e);
      this.JOINT_CONFIG = [];
    }
  }

  extractCableMaterial(model: THREE.Object3D, targetMatName = 'doosan.cable'): THREE.MeshStandardMaterial {
    let foundMat: any = null;
    let fallbackCableMeshMat: any = null;
    const targetLower = targetMatName.toLowerCase();

    model.traverse((node: any) => {
      if (!node.isMesh || !node.material) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        if (!foundMat && (m.name || '').toLowerCase() === targetLower) {
          foundMat = m;
        }
        if (!fallbackCableMeshMat && (node.name || '').toLowerCase().includes('cable')) {
          fallbackCableMeshMat = m;
        }
      }
    });

    const source: any = foundMat || fallbackCableMeshMat;
    if (source) {
      const cloned = source.clone() as THREE.MeshStandardMaterial;
      if (cloned.vertexColors) {
        cloned.vertexColors = false;
      }
      cloned.side = THREE.FrontSide;
      cloned.needsUpdate = true;
      return cloned;
    }

    return new THREE.MeshStandardMaterial({
      name: targetMatName,
      color: 0x1a1a1a,
      metalness: 0.05,
      roughness: 0.55,
      envMapIntensity: 0.6
    });
  }

  initDynamicHoses(model: THREE.Object3D, cableConfig: CablesConfig) {
    this.dynamicHoses = [];
    if (!cableConfig || !cableConfig.enabled) return;

    const prefix = cableConfig.prefix || 'hose';
    const baseMaterial = this.extractCableMaterial(model, cableConfig.material || 'doosan.cable');
    const customItems = Array.isArray(cableConfig.items) ? cableConfig.items : [];

    const maxIndex = cableConfig.count > 0 ? cableConfig.count : Math.max(customItems.length, 10);

    for (let i = 1; i <= maxIndex; i++) {
      const hoseId = `${prefix}${i}`;
      const itemOverride: CableItemConfig =
        customItems.find(it => it.id === hoseId) || customItems[i - 1] || {};

      const startName = itemOverride.start || `${hoseId}_start`;
      const endName = itemOverride.end || `${hoseId}_end`;

      const anchorStart = model.getObjectByName(startName);
      const anchorEnd = model.getObjectByName(endName);

      if (!anchorStart || !anchorEnd) {
        if (cableConfig.count <= 0 && i > customItems.length) break;
        continue;
      }

      const baseTension = Number(itemOverride.tension ?? cableConfig.tension ?? 0.45);

      const hose = new HighPerfDynamicHose({
        name: `${hoseId}_mesh`,
        rootModel: model,
        anchorStart,
        anchorEnd,
        material: baseMaterial.clone(),
        radius: Number(itemOverride.radius ?? cableConfig.radius ?? 0.04),
        tubularSegments: Number(itemOverride.tubularSegments ?? cableConfig.tubularSegments ?? 32),
        radialSegments: Number(itemOverride.radialSegments ?? cableConfig.radialSegments ?? 16),
        tension: baseTension,
        startTension: itemOverride.startTension !== undefined ? Number(itemOverride.startTension) : baseTension,
        endTension: itemOverride.endTension !== undefined ? Number(itemOverride.endTension) : baseTension
      });

      model.add(hose.mesh);
      this.dynamicHoses.push(hose);
    }
  }

  updateDynamicHoses() {
    if (this.dynamicHoses.length === 0 || !this.currentModelRoot) return;
    for (let i = 0; i < this.dynamicHoses.length; i++) {
      this.dynamicHoses[i].update();
    }
  }

  initDynamicPistons(model: THREE.Object3D, pistonConfig?: PistonsConfig) {
    this.dynamicPistons = [];
    if (pistonConfig && pistonConfig.enabled === false) return;

    const registeredKeys = new Set<string>();
    const registerPair = (id: string, nameA: string, nameB: string) => {
      const anchorA = model.getObjectByName(nameA);
      const anchorB = model.getObjectByName(nameB);
      if (!anchorA || !anchorB) return;
      const key = `${anchorA.uuid}:${anchorB.uuid}`;
      if (registeredKeys.has(key)) return;
      registeredKeys.add(key);
      this.dynamicPistons.push(new DynamicPistonLink({ id, anchorA, anchorB }));
    };

    const customItems = Array.isArray(pistonConfig?.items) ? pistonConfig!.items : [];
    if (customItems.length > 0) {
      customItems.forEach((item: PistonItemConfig, idx: number) => {
        const nameA = item.anchorA || item.start;
        const nameB = item.anchorB || item.end;
        if (nameA && nameB) {
          registerPair(item.id || `piston_${idx + 1}`, nameA, nameB);
        }
      });
    } else {
      // JSON에 명시된 items가 없더라도 표준 네이밍(lower_anchor ↔ upper_anchor 등) 자동 감지
      const autoCandidates: [string, string, string][] = [
        ['piston_center', 'lower_anchor', 'upper_anchor'],
        ['piston_L', 'lower_anchor_L', 'upper_anchor_L'],
        ['piston_R', 'lower_anchor_R', 'upper_anchor_R'],
        ['piston_l', 'lower_anchor_l', 'upper_anchor_l'],
        ['piston_r', 'lower_anchor_r', 'upper_anchor_r'],
        ['piston_1', 'lower_anchor_1', 'upper_anchor_1'],
        ['piston_2', 'lower_anchor_2', 'upper_anchor_2'],
        ['piston_1_std', 'piston1_start', 'piston1_end'],
        ['piston_2_std', 'piston2_start', 'piston2_end']
      ];
      for (const [id, nameA, nameB] of autoCandidates) {
        registerPair(id, nameA, nameB);
      }
    }

    this.updateDynamicPistons();
  }

  updateDynamicPistons() {
    if (this.dynamicPistons.length === 0 || !this.currentModelRoot) return;
    for (let i = 0; i < this.dynamicPistons.length; i++) {
      this.dynamicPistons[i].update();
    }
  }

  // ============================================================================
  // [핵심] 충돌 전용 메쉬 수집 + 비인접 쌍 자동 판별 + 정밀 BVH 초기화
  // ============================================================================
  private getCollisionMeshesForJoint(jointObj: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    const collect = (node: THREE.Object3D, isRoot: boolean) => {
      // 하위 자식 관절(_joint)로 내려가면 다른 링크 소속이므로 탐색 중단
      if (!isRoot && node.name && node.name.endsWith('_joint')) return;
      // 동적 호스 메쉬 제외
      if (!isRoot && node.name && node.name.endsWith('_mesh')) return;
      // 동적 피스톤 앵커/메쉬 제외 (매 프레임 독립 회전하므로 정적 로컬 BVH 허위 충돌 방지)
      if (!isRoot && node.name && (node.name.includes('_anchor') || node.name.includes('_piston'))) return;
      // 바닥(base_plate) 메쉬는 전용 'base_plate' 콜라이더로 별도 관리하므로 제외
      if (!isRoot && node.name && node.name.startsWith('base_plate')) return;

      if ((node as THREE.Mesh).isMesh) {
        const m = node as THREE.Mesh;
        const geoType = m.geometry?.type;
        const matType = (m.material as any)?.type;
        if (
          m.geometry?.attributes?.position &&
          geoType !== 'TorusGeometry' &&
          matType !== 'ShaderMaterial' &&
          !(m.material as any)?.wireframe
        ) {
          meshes.push(m);
        }
      }

      for (let i = 0; i < node.children.length; i++) {
        collect(node.children[i], false);
      }
    };
    collect(jointObj, true);
    return meshes;
  }

  private getNearestParentJointId(jointObj: THREE.Object3D): string | null {
    let curr: THREE.Object3D | null = jointObj.parent;
    while (curr && curr !== this.currentModelRoot && curr !== this.modelGroup) {
      if (curr.name && this.partColliders[curr.name]) {
        return curr.name;
      }
      curr = curr.parent;
    }
    return null;
  }

  private isAdjacentJointPair(idA: string, idB: string): boolean {
    const colA = this.partColliders[idA];
    const colB = this.partColliders[idB];
    if (!colA || !colB) return false;
    return (
      this.getNearestParentJointId(colA.jointObj) === idB ||
      this.getNearestParentJointId(colB.jointObj) === idA
    );
  }

  initPartCollisionColliders(model: THREE.Object3D) {
    Object.values(this.partColliders).forEach(c => c.dispose());
    this.partColliders = {};
    this.activeCollisionPairs = [];
    this.pairMaskedTrianglesA.clear();
    this.pairMaskedTrianglesB.clear();

    const colConf = VIEWER_CONFIG.visuals.collision || DEFAULT_COLLISION_CONFIG;
    if (!colConf.enabled) return;

    this.modelGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);

    const candidateJointIds = ['base_joint', ...this.JOINT_CONFIG.map(j => j.id)];
    const uniqueJointIds = Array.from(new Set(candidateJointIds));

    for (const jointId of uniqueJointIds) {
      const jointObj =
        this.loadedJoints[jointId] ||
        model.getObjectByName(jointId) ||
        (jointId === 'base_joint' ? model.getObjectByName('base') : null);
      if (!jointObj) continue;

      const meshes = this.getCollisionMeshesForJoint(jointObj);
      if (meshes.length === 0) continue;

      this.partColliders[jointId] = new PartCollisionCollider(jointId, jointObj, meshes);
    }

    // [바닥 충돌 판정] Contact Shadow Cube 바닥('base_plate')을 독립 충돌 파츠로 등록
    if (this.contactShadowFloor && this.contactShadowFloor.cubeMesh) {
      this.partColliders['base_plate'] = new PartCollisionCollider(
        'base_plate',
        this.contactShadowFloor.group,
        [this.contactShadowFloor.cubeMesh]
      );
    }

    const ignoreAdjacent = colConf.ignoreAdjacentPairs !== false;
    const configuredPairs = colConf.pairs && colConf.pairs.length > 0
      ? colConf.pairs
      : (DEFAULT_COLLISION_CONFIG.pairs || []);

    const pairSet = new Set<string>();
    const rawPairs: [string, string][] = [];

    const normalizeColliderId = (raw: string) => {
      if (raw === 'base_plate') return 'base_plate';
      return raw.endsWith('_joint') ? raw : `${raw}_joint`;
    };

    const tryAddPair = (aRaw: string, bRaw: string) => {
      const a = normalizeColliderId(aRaw);
      const b = normalizeColliderId(bRaw);
      if (a === b || !this.partColliders[a] || !this.partColliders[b]) return;
      // base_plate는 바닥면이므로 인접 관절 제외 규칙과 무관하게 모든 관절과 충돌 검사
      if (a !== 'base_plate' && b !== 'base_plate' && ignoreAdjacent && this.isAdjacentJointPair(a, b)) return;
      const canon = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (pairSet.has(canon)) return;
      pairSet.add(canon);
      rawPairs.push([a, b]);
    };

    for (const [a, b] of configuredPairs) {
      tryAddPair(a, b);
    }

    // 모든 가동 관절 ↔ base_plate 충돌 쌍 자동 등록
    if (this.partColliders['base_plate']) {
      for (const jDef of this.JOINT_CONFIG) {
        tryAddPair(jDef.id, 'base_plate');
      }
    }

    // 설정에 누락된 비인접 관절 쌍이 있으면 씬 계층에서 자동 보완
    const colliderIds = Object.keys(this.partColliders);
    for (let i = 0; i < colliderIds.length; i++) {
      for (let j = i + 1; j < colliderIds.length; j++) {
        tryAddPair(colliderIds[i], colliderIds[j]);
      }
    }

    this.activeCollisionPairs = rawPairs;

    // 초기 기본 자세(0°)에서 이미 미세하게 겹쳐 있는 삼각형만 마스킹
    if (colConf.autoMaskHingeSeam !== false) {
      this.calibrateRestHingeMasks(model);
    }

    const summary = colliderIds.map(id => `${id}(${this.partColliders[id].triangleCount} tris)`).join(', ');
    console.info(`[CollisionEngine] Ready: ${summary} | Active collision pairs: ${this.activeCollisionPairs.length}`);
  }

  /**
   * 초기 기본 자세에서 이미 미세 겹침이 있는 삼각형만 마스킹하여 허위 충돌 원천 제거
   */
  private calibrateRestHingeMasks(model: THREE.Object3D) {
    const saved: Record<string, number> = {};
    for (const jDef of this.JOINT_CONFIG) {
      const obj = this.loadedJoints[jDef.id];
      if (obj) saved[jDef.id] = obj.rotation[jDef.axis];
    }

    model.updateMatrixWorld(true);

    for (const [idA, idB] of this.activeCollisionPairs) {
      const key = `${idA}|${idB}`;
      const maskA = new Set<number>();
      const maskB = new Set<number>();
      this.pairMaskedTrianglesA.set(key, maskA);
      this.pairMaskedTrianglesB.set(key, maskB);

      this.collectIntersectingTriangles(idA, idB, maskA, maskB);
    }

    for (const jDef of this.JOINT_CONFIG) {
      const obj = this.loadedJoints[jDef.id];
      if (obj && saved[jDef.id] !== undefined) obj.rotation[jDef.axis] = saved[jDef.id];
    }
    model.updateMatrixWorld(true);
  }

  private collectIntersectingTriangles(idA: string, idB: string, outMaskA: Set<number>, outMaskB: Set<number>) {
    const colA = this.partColliders[idA];
    const colB = this.partColliders[idB];
    if (!colA || !colB || colA.nodes.length === 0 || colB.nodes.length === 0) return;

    colA.updateWorldOBB();
    colB.updateWorldOBB();
    if (!colA.worldOBB.intersectsOBB(colB.worldOBB)) return;

    this.invAMatrix.copy(colA.jointObj.matrixWorld).invert();
    this.bToAMatrix.multiplyMatrices(this.invAMatrix, colB.jointObj.matrixWorld);
    const m = this.bToAMatrix.elements;
    const m00 = m[0], m01 = m[4], m02 = m[8],  m03 = m[12];
    const m10 = m[1], m11 = m[5], m12 = m[9],  m13 = m[13];
    const m20 = m[2], m21 = m[6], m22 = m[10], m23 = m[14];

    const nodesA = colA.nodes;
    const nodesB = colB.nodes;
    const vertsA = colA.triVertices;
    const vertsB = colB.triVertices;
    const idxA = colA.triIndices;
    const idxB = colB.triIndices;

    const stackA = this.bvhStackA;
    const stackB = this.bvhStackB;
    stackA[0] = 0;
    stackB[0] = 0;
    let sp = 1;
    const maxStack = stackA.length - 4;

    while (sp > 0) {
      sp--;
      const nodeIdxA = stackA[sp];
      const nodeIdxB = stackB[sp];
      const na = nodesA[nodeIdxA];
      const nb = nodesB[nodeIdxB];

      const cx = (nb.minX + nb.maxX) * 0.5;
      const cy = (nb.minY + nb.maxY) * 0.5;
      const cz = (nb.minZ + nb.maxZ) * 0.5;
      const ex = (nb.maxX - nb.minX) * 0.5;
      const ey = (nb.maxY - nb.minY) * 0.5;
      const ez = (nb.maxZ - nb.minZ) * 0.5;

      const tcx = m00 * cx + m01 * cy + m02 * cz + m03;
      const tcy = m10 * cx + m11 * cy + m12 * cz + m13;
      const tcz = m20 * cx + m21 * cy + m22 * cz + m23;

      const tex = Math.abs(m00) * ex + Math.abs(m01) * ey + Math.abs(m02) * ez;
      const tey = Math.abs(m10) * ex + Math.abs(m11) * ey + Math.abs(m12) * ez;
      const tez = Math.abs(m20) * ex + Math.abs(m21) * ey + Math.abs(m22) * ez;

      if (tcx + tex < na.minX || tcx - tex > na.maxX) continue;
      if (tcy + tey < na.minY || tcy - tey > na.maxY) continue;
      if (tcz + tez < na.minZ || tcz - tez > na.maxZ) continue;

      const isLeafA = na.left === -1;
      const isLeafB = nb.left === -1;

      if (isLeafA && isLeafB) {
        for (let ia = na.triStart; ia < na.triStart + na.triCount; ia++) {
          const triIdA = idxA[ia];
          const baseA = triIdA * 9;
          const ax0 = vertsA[baseA],     ay0 = vertsA[baseA + 1], az0 = vertsA[baseA + 2];
          const ax1 = vertsA[baseA + 3], ay1 = vertsA[baseA + 4], az1 = vertsA[baseA + 5];
          const ax2 = vertsA[baseA + 6], ay2 = vertsA[baseA + 7], az2 = vertsA[baseA + 8];

          for (let ib = nb.triStart; ib < nb.triStart + nb.triCount; ib++) {
            const triIdB = idxB[ib];
            const baseB = triIdB * 9;
            const rbx0 = vertsB[baseB],     rby0 = vertsB[baseB + 1], rbz0 = vertsB[baseB + 2];
            const rbx1 = vertsB[baseB + 3], rby1 = vertsB[baseB + 4], rbz1 = vertsB[baseB + 5];
            const rbx2 = vertsB[baseB + 6], rby2 = vertsB[baseB + 7], rbz2 = vertsB[baseB + 8];

            const bx0 = m00 * rbx0 + m01 * rby0 + m02 * rbz0 + m03;
            const by0 = m10 * rbx0 + m11 * rby0 + m12 * rbz0 + m13;
            const bz0 = m20 * rbx0 + m21 * rby0 + m22 * rbz0 + m23;

            const bx1 = m00 * rbx1 + m01 * rby1 + m02 * rbz1 + m03;
            const by1 = m10 * rbx1 + m11 * rby1 + m12 * rbz1 + m13;
            const bz1 = m20 * rbx1 + m21 * rby1 + m22 * rbz1 + m23;

            const bx2 = m00 * rbx2 + m01 * rby2 + m02 * rbz2 + m03;
            const by2 = m10 * rbx2 + m11 * rby2 + m12 * rbz2 + m13;
            const bz2 = m20 * rbx2 + m21 * rby2 + m22 * rbz2 + m23;

            if (trianglesIntersect(ax0, ay0, az0, ax1, ay1, az1, ax2, ay2, az2, bx0, by0, bz0, bx1, by1, bz1, bx2, by2, bz2)) {
              outMaskA.add(triIdA);
              outMaskB.add(triIdB);
            }
          }
        }
      } else if (sp < maxStack) {
        if (isLeafA) {
          stackA[sp] = nodeIdxA; stackB[sp] = nb.left; sp++;
          stackA[sp] = nodeIdxA; stackB[sp] = nb.right; sp++;
        } else if (isLeafB) {
          stackA[sp] = na.left;  stackB[sp] = nodeIdxB; sp++;
          stackA[sp] = na.right; stackB[sp] = nodeIdxB; sp++;
        } else {
          stackA[sp] = na.left;  stackB[sp] = nb.left;  sp++;
          stackA[sp] = na.left;  stackB[sp] = nb.right; sp++;
          stackA[sp] = na.right; stackB[sp] = nb.left;  sp++;
          stackA[sp] = na.right; stackB[sp] = nb.right; sp++;
        }
      }
    }
  }

  /**
   * 초기 마스크를 제외한 실제 파츠 외피 삼각형 간 BVH 교차 판별
   */
  private testPartPairIntersection(idA: string, idB: string): boolean {
    const colA = this.partColliders[idA];
    const colB = this.partColliders[idB];
    if (!colA || !colB || colA.nodes.length === 0 || colB.nodes.length === 0) return false;

    colA.updateWorldOBB();
    colB.updateWorldOBB();
    if (!colA.worldOBB.intersectsOBB(colB.worldOBB)) return false;

    const key = `${idA}|${idB}`;
    const maskA = this.pairMaskedTrianglesA.get(key);
    const maskB = this.pairMaskedTrianglesB.get(key);

    this.invAMatrix.copy(colA.jointObj.matrixWorld).invert();
    this.bToAMatrix.multiplyMatrices(this.invAMatrix, colB.jointObj.matrixWorld);

    const m = this.bToAMatrix.elements;
    const m00 = m[0], m01 = m[4], m02 = m[8],  m03 = m[12];
    const m10 = m[1], m11 = m[5], m12 = m[9],  m13 = m[13];
    const m20 = m[2], m21 = m[6], m22 = m[10], m23 = m[14];

    const nodesA = colA.nodes;
    const nodesB = colB.nodes;
    const vertsA = colA.triVertices;
    const vertsB = colB.triVertices;
    const idxA = colA.triIndices;
    const idxB = colB.triIndices;

    const stackA = this.bvhStackA;
    const stackB = this.bvhStackB;
    stackA[0] = 0;
    stackB[0] = 0;
    let sp = 1;
    const maxStack = stackA.length - 4;

    while (sp > 0) {
      sp--;
      const nodeIdxA = stackA[sp];
      const nodeIdxB = stackB[sp];
      const na = nodesA[nodeIdxA];
      const nb = nodesB[nodeIdxB];

      const cx = (nb.minX + nb.maxX) * 0.5;
      const cy = (nb.minY + nb.maxY) * 0.5;
      const cz = (nb.minZ + nb.maxZ) * 0.5;
      const ex = (nb.maxX - nb.minX) * 0.5;
      const ey = (nb.maxY - nb.minY) * 0.5;
      const ez = (nb.maxZ - nb.minZ) * 0.5;

      const tcx = m00 * cx + m01 * cy + m02 * cz + m03;
      const tcy = m10 * cx + m11 * cy + m12 * cz + m13;
      const tcz = m20 * cx + m21 * cy + m22 * cz + m23;

      const tex = Math.abs(m00) * ex + Math.abs(m01) * ey + Math.abs(m02) * ez;
      const tey = Math.abs(m10) * ex + Math.abs(m11) * ey + Math.abs(m12) * ez;
      const tez = Math.abs(m20) * ex + Math.abs(m21) * ey + Math.abs(m22) * ez;

      if (tcx + tex < na.minX || tcx - tex > na.maxX) continue;
      if (tcy + tey < na.minY || tcy - tey > na.maxY) continue;
      if (tcz + tez < na.minZ || tcz - tez > na.maxZ) continue;

      const isLeafA = na.left === -1;
      const isLeafB = nb.left === -1;

      if (isLeafA && isLeafB) {
        for (let ia = na.triStart; ia < na.triStart + na.triCount; ia++) {
          const triIdA = idxA[ia];
          if (maskA && maskA.has(triIdA)) continue;

          const baseA = triIdA * 9;
          const ax0 = vertsA[baseA],     ay0 = vertsA[baseA + 1], az0 = vertsA[baseA + 2];
          const ax1 = vertsA[baseA + 3], ay1 = vertsA[baseA + 4], az1 = vertsA[baseA + 5];
          const ax2 = vertsA[baseA + 6], ay2 = vertsA[baseA + 7], az2 = vertsA[baseA + 8];

          for (let ib = nb.triStart; ib < nb.triStart + nb.triCount; ib++) {
            const triIdB = idxB[ib];
            if (maskB && maskB.has(triIdB)) continue;

            const baseB = triIdB * 9;
            const rbx0 = vertsB[baseB],     rby0 = vertsB[baseB + 1], rbz0 = vertsB[baseB + 2];
            const rbx1 = vertsB[baseB + 3], rby1 = vertsB[baseB + 4], rbz1 = vertsB[baseB + 5];
            const rbx2 = vertsB[baseB + 6], rby2 = vertsB[baseB + 7], rbz2 = vertsB[baseB + 8];

            const bx0 = m00 * rbx0 + m01 * rby0 + m02 * rbz0 + m03;
            const by0 = m10 * rbx0 + m11 * rby0 + m12 * rbz0 + m13;
            const bz0 = m20 * rbx0 + m21 * rby0 + m22 * rbz0 + m23;

            const bx1 = m00 * rbx1 + m01 * rby1 + m02 * rbz1 + m03;
            const by1 = m10 * rbx1 + m11 * rby1 + m12 * rbz1 + m13;
            const bz1 = m20 * rbx1 + m21 * rby1 + m22 * rbz1 + m23;

            const bx2 = m00 * rbx2 + m01 * rby2 + m02 * rbz2 + m03;
            const by2 = m10 * rbx2 + m11 * rby2 + m12 * rbz2 + m13;
            const bz2 = m20 * rbx2 + m21 * rby2 + m22 * rbz2 + m23;

            if (trianglesIntersect(ax0, ay0, az0, ax1, ay1, az1, ax2, ay2, az2, bx0, by0, bz0, bx1, by1, bz1, bx2, by2, bz2)) {
              return true;
            }
          }
        }
      } else if (sp < maxStack) {
        if (isLeafA) {
          stackA[sp] = nodeIdxA; stackB[sp] = nb.left; sp++;
          stackA[sp] = nodeIdxA; stackB[sp] = nb.right; sp++;
        } else if (isLeafB) {
          stackA[sp] = na.left;  stackB[sp] = nodeIdxB; sp++;
          stackA[sp] = na.right; stackB[sp] = nodeIdxB; sp++;
        } else {
          stackA[sp] = na.left;  stackB[sp] = nb.left;  sp++;
          stackA[sp] = na.left;  stackB[sp] = nb.right; sp++;
          stackA[sp] = na.right; stackB[sp] = nb.left;  sp++;
          stackA[sp] = na.right; stackB[sp] = nb.right; sp++;
        }
      }
    }

    return false;
  }

  checkLookAheadCollision(jointIdOrMap: string | Record<string, number>, candidateDeg?: number): [string, string] | null {
    const colConf = VIEWER_CONFIG.visuals.collision || DEFAULT_COLLISION_CONFIG;
    if (!colConf.enabled || this.activeCollisionPairs.length === 0 || !this.currentModelRoot) return null;

    const angleMap: Record<string, number> = typeof jointIdOrMap === 'string'
      ? { [jointIdOrMap]: candidateDeg ?? (this.logicalTargets[jointIdOrMap] ?? 0) }
      : jointIdOrMap;

    const savedRotations: Record<string, number> = {};
    for (const jDef of this.JOINT_CONFIG) {
      const obj = this.loadedJoints[jDef.id];
      if (!obj) continue;
      savedRotations[jDef.id] = obj.rotation[jDef.axis];
      const logicalDeg = angleMap[jDef.id] !== undefined
        ? angleMap[jDef.id]
        : (this.logicalTargets[jDef.id] ?? toDeg(obj.rotation[jDef.axis]));
      obj.rotation[jDef.axis] = toRad(logicalDeg);
    }

    this.currentModelRoot.updateMatrixWorld(true);

    let hitPair: [string, string] | null = null;
    for (const [idA, idB] of this.activeCollisionPairs) {
      if (this.testPartPairIntersection(idA, idB)) {
        hitPair = [idA, idB];
        break;
      }
    }

    for (const jDef of this.JOINT_CONFIG) {
      const obj = this.loadedJoints[jDef.id];
      if (obj && savedRotations[jDef.id] !== undefined) {
        obj.rotation[jDef.axis] = savedRotations[jDef.id];
      }
    }
    this.currentModelRoot.updateMatrixWorld(true);

    return hitPair;
  }

  /**
   * 스위프(Swept) + 이진 탐색 + 안전 여유각 + 충돌 탈출(Recovery)을 통합 처리하는 충돌 회피 솔버
   */
  private solveCollisionFreeMove(
    jointId: string,
    startDeg: number,
    desiredDeg: number,
    depJointId: string | null,
    curDepDeg: number,
    computeDepDeg: (primaryDeg: number) => number
  ): { safeDeg: number; safeDepDeg: number; hitPair: [string, string] | null } {
    const desiredDepDeg = computeDepDeg(desiredDeg);
    const totalDelta = desiredDeg - startDeg;

    if (Math.abs(totalDelta) <= 0.0001 && Math.abs(desiredDepDeg - curDepDeg) <= 0.0001) {
      return { safeDeg: desiredDeg, safeDepDeg: desiredDepDeg, hitPair: null };
    }

    const checkPose = (deg: number): [string, string] | null => {
      if (depJointId) {
        return this.checkLookAheadCollision({ [jointId]: deg, [depJointId]: computeDepDeg(deg) });
      }
      return this.checkLookAheadCollision(jointId, deg);
    };

    // 이미 겹쳐 있는 상태(예: BVH OFF→ON 전환 직후)에서는 탈출 방향 이동만 허용
    const startHit = checkPose(startDeg);
    if (startHit) {
      const desiredHit = checkPose(desiredDeg);
      if (!desiredHit) {
        return { safeDeg: desiredDeg, safeDepDeg: desiredDepDeg, hitPair: null };
      }
      if (Math.abs(desiredDeg) < Math.abs(startDeg)) {
        return { safeDeg: desiredDeg, safeDepDeg: desiredDepDeg, hitPair: desiredHit };
      }
      return { safeDeg: startDeg, safeDepDeg: curDepDeg, hitPair: startHit };
    }

    const colConf = VIEWER_CONFIG.visuals.collision || DEFAULT_COLLISION_CONFIG;
    const sweepStep = Math.max(0.5, colConf.sweepStepDeg ?? 2.0);
    const numSteps = Math.max(1, Math.ceil(Math.abs(totalDelta) / sweepStep));

    let safeDeg = startDeg;
    let unsafeDeg = desiredDeg;
    let hitPair: [string, string] | null = null;

    // [1] 스위프 사전 검사 (빠른 이동 시 중간 관통 방지)
    for (let s = 1; s <= numSteps; s++) {
      const sampleDeg = startDeg + (totalDelta * s) / numSteps;
      const hit = checkPose(sampleDeg);
      if (hit) {
        hitPair = hit;
        unsafeDeg = sampleDeg;
        break;
      }
      safeDeg = sampleDeg;
    }

    if (!hitPair) {
      return { safeDeg: desiredDeg, safeDepDeg: desiredDepDeg, hitPair: null };
    }

    // [2] 정밀 이진 탐색으로 충돌 직전 임계 각도 계산
    const steps = colConf.binarySearchSteps ?? 8;
    for (let i = 0; i < steps; i++) {
      const midDeg = (safeDeg + unsafeDeg) * 0.5;
      const midHit = checkPose(midDeg);
      if (midHit) {
        hitPair = midHit;
        unsafeDeg = midDeg;
      } else {
        safeDeg = midDeg;
      }
    }

    // [3] 미세 안전 여유각(Backoff) 적용 (시작 각도를 넘어 뒤로 밀리지 않도록 클램핑)
    const marginDeg = Math.max(0, colConf.safetyMarginDeg ?? 0.3);
    if (marginDeg > 0 && Math.abs(safeDeg - startDeg) > 0.001) {
      const dir = Math.sign(safeDeg - startDeg);
      const backedOff = safeDeg - dir * marginDeg;
      if ((dir > 0 && backedOff > startDeg) || (dir < 0 && backedOff < startDeg)) {
        safeDeg = backedOff;
      } else {
        safeDeg = startDeg;
      }
    }

    return {
      safeDeg,
      safeDepDeg: computeDepDeg(safeDeg),
      hitPair
    };
  }

  /**
   * [원클릭 자동 스캔] 다른 축들을 0°에 두고 2축, 3축, 5축을 가상 스윕하여
   * 비인접 파츠 간 물리 충돌 한계각을 자동 탐색
   */
  autoScanPhysicalLimits(): Record<string, [number, number]> {
    const targetIds = ['upper_joint', 'arm_frame_joint', 'hand_joint'];
    const savedLogical: Record<string, number> = { ...this.logicalTargets };

    this.JOINT_CONFIG.forEach(j => { this.logicalTargets[j.id] = 0; });

    const results: Record<string, [number, number]> = {};
    for (const jId of targetIds) {
      const jDef = this.JOINT_CONFIG.find(j => j.id === jId);
      if (!jDef) continue;

      const curMinBound = (!this.isCalibrationBypass && jDef.limits) ? Number(jDef.limits[0]) : -230;
      const curMaxBound = (!this.isCalibrationBypass && jDef.limits) ? Number(jDef.limits[1]) : 230;

      let minSafe = curMinBound;
      for (let deg = -2; deg >= curMinBound; deg -= 2) {
        if (this.checkLookAheadCollision(jId, deg)) {
          minSafe = deg + 2;
          break;
        }
        minSafe = deg;
      }

      let maxSafe = curMaxBound;
      for (let deg = 2; deg <= curMaxBound; deg += 2) {
        if (this.checkLookAheadCollision(jId, deg)) {
          maxSafe = deg - 2;
          break;
        }
        maxSafe = deg;
      }

      jDef.limits = [minSafe, maxSafe];
      results[jId] = [minSafe, maxSafe];
      if (this.jointTelemetry[jId]) {
        this.jointTelemetry[jId].baseLimits = [minSafe, maxSafe];
        this.jointTelemetry[jId].recordedMin = minSafe;
        this.jointTelemetry[jId].recordedMax = maxSafe;
      }
    }

    this.logicalTargets = savedLogical;
    this.syncAllJointTelemetry();
    this.renderStatusHudDom();
    return results;
  }

  createBaseContactShadow(parentObj: THREE.Object3D, config: any, autoShadowFar = 0) {
    if (this.contactShadowFloor) {
      this.contactShadowFloor.dispose();
      this.contactShadowFloor = null;
      this.contactShadowTargetJoint = null;
    }
    this.contactShadowTargetJoint = null;
    if (!config || !config.enabled) return;

    this.contactShadowFloor = new ContactShadowFloor(config, autoShadowFar, this.renderer);
    this.contactShadowTargetJoint = parentObj;

    // 부모 노드의 축소 스케일 왜곡을 차단하기 위해 scene 직속에 독립 배치 (스케일 1.0 유지)
    this.scene.add(this.contactShadowFloor.group);

    // 초기 위치를 targetJoint의 월드 좌표로 설정
    parentObj.updateWorldMatrix(true, false);
    parentObj.getWorldPosition(this._tempFloorPos);
    this.contactShadowFloor.group.position.copy(this._tempFloorPos);
    this.contactShadowFloor.group.updateMatrixWorld(true);
  }

  createJointRing(parentObj: THREE.Object3D, jointId: string, visualConfig: any) {
    if (!visualConfig || !visualConfig.enabled) return; const debugMode = VIEWER_CONFIG.visuals.debug; const geometry = new THREE.TorusGeometry(visualConfig.radius, visualConfig.tube, 32, 100); let material;
    if (debugMode) { material = new THREE.MeshBasicMaterial({ color: 0x00ff00, wireframe: true, depthTest: false }); } else { const glowColor = new THREE.Color(resolveCssColor(visualConfig.color, '#00e600')); glowColor.multiplyScalar(2.2); material = new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: true }); }
    const ring = new THREE.Mesh(geometry, material); const jointConf = this.JOINT_CONFIG.find(j => j.id === jointId);
    if (jointConf) { if (jointConf.axis === 'x') ring.rotation.y = Math.PI / 2; else if (jointConf.axis === 'y') ring.rotation.x = Math.PI / 2; } ring.visible = debugMode; parentObj.add(ring); this.jointRings[jointId] = ring;
  }

  private setJointRingFeedbackColor(jointId: string, state: 'normal' | 'limit' | 'collision') {
    const ring = this.jointRings[jointId];
    if (!ring || VIEWER_CONFIG.visuals.debug) return;
    const mat = ring.material as THREE.MeshBasicMaterial;
    if (!mat || !mat.color) return;

    const colConf = VIEWER_CONFIG.visuals.collision || DEFAULT_COLLISION_CONFIG;
    let hex = VIEWER_CONFIG.visuals.joint_rings?.color || '#00ad1d';
    if (state === 'collision') hex = colConf.collisionStopColor || '#ff3b30';
    else if (state === 'limit') hex = colConf.limitReachColor || '#ff9f0a';

    const glowColor = new THREE.Color(resolveCssColor(hex, '#00e600')).multiplyScalar(2.2);
    mat.color.copy(glowColor);
  }

  async loadModelAssets(onProgress: (p: number) => void, specificFile: string | null = null) {
    const fileToLoad = specificFile || VIEWER_CONFIG.modelFile;
    if (!fileToLoad || fileToLoad.startsWith('empty')) { onProgress(100); return; }
    await this.loadJointConfig();
    return new Promise<void>((resolve, reject) => {
      const loader = new GLTFLoader().setPath(VIEWER_CONFIG.modelPath);
      loader.setDRACOLoader(getDracoLoader());
      loader.register((parser) => {
        parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
        return { name: 'CSP_TextureLoader_Fix' };
      });

      const fileUrl = fileToLoad.includes('?') ? fileToLoad : `${fileToLoad}?v=${Date.now()}`;
      loader.load(fileUrl, (gltf) => {
        const model = gltf.scene;
        this.currentModelRoot = model;
        if (gltf.animations && gltf.animations.length > 0) { this.mixer = new THREE.AnimationMixer(model); gltf.animations.forEach((clip) => this.mixer!.clipAction(clip).play()); }
        const box = new THREE.Box3().setFromObject(model); const center = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
        this.baseScale = 0.5 / Math.max(size.x, size.y, size.z); model.scale.setScalar(this.baseScale);
        const targetY = (box.min.y + size.y * 0.5) * this.baseScale;
        model.position.set(-center.x * this.baseScale, -targetY, -center.z * this.baseScale);
        model.updateMatrixWorld(true);
        const visuals = VIEWER_CONFIG.visuals || {};
        if (visuals.base_plate && visuals.base_plate.target) {
          const baseJoint = model.getObjectByName(visuals.base_plate.target);
          if (baseJoint) {
            const basePos = new THREE.Vector3(); baseJoint.getWorldPosition(basePos);
            model.position.x -= basePos.x; model.position.z -= basePos.z;
          }
        }
        if (visuals.base_plate && visuals.base_plate.enabled) {
          let targetObj: THREE.Object3D = model; const pConf = visuals.base_plate;
          if (pConf.target) { const found = model.getObjectByName(pConf.target); if (found) targetObj = found; }
          model.updateMatrixWorld(true);
          const normalizedBox = new THREE.Box3().setFromObject(model);
          const floorWorldPos = new THREE.Vector3();
          targetObj.getWorldPosition(floorWorldPos);
          const robotHeight = Math.max(0.25, normalizedBox.max.y - floorWorldPos.y);
          const autoShadowFar = Math.max(0.4, robotHeight * 1.15);
          this.createBaseContactShadow(targetObj, pConf, autoShadowFar);
        }
        this.JOINT_CONFIG.forEach(jointDef => {
          const foundObj = model.getObjectByName(jointDef.id);
          if (foundObj) {
            foundObj.rotation.order = 'ZYX'; this.loadedJoints[jointDef.id] = foundObj;
            const initDeg = toDeg(foundObj.rotation[jointDef.axis as 'x' | 'y' | 'z']);
            this.logicalTargets[jointDef.id] = initDeg;
            this.createJointRing(foundObj, jointDef.id, visuals.joint_rings);
          }
        });
        const targetModelFile = specificFile || VIEWER_CONFIG.modelFile;
        const catalogRobot = this.CATALOG_DATA.find((item: any) => item.file === targetModelFile || item.model === targetModelFile);
        this.activeLedConfig = {
          ...DEFAULT_LED_CONFIG,
          ...this.catalogLedConfig,
          ...((VIEWER_CONFIG.visuals as any).led || {}),
          ...(catalogRobot?.led || {})
        };
        const ledConf = this.activeLedConfig;
        model.traverse((m: any) => {
          if (m.isMesh) {
            if (m.name && m.name.startsWith('base_plate')) return;
            if (m.material) {
              m.material = Array.isArray(m.material)
                ? m.material.map((mat: any) => mat.clone())
                : m.material.clone();
            }
            const isLedMesh = (m.name || '').toLowerCase().endsWith('_led');
            if (isLedMesh && ledConf.enabled !== false && m.material) {
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              mats.forEach((mat: any) => {
                if (mat && (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) {
                  mat.toneMapped = false;
                  mat.emissiveIntensity = Number(ledConf.emissiveIntensity ?? 1.5);
                  const offColorHex = resolveCssColor(ledConf.offColor, '#c8c8c8');
                  if (ledConf.color && mat.emissive) {
                    mat.emissive.set(resolveCssColor(ledConf.color, '#00f0ff'));
                    if (mat.color) mat.color.set(offColorHex);
                  } else if (mat.emissive && mat.emissive.getHex() === 0x000000 && mat.color) {
                    mat.emissive.copy(mat.color);
                    mat.color.set(offColorHex);
                  }
                  mat.userData = { ...(mat.userData || {}), isLedMaterial: true };
                  mat.needsUpdate = true;
                  this.ledMaterials.push(mat);
                }
              });
            }
            if (m.geometry.type === 'TorusGeometry' || m.material.type === 'ShaderMaterial' || m.material.wireframe) {
              m.castShadow = false;
              m.receiveShadow = false;
            } else {
              m.castShadow = true;
              m.receiveShadow = true;
              if (m.material) {
                if (Array.isArray(m.material)) {
                  m.material.forEach((mat: any) => { mat.shadowSide = THREE.BackSide; });
                } else {
                  m.material.shadowSide = THREE.BackSide;
                }
              }
            }
          }
        });
        this.modelGroup.add(model);
        this.modelGroup.updateMatrixWorld(true);
        model.updateMatrixWorld(true);

        if (visuals.cables && visuals.cables.enabled) {
          this.initDynamicHoses(model, visuals.cables);
        }
        this.initDynamicPistons(model, visuals.pistons);

        this.initPartCollisionColliders(model);
        this.initJointTelemetry();
        this.renderStatusHudDom();

        resolve();
      }, (xhr) => { if (xhr.total > 0) onProgress((xhr.loaded / xhr.total) * 100); }, (err) => { console.error(err); reject(err); });
    });
  }

  startLoop() {
    const loop = () => {
      this.animationId = requestAnimationFrame(loop);
      this.renderFrame();
    };
    loop();
  }

  renderFrame() {
    const nowTime = performance.now();
    const delta = (nowTime - this.lastRenderTime) / 1000;
    this.lastRenderTime = nowTime;

    this.fpsFrameCount++;
    const fpsElapsed = nowTime - this.fpsLastCalcTime;
    if (fpsElapsed >= 300) {
      this.currentFPS = Math.round((this.fpsFrameCount * 1000) / fpsElapsed);
      this.currentFrameTime = Math.round(delta * 1000 * 10) / 10;
      this.fpsFrameCount = 0;
      this.fpsLastCalcTime = nowTime;
      this.renderStatusHudDom();
    }

    if (Math.abs(this.camera.fov - this.targetFOV) > 0.1) { this.camera.fov += (this.targetFOV - this.camera.fov) * 0.1; this.camera.updateProjectionMatrix(); }
    if (!this.isIntroAnimating) { this.camera.position.lerp(this.targetCamPos, 0.1); }

    const state = useViewerStore.getState();

    const isMenu = state.appState === 'MENU';
    const targetEnvRotX = isMenu ? -Math.PI / 2 : 0;
    if (this.scene.environmentRotation.x !== targetEnvRotX) {
      this.scene.environmentRotation.set(targetEnvRotX, 0, 0);
    }
    if (this.menuLightGroup.visible !== isMenu) {
      this.menuLightGroup.visible = isMenu;
      this.viewerLightGroup.visible = !isMenu;
      this.renderStatusHudDom();
    }

    if (isMenu) {
      const showMenuFloor = !this.isIntroAnimating && !this.isFirstMenuLoad && (VIEWER_CONFIG.visuals.menu_floor?.enabled !== false);
      if (this.menuFloor) {
        this.menuFloor.group.visible = showMenuFloor;
      }
      this.menuShadowProxyGroup.visible = showMenuFloor;
      const Y_STEP = -0.7; const THETA_STEP = 0.6; const idealRotY = -(this.targetScrollIndex * THETA_STEP); const idealPosY = -(this.targetScrollIndex * Y_STEP);
      this.helixGroup.rotation.y += (idealRotY - this.helixGroup.rotation.y) * 0.1; this.helixGroup.position.y += (idealPosY - this.helixGroup.position.y) * 0.1;
      if (this.isIntroAnimating) {
        this.camera.up.copy(this.introCameraUp);
        this.camera.lookAt(this.introCameraLookAt);
      } else {
        this.camera.up.set(0, 0, -1);
        this.camera.lookAt(0, -5, this.camera.position.z);
      }

      if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
        if (this.transitionData.isActive && this.transitionData.mesh) {
          this.transitionData.mesh.getWorldPosition(this.focusCardWorldPos);
          const targetDist = this.camera.position.distanceTo(this.focusCardWorldPos);
          this.currentMenuFocusDistance = targetDist;
          this.menuBokehEffect.focus = this.currentMenuFocusDistance;
        } else if (this.isIntroAnimating || this.isFirstMenuLoad) {
          const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
          const defaultFocus = Number(dofConf.focus ?? 2.0);
          this.currentMenuFocusDistance = defaultFocus;
          this.menuBokehEffect.focus = defaultFocus;
        } else {
          const activeIdx = Math.round(this.targetScrollIndex);
          const activeCard = this.helixGroup.children.find(
            c => c.userData.isMenuItem && c.userData.menuIndex === activeIdx
          );
          if (activeCard) {
            activeCard.getWorldPosition(this.focusCardWorldPos);
            const targetDist = this.camera.position.distanceTo(this.focusCardWorldPos);
            const diff = targetDist - this.currentMenuFocusDistance;
            if (Math.abs(diff) < 0.01) {
              this.currentMenuFocusDistance = targetDist;
            } else {
              this.currentMenuFocusDistance += diff * 0.25;
            }
            this.menuBokehEffect.focus = this.currentMenuFocusDistance;
          }
        }
      }

      if (!this.transitionData.isActive) {
        this.updateSelectionFades(delta);
      }

      if (this.menuFloor && showMenuFloor && this.renderer) {
        this.syncMenuShadowProxies();
        this.menuFloor.render(this.renderer, this.scene);
      }
    } else {
      if (this.menuFloor) {
        this.menuFloor.group.visible = false;
      }
      this.menuShadowProxyGroup.visible = false;
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(0, 0, 0);
      if (this.mixer) this.mixer.update(delta);

      this.currentZoomPercent += (state.targetZoomPercent - this.currentZoomPercent) * 0.05;
      const zoomScale = Math.max(0.1, this.currentZoomPercent / 100);
      this.targetCamPos.set(0, 0.5 / zoomScale, 1.5 / zoomScale);
      if (this.modelGroup.children.length > 0) this.modelGroup.scale.setScalar(1);
      this._tempTargetModelPos.set(state.targetPositionX, state.targetPositionY, 0);
      this.modelGroup.position.lerp(this._tempTargetModelPos, 0.05);
      this.modelGroup.rotation.x += (state.targetRotationX - this.modelGroup.rotation.x) * 0.05;
      this.modelGroup.rotation.y += (state.targetRotationY - this.modelGroup.rotation.y) * 0.05;
      this.modelGroup.rotation.z += (state.targetRotationZ - this.modelGroup.rotation.z) * 0.05;

      this.updateJointAnimations();
      this.updateLedBlink();
      this.updateDynamicPistons();
      this.updateDynamicHoses();
      this.updateSelectionFades(delta);

      if (this.contactShadowFloor && this.renderer) {
        if (this.contactShadowTargetJoint) {
          this.contactShadowTargetJoint.updateWorldMatrix(true, false);
          // 위치: base_joint 월드 위치 추종
          this.contactShadowTargetJoint.getWorldPosition(this._tempFloorPos);
          this.contactShadowFloor.group.position.copy(this._tempFloorPos);
          // 회전: modelGroup Quaternion만 추종 (관절 움직임 무관, 사용자 드래그 기울기만 반영)
          this.contactShadowFloor.group.quaternion.copy(this.modelGroup.quaternion);
        }
        this.contactShadowFloor.render(this.renderer, this.scene, this.modelGroup, this.jointRings);
      }
    }

    if (isMenu) {
      if (this.glitchEndTime > 0) {
        this.glitchEndTime = 0;
        if (this.viewerGlitchEffect) {
          this.viewerGlitchEffect.setActive(false);
        }
      }

      // 나선형 유리판과 카메라 간의 거리에 연동하여 아웃라인 edgeStrength 자동 스케일링
      if (this.menuOutlineEffect && this.currentHoverMesh) {
        const menuOutlineConf = (VIEWER_CONFIG.visuals as any).menu_outline || {};
        const baseStrength = Number(menuOutlineConf.edgeStrength ?? 25.0);
        const refDist = Number(menuOutlineConf.refDist ?? 2.0); // 정면 활성 유리판 기준 거리 (2.0)
        const minClamp = Number(menuOutlineConf.minClamp ?? 0.3);
        const maxClamp = Number(menuOutlineConf.maxClamp ?? 3.0);

        this.currentHoverMesh.getWorldPosition(this._tempHoverWorldPos);
        const dist = Math.max(0.1, this.camera.position.distanceTo(this._tempHoverWorldPos));
        const distanceFactor = refDist / dist;
        const clampedFactor = Math.max(minClamp, Math.min(maxClamp, distanceFactor));
        this.menuOutlineEffect.edgeStrength = baseStrength * clampedFactor;
      }

      if (this.menuComposer) {
        this.menuComposer.render(delta);
      } else {
        this.renderer?.render(this.scene, this.camera);
      }
    } else {
      if (this.glitchEndTime > 0) {
        if (nowTime >= this.glitchEndTime) {
          this.glitchEndTime = 0;
          if (this.viewerGlitchEffect) {
            this.viewerGlitchEffect.setActive(false);
          }
        } else {
          if (this.viewerGlitchEffect) {
            const mode = (VIEWER_CONFIG.visuals as any).glitch?.mode ?? 'mild';
            this.viewerGlitchEffect.updateParameters(mode);
          }
        }
      }
      if (this.viewerOutlineEffect && this.selectedMesh) {
        const viewerOutlineConf = (VIEWER_CONFIG.visuals as any).viewer_outline || {};
        const baseStrength = Number(viewerOutlineConf.edgeStrength ?? 10.0);
        const refZoom = Number(viewerOutlineConf.refZoom ?? 100);
        const minClamp = Number(viewerOutlineConf.minClamp ?? 0.3);
        const maxClamp = Number(viewerOutlineConf.maxClamp ?? 3.0);
        const zoomFactor = this.currentZoomPercent / refZoom;
        const clampedFactor = Math.max(minClamp, Math.min(maxClamp, zoomFactor));
        this.viewerOutlineEffect.edgeStrength = baseStrength * clampedFactor;
      }
      if (this.viewerComposer) {
        this.viewerComposer.render(delta);
      } else if (this.menuComposer) {
        this.menuComposer.render(delta);
      } else {
        this.renderer?.render(this.scene, this.camera);
      }
    }

    if (this.handRenderer && this.handScene && this.handCamera) {
      this.handRenderer.render(this.handScene, this.handCamera);
    } else if (this.renderer && this.handScene && this.handCamera) {
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.handScene, this.handCamera);
    }

    if (nowTime - this.lastStatsTime > 2000 && this.renderer && typeof window !== 'undefined') {
      this.lastStatsTime = nowTime;
      (window as any).__renderStats = this.getRenderStats();
    }
  }

  getRenderStats(): RenderStatsData {
    const info = this.renderer?.info;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    const w = typeof window !== 'undefined' ? window.innerWidth : 0;
    const h = typeof window !== 'undefined' ? window.innerHeight : 0;

    // 실제 3D 모델(로봇 파츠)의 정확한 지오메트리 통계 집계 (Blender 지표와 100% 일치)
    let modelTris = 0;
    let modelVerts = 0;
    let modelObjects = 0;

    const targetRoot = this.currentModelRoot || (this.modelGroup.children.length > 0 ? this.modelGroup : null);
    if (targetRoot) {
      const countedGeos = new Set<THREE.BufferGeometry>();
      targetRoot.traverse((node: any) => {
        if (node.isMesh && node.geometry) {
          const geo = node.geometry as THREE.BufferGeometry;
          // 조인트 링(Torus)이나 셰이더 이펙트 메쉬 제외
          if (geo.type !== 'TorusGeometry') {
            modelObjects++;
            if (!countedGeos.has(geo)) {
              countedGeos.add(geo);
              if (geo.attributes.position) {
                modelVerts += geo.attributes.position.count;
              }
              if (geo.index) {
                modelTris += Math.floor(geo.index.count / 3);
              } else if (geo.attributes.position) {
                modelTris += Math.floor(geo.attributes.position.count / 3);
              }
            }
          }
        }
      });
    }

    return {
      fps: this.currentFPS,
      frameTime: this.currentFrameTime,
      triangles: modelTris > 0 ? modelTris : (info?.render.triangles ?? 0),
      vertices: modelVerts,
      objects: modelObjects,
      calls: info?.render.calls ?? 0,
      geometries: info?.memory.geometries ?? 0,
      textures: info?.memory.textures ?? 0,
      programs: (info as any)?.programs?.length ?? 0,
      lines: info?.render.lines ?? 0,
      points: info?.render.points ?? 0,
      resolution: `${w}x${h} (${Math.round(dpr * 10) / 10}x)`
    };
  }

  private updateLedBlink() {
    if (this.ledMaterials.length === 0) return;
    const ledConf = this.activeLedConfig;
    if (ledConf.enabled === false) return;
    const maxIntensity = Number(ledConf.emissiveIntensity ?? 1.5);
    const minIntensity = Number(ledConf.minIntensity ?? 0.0);
    const period = Math.max(0.05, Number(ledConf.blinkPeriod ?? 1.0));
    const t = (performance.now() * 0.001) % period;
    const phase = (t / period) * Math.PI * 2;
    const factor = ledConf.blinkMode === 'step'
      ? (t < period * 0.5 ? 1.0 : 0.0)
      : 0.5 * (1 - Math.cos(phase));
    const intensity = minIntensity + (maxIntensity - minIntensity) * factor;
    this._ledOffColor.set(resolveCssColor(ledConf.offColor, '#c8c8c8'));
    for (let i = 0; i < this.ledMaterials.length; i++) {
      const mat = this.ledMaterials[i];
      mat.emissiveIntensity = intensity;
      if (mat.color) {
        mat.color.copy(this._ledOffColor).lerp(this._ledBlackColor, factor);
      }
    }
  }

  updateJointAnimations() {
    const now = performance.now();
    this.JOINT_CONFIG.forEach(jointDef => {
      const obj = this.loadedJoints[jointDef.id]; if (!obj) return;
      const anim = this.jointAnimations[jointDef.id]; const axis = jointDef.axis as 'x' | 'y' | 'z';
      if (anim) {
        const elapsed = now - anim.startTime;
        if (anim.isGesture) {
          if (elapsed > 200) {
            const fadeProgress = (elapsed - 200) / 500;
            if (fadeProgress >= 1) {
              if (this.jointRings[jointDef.id]) this.jointRings[jointDef.id].visible = false;
              this.setJointRingFeedbackColor(jointDef.id, 'normal');
              delete this.jointAnimations[jointDef.id];
            } else if (this.jointRings[jointDef.id]) {
              (this.jointRings[jointDef.id].material as any).opacity = (VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0) * (1 - fadeProgress);
            }
          } else {
            if (this.jointRings[jointDef.id]) (this.jointRings[jointDef.id].material as any).opacity = VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0;
          }
        } else {
          const progress = Math.min(elapsed / anim.duration, 1.0);
          if (anim.showRing && this.jointRings[jointDef.id]) {
            const maxTargetOpacity = VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0; let currentAlpha = 0;
            if (progress < 0.2) currentAlpha = (progress / 0.2) * maxTargetOpacity; else if (progress > 0.8) currentAlpha = ((1.0 - progress) / 0.2) * maxTargetOpacity; else currentAlpha = maxTargetOpacity;
            (this.jointRings[jointDef.id].material as any).opacity = currentAlpha;
          }
          if (elapsed >= anim.duration) {
            obj.rotation[axis] = anim.endRad;
            if (anim.showRing && this.jointRings[jointDef.id] && !VIEWER_CONFIG.visuals.debug) {
              this.jointRings[jointDef.id].visible = false;
              (this.jointRings[jointDef.id].material as any).opacity = 0;
            }
            delete this.jointAnimations[jointDef.id];
            return;
          }
          const timeProgress = elapsed / anim.duration;
          const easedProgress = gsap.parseEase("expo.inOut")(timeProgress);
          obj.rotation[axis] = anim.startRad + (anim.endRad - anim.startRad) * easedProgress;
          return;
        }
      }
      const targetDeg = this.logicalTargets[jointDef.id];
      if (targetDeg !== undefined) {
        const targetRad = toRad(targetDeg); const currentRad = obj.rotation[axis]; const diff = targetRad - currentRad;
        if (Math.abs(diff) > 0.0001) obj.rotation[axis] += diff * 0.1; else obj.rotation[axis] = targetRad;
      }

      const tele = this.jointTelemetry[jointDef.id];
      if (tele) {
        tele.currentDeg = roundDeg(toDeg(obj.rotation[axis]));
      }
    });
  }

  updateSelectionFades(delta: number) {
    if (this.selectionFades.size === 0) return;
    const speed = 1.0 / this.SELECTION_FADE_DURATION;
    for (const [uuid, data] of this.selectionFades.entries()) {
      const { mesh, target, current } = data;
      let next = current;
      if (target > current) next = Math.min(target, current + speed * delta);
      else next = Math.max(target, current - speed * delta);
      data.current = next;
      mesh.userData.selectionWeight = next;
      this._tempSelectionColor.setHex(this.selectionColor);
      const intensity = this.selectionAlpha * next * 0.25;
      this._tempSelectionColor.multiplyScalar(intensity);

      if (mesh.userData?.isMenuItem && Array.isArray(mesh.material)) {
        // [메뉴 카드] 앞뒷면(material[0])은 완전히 제외하고, 오직 옆면 베벨(material[1])에만 Emissive Tint 적용
        const sideMat = mesh.material[1];
        if (sideMat?.emissive) {
          sideMat.emissive.copy(this._tempSelectionColor);
          sideMat.emissiveIntensity = 1.0;
        }
        const faceMat = mesh.material[0];
        if (faceMat?.emissive && faceMat.emissive.getHex() !== 0x000000) {
          faceMat.emissive.set(0x000000);
          faceMat.emissiveIntensity = 0.0;
        }
      } else if (Array.isArray(mesh.material)) {
        mesh.material.forEach((mat: any) => {
          if (mat?.emissive && !mat?.userData?.isLedMaterial) {
            mat.emissive.copy(this._tempSelectionColor);
            mat.emissiveIntensity = 1.0;
          }
        });
      } else if (mesh.material?.emissive && !mesh.material?.userData?.isLedMaterial) {
        mesh.material.emissive.copy(this._tempSelectionColor);
        mesh.material.emissiveIntensity = 1.0;
      }

      if ((target === 0 && next === 0) || (target === 1 && next === 1)) {
        if (target === 0) {
          if (mesh.userData?.isMenuItem && Array.isArray(mesh.material)) {
            const sideMat = mesh.material[1];
            if (sideMat?.emissive) sideMat.emissive.set(0x000000);
          } else if (Array.isArray(mesh.material)) {
            mesh.material.forEach((mat: any) => {
              if (mat?.emissive && !mat?.userData?.isLedMaterial) mat.emissive.set(0x000000);
            });
          } else if (mesh.material?.emissive && !mesh.material?.userData?.isLedMaterial) {
            mesh.material.emissive.set(0x000000);
          }
        }
        this.selectionFades.delete(uuid);
      }
    }
  }


  checkRaycast(normalizedX: number, normalizedY: number) {
    if (this.selectableNodeNames.length === 0) return null;
    const ndcX = ((1 - normalizedX) * 2) - 1;
    const ndcY = -(normalizedY * 2) + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const intersects = this.raycaster.intersectObjects(this.modelGroup.children, true);

    for (const hit of intersects) {
      let curr: THREE.Object3D | null = hit.object;
      let partRoot: THREE.Object3D = hit.object;

      while (curr && curr !== this.modelGroup) {
        if (curr.name.endsWith('_joint')) {
          const baseName = curr.name.replace(/_joint$/, '');
          const isValidPart =
            partRoot.name === baseName || partRoot.name.startsWith(`${baseName}_`);

          if (this.selectableNodeNames.includes(baseName) && isValidPart) {
            return curr.getObjectByName(baseName) || partRoot;
          }
          break;
        }
        partRoot = curr;
        curr = curr.parent;
      }
    }
    return null;
  }

  checkMenuRaycast(normalizedX: number, normalizedY: number) {
    const ndcX = ((1 - normalizedX) * 2) - 1; const ndcY = -(normalizedY * 2) + 1; this.menuRaycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const intersects = this.menuRaycaster.intersectObjects(this.helixGroup.children, false); if (intersects.length > 0) return intersects[0].object; return null;
  }

  playMenuIntroAnimation() {
    this.isIntroAnimating = true;
    const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
    const defaultFocus = Number(dofConf.focus ?? 2.0);
    this.currentMenuFocusDistance = defaultFocus;
    if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
      this.menuBokehEffect.focus = defaultFocus;
    }

    // Rear View(Z: -12, Z축 180도 회전 세팅) 시작 -> Top-down View((0,0,0)에서 (0,-5,0) 내려다봄) 전환
    const startCamPos = new THREE.Vector3(0, -3.5, -12);
    const endCamPos = this.targetCamPos.clone();
    const startLookAt = new THREE.Vector3(0, -5, 12);
    const startUp = new THREE.Vector3(0, -1, 0);
    const endUp = new THREE.Vector3(0, 0, -1);
    const startZoom = 4.0;
    const endZoom = 1.0;

    this.camera.position.copy(startCamPos);
    this.introCameraLookAt.copy(startLookAt);
    this.introCameraUp.copy(startUp);
    this.camera.up.copy(startUp);
    this.camera.zoom = startZoom;
    this.camera.updateProjectionMatrix();

    this.menuShadowProxyGroup.visible = false;
    if (this.menuFloor) {
      this.menuFloor.group.visible = false;
      this.menuFloor.setFade(0);
      if (this.renderer) {
        this.menuFloor.clearShadow(this.renderer);
      }
    }

    const items = this.helixGroup.children.filter(c => c.userData.isMenuItem); const totalItems = items.length;
    const staggerTime = 0.12; const animDuration = 1.2;
    const startItems = Math.floor(totalItems * (2 / 3)); const cameraStartTime = startItems * staggerTime;
    const cameraDuration = ((totalItems - 1) * staggerTime + animDuration) - cameraStartTime;

    let camProxy = { p: 0 };
    gsap.to(camProxy, {
      p: 1, duration: cameraDuration, delay: cameraStartTime, ease: "expo.inOut",
      onUpdate: () => {
        this.camera.position.lerpVectors(startCamPos, endCamPos, camProxy.p);
        const currentEndLookAt = new THREE.Vector3(0, -5, this.camera.position.z);
        this.introCameraLookAt.lerpVectors(startLookAt, currentEndLookAt, camProxy.p);
        this.introCameraUp.lerpVectors(startUp, endUp, camProxy.p).normalize();
        this.camera.up.copy(this.introCameraUp);
        this.camera.zoom = startZoom + (endZoom - startZoom) * camProxy.p;
        this.camera.updateProjectionMatrix();
      },
      onComplete: () => {
        this.camera.position.copy(endCamPos);
        this.camera.up.copy(endUp);
        this.camera.zoom = endZoom;
        this.camera.updateProjectionMatrix();
        this.isIntroAnimating = false; this.isFirstMenuLoad = false;
        this.currentMenuFocusDistance = defaultFocus;
        if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
          this.menuBokehEffect.focus = defaultFocus;
        }
        // 모든 카드(finalPos) 및 카메라 인트로 완료 후 Contact Shadow 바닥면 & 복제 오브젝트 함께 등장
        if (this.menuFloor && VIEWER_CONFIG.visuals.menu_floor?.enabled !== false) {
          this.menuFloor.group.visible = true;
          this.menuShadowProxyGroup.visible = true;
          this.menuFloor.setFade(0);
          this.syncMenuShadowProxies();
          if (this.renderer) {
            this.menuFloor.render(this.renderer, this.scene);
          }
          const floorProxy = { f: 0 };
          gsap.to(floorProxy, {
            f: 1,
            duration: 0.9,
            ease: "power2.out",
            onUpdate: () => {
              this.menuFloor?.setFade(floorProxy.f);
            }
          });
        }
      }
    });

    items.forEach((item, i) => {
      let itemProxy = { p: 0 }; const order = i; // 뒤(index 0) -> 앞(index N-1) 순 Helical 등장
      item.visible = false;
      item.position.copy(item.userData.offsetPos);
      const materials: any[] = Array.isArray((item as THREE.Mesh).material) ? (item as THREE.Mesh).material as any[] : [(item as THREE.Mesh).material];
      materials.forEach((mat: any) => { if (mat) mat.opacity = 0; });

      gsap.to(itemProxy, {
        p: 1, duration: animDuration, delay: order * staggerTime, ease: "back.out(1.70158)",
        onStart: () => {
          item.visible = true;
        },
        onUpdate: () => {
          item.position.lerpVectors(item.userData.offsetPos, item.userData.finalPos, itemProxy.p);
          materials.forEach((mat: any) => { if (mat) mat.opacity = itemProxy.p; });
        }
      });
    });
  }

  registerFade(mesh: any, targetWeight: number) {
    if (!this.selectionFades.has(mesh.uuid)) {
      this.selectionFades.set(mesh.uuid, { mesh: mesh, current: mesh.userData.selectionWeight || 0, target: targetWeight });
    } else {
      this.selectionFades.get(mesh.uuid).target = targetWeight;
    }
  }

  updateMenuHoverEffect(targetMesh: any) {
    const effectiveTarget = (this.transitionData.isActive || this.isIntroAnimating) ? null : targetMesh;

    if (this.currentHoverMesh !== effectiveTarget) {
      if (this.currentHoverMesh) {
        this.registerFade(this.currentHoverMesh, 0);
      }

      this.currentHoverMesh = effectiveTarget || null;

      if (this.currentHoverMesh) {
        this.registerFade(this.currentHoverMesh, 1);

        if (this.menuOutlineEffect) {
          this.menuOutlineEffect.selection.clear();
          this.menuOutlineEffect.selection.set([this.currentHoverMesh]);
        }

        if (this.currentHoverMesh.userData?.scrambler && this.currentHoverMesh.userData?.originalName) {
          this.currentHoverMesh.userData.scrambler.setText(this.currentHoverMesh.userData.originalName);
        }
      } else {
        if (this.menuOutlineEffect) {
          this.menuOutlineEffect.selection.clear();
        }
      }
    }
  }

  getPartMeshes(targetObj: THREE.Object3D | null): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    if (!targetObj) return meshes;

    let jointObj: THREE.Object3D | null = null;
    let baseName = '';

    if (targetObj.name.endsWith('_joint')) {
      jointObj = targetObj;
      baseName = targetObj.name.replace(/_joint$/, '');
    } else if (this.loadedJoints[`${targetObj.name}_joint`]) {
      jointObj = this.loadedJoints[`${targetObj.name}_joint`];
      baseName = targetObj.name;
    } else {
      let curr: THREE.Object3D | null = targetObj.parent;
      while (curr && curr !== this.modelGroup) {
        if (curr.name.endsWith('_joint')) {
          jointObj = curr;
          baseName = curr.name.replace(/_joint$/, '');
          break;
        }
        curr = curr.parent;
      }
    }

    if (!jointObj || !baseName) {
      if ((targetObj as THREE.Mesh).isMesh) meshes.push(targetObj as THREE.Mesh);
      return meshes;
    }

    jointObj.children.forEach(child => {
      if (child.name.endsWith('_joint')) return;

      if (child.name === baseName || child.name.startsWith(`${baseName}_`)) {
        child.traverse((node: any) => {
          if (node.isMesh) {
            if (node.geometry?.type !== 'TorusGeometry' && node.material?.type !== 'ShaderMaterial') {
              meshes.push(node);
            }
          }
        });
      }
    });

    return meshes;
  }

  applySelection(hitMesh: any) {
    const store = useViewerStore.getState();
    if (hitMesh) {
      if (this.selectedMesh !== hitMesh) {
        if (this.selectedMesh) {
          const prevMeshes = this.getPartMeshes(this.selectedMesh);
          prevMeshes.forEach(m => this.registerFade(m, 0));
        }

        this.selectedMesh = hitMesh;
        const targetMeshes = this.getPartMeshes(this.selectedMesh);
        targetMeshes.forEach(m => this.registerFade(m, 1));

        if (this.viewerOutlineEffect) {
          this.viewerOutlineEffect.selection.clear();
          this.viewerOutlineEffect.selection.set(targetMeshes);
        }

        const jointId = this.getSelectedJointId();
        const displayName = jointId
          ? jointId.replace('_joint', '').toUpperCase()
          : hitMesh.name.replace('_joint', '').replace(/_/g, ' ').toUpperCase();
        store.setSelectedPart(displayName);
      }
    } else {
      if (this.selectedMesh) {
        const prevMeshes = this.getPartMeshes(this.selectedMesh);
        prevMeshes.forEach(m => this.registerFade(m, 0));
        this.selectedMesh = null;
        if (this.viewerOutlineEffect) this.viewerOutlineEffect.selection.clear();
        store.setSelectedPart("Ready");
      }
    }
  }

  getSelectedJointId(): string | null {
    if (!this.selectedMesh) return null;
    const meshName = this.selectedMesh.name || '';

    const directJoint = this.JOINT_CONFIG.find(j => j.id === meshName || j.id === `${meshName}_joint`);
    if (directJoint) return directJoint.id;

    let curr: THREE.Object3D | null = this.selectedMesh.parent;
    while (curr && curr !== this.modelGroup) {
      const parentName = curr.name || '';
      const matched = this.JOINT_CONFIG.find(j => j.id === parentName || j.id === `${parentName}_joint`);
      if (matched) return matched.id;
      curr = curr.parent;
    }

    const baseName = meshName.replace(/(_parts|_cable|_clamp\d*|_joint)$/i, '');
    const baseMatched = this.JOINT_CONFIG.find(j => j.id === baseName || j.id === `${baseName}_joint`);
    if (baseMatched) return baseMatched.id;

    return null;
  }

  waitForScrollAndPop() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'autoScroll') return;
    const Y_STEP = -0.7; const THETA_STEP = 0.6;
    const idealRotY = -(this.targetScrollIndex * THETA_STEP); const idealPosY = -(this.targetScrollIndex * Y_STEP);
    const distRot = Math.abs(this.helixGroup.rotation.y - idealRotY); const distPos = Math.abs(this.helixGroup.position.y - idealPosY);

    if (distRot < 0.01 && distPos < 0.01) {
      this.helixGroup.rotation.y = idealRotY; this.helixGroup.position.y = idealPosY; this.transitionData.mode = 'toViewer'; this.scene.attach(this.transitionData.mesh);
      this.transitionData.startWorldPos.copy(this.transitionData.mesh.position); this.transitionData.startWorldRot.copy(this.transitionData.mesh.quaternion); this.transitionData.startWorldScale.copy(this.transitionData.mesh.scale);
      this.animateTransitionToViewer();
    } else { requestAnimationFrame(this.waitForScrollAndPop.bind(this)); }
  }

  animateTransitionToViewer() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'toViewer') return;
    this.updateMenuHoverEffect(null);
    this.selectionFades.clear();

    const targetPos = new THREE.Vector3(0, -2.5, 0);
    // X축 -90도 구도 유지 + 카드 로컬 Y축 시계 방향 180도 회전하며 날아오는 연출
    const targetQuat = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.999));
    const targetScale = new THREE.Vector3(4, 4, 4);

    const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
    const baseAperture = Number(dofConf.aperture ?? 0.003);
    const baseMaxblur = Number(dofConf.maxblur ?? 0.003);
    const targetAperture = Number(dofConf.transition_aperture ?? 0.025);
    const targetMaxblur = Number(dofConf.transition_maxblur ?? 0.015);

    const selectedCard = this.transitionData.mesh;
    const selectedProxy = selectedCard?.userData?.shadowProxy as THREE.Mesh | undefined;
    if (selectedProxy && this.menuFloor) {
      selectedProxy.userData.useTransitionFade = true;
      selectedProxy.material = this.menuFloor.transitionDepthMaterial;
      this.menuFloor.setTransitionShadowFactor(1);
    }

    let proxy = { p: 0 };
    gsap.to(proxy, {
      p: 1, duration: this.transitionData.duration / 1000, ease: "expo.inOut",
      onUpdate: () => {
        const eased = proxy.p;
        this.transitionData.mesh.position.lerpVectors(this.transitionData.startWorldPos, targetPos, eased);
        this.transitionData.mesh.quaternion.slerpQuaternions(this.transitionData.startWorldRot, targetQuat, eased);
        this.transitionData.mesh.scale.lerpVectors(this.transitionData.startWorldScale, targetScale, eased);

        const shadowFade = Math.max(0, 1.0 - eased * 2.2);
        if (selectedCard) {
          selectedCard.userData.suppressShadow = shadowFade <= 0.001;
        }
        if (selectedProxy && this.menuFloor) {
          this.menuFloor.setTransitionShadowFactor(shadowFade);
        }

        if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
          const dofFactor = Math.sin(eased * Math.PI * 0.5);
          this.menuBokehEffect.aperture = baseAperture + (targetAperture - baseAperture) * dofFactor;
          this.menuBokehEffect.maxblur = baseMaxblur + (targetMaxblur - baseMaxblur) * dofFactor;
        }

        const flashFactor = Math.pow(eased, 4);
        this.transitionData.mesh.traverse((child: any) => {
          if (child.isMesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach((m: any) => { m.emissive.set(0xffffff); m.emissiveIntensity = flashFactor * 20; });
          }
        });
        this.helixGroup.traverse((child: any) => {
          if (child.isMesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach((m: any) => { m.emissive.set(0xffffff); m.emissiveIntensity = flashFactor * 20; });
          }
        });
      },
      onComplete: () => {
        this.transitionData.isActive = false;
        if (selectedCard) {
          selectedCard.userData.suppressShadow = true;
        }
        if (selectedProxy) {
          selectedProxy.userData.useTransitionFade = false;
          selectedProxy.material = this.getDefaultShadowProxyMaterial();
        }
        this.menuFloor?.setTransitionShadowFactor(1);
        if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
          this.menuBokehEffect.aperture = baseAperture;
          this.menuBokehEffect.maxblur = baseMaxblur;
        }
        if (window.viewerController) {
          window.viewerController.switchToViewer(this.transitionData.meshId, this.transitionData.meshName);
        }
      }
    });
  }

  animateTransitionToMenu() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'toMenu') return;
    const tempObj = new THREE.Object3D();
    tempObj.position.copy(this.transitionData.targetLocalPos);
    tempObj.rotation.copy(this.transitionData.targetLocalRot);
    tempObj.scale.copy(this.transitionData.targetLocalScale);
    this.helixGroup.add(tempObj);
    this.helixGroup.updateMatrixWorld(true);
    const targetWorldPos = new THREE.Vector3();
    tempObj.getWorldPosition(targetWorldPos);
    const targetWorldQuat = new THREE.Quaternion();
    tempObj.getWorldQuaternion(targetWorldQuat);
    const targetWorldScale = new THREE.Vector3();
    tempObj.getWorldScale(targetWorldScale);
    this.helixGroup.remove(tempObj);

    const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
    const baseAperture = Number(dofConf.aperture ?? 0.003);
    const baseMaxblur = Number(dofConf.maxblur ?? 0.003);
    const targetAperture = Number(dofConf.transition_aperture ?? 0.025);
    const targetMaxblur = Number(dofConf.transition_maxblur ?? 0.015);

    const returningCard = this.transitionData.mesh;
    const returningProxy = returningCard?.userData?.shadowProxy as THREE.Mesh | undefined;
    if (returningCard) {
      returningCard.userData.suppressShadow = true;
    }
    if (returningProxy && this.menuFloor) {
      returningProxy.userData.useTransitionFade = true;
      returningProxy.material = this.menuFloor.transitionDepthMaterial;
      this.menuFloor.setTransitionShadowFactor(0);
    }

    let proxy = { p: 0 };
    gsap.to(proxy, {
      p: 1, duration: this.transitionData.duration / 1000, ease: "expo.inOut",
      onUpdate: () => {
        const eased = proxy.p;
        this.transitionData.mesh.position.lerpVectors(this.transitionData.startWorldPos, targetWorldPos, eased);
        this.transitionData.mesh.quaternion.slerpQuaternions(this.transitionData.startWorldRot, targetWorldQuat, eased);
        this.transitionData.mesh.scale.lerpVectors(this.transitionData.startWorldScale, targetWorldScale, eased);

        const shadowFade = eased <= 0.6 ? 0 : (eased - 0.6) / 0.4;
        if (returningCard) {
          returningCard.userData.suppressShadow = shadowFade <= 0.001;
        }
        if (returningProxy && this.menuFloor) {
          this.menuFloor.setTransitionShadowFactor(shadowFade);
        }

        if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
          const dofFactor = Math.sin((1.0 - eased) * Math.PI * 0.5);
          this.menuBokehEffect.aperture = baseAperture + (targetAperture - baseAperture) * dofFactor;
          this.menuBokehEffect.maxblur = baseMaxblur + (targetMaxblur - baseMaxblur) * dofFactor;
        }

        const flashFactor = Math.pow(1.0 - eased, 4);
        this.transitionData.mesh.traverse((child: any) => {
          if (child.isMesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach((m: any) => {
              m.emissive.set(0xffffff);
              m.emissiveIntensity = flashFactor * 20;
              if (eased >= 1.0) {
                m.emissive.set(0x000000);
                m.emissiveIntensity = 1.0;
              }
            });
          }
        });
        this.helixGroup.traverse((child: any) => {
          if (child.isMesh) {
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            materials.forEach((m: any) => {
              m.emissive.set(0xffffff);
              m.emissiveIntensity = flashFactor * 20;
              if (eased >= 1.0) {
                m.emissive.set(0x000000);
                m.emissiveIntensity = 1.0;
              }
            });
          }
        });
      },
      onComplete: () => {
        this.transitionData.isActive = false;
        if (returningCard) {
          returningCard.userData.suppressShadow = false;
        }
        if (returningProxy) {
          returningProxy.userData.useTransitionFade = false;
          returningProxy.material = this.getDefaultShadowProxyMaterial();
        }
        this.menuFloor?.setTransitionShadowFactor(1);
        if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
          this.menuBokehEffect.aperture = baseAperture;
          this.menuBokehEffect.maxblur = baseMaxblur;
        }
        if (this.transitionData.mesh) {
          this.helixGroup.attach(this.transitionData.mesh);
          this.transitionData.mesh.position.copy(this.transitionData.targetLocalPos);
          this.transitionData.mesh.rotation.copy(this.transitionData.targetLocalRot);
          this.transitionData.mesh.scale.copy(this.transitionData.targetLocalScale);
          this.transitionData.mesh = null;
        }
        this.transitionData.meshId = null;
        this.resetMenuCardVisuals();
      }
    });
  }

  restoreTransitionCard() {
    if (this.transitionData.mesh) {
      const mesh = this.transitionData.mesh;
      if (mesh.parent !== this.helixGroup) {
        this.helixGroup.attach(mesh);
      }
      if (mesh.userData && mesh.userData.finalPos) {
        mesh.position.copy(mesh.userData.finalPos);
        if (mesh.userData.finalRot) {
          mesh.rotation.copy(mesh.userData.finalRot);
        } else {
          mesh.lookAt(0, mesh.userData.finalPos.y, 0);
          mesh.rotation.y += Math.PI;
        }
      }
      mesh.scale.set(1, 1, 1);
      mesh.userData.selectionWeight = 0;
      mesh.userData.suppressShadow = false;
      if (mesh.userData.shadowProxy) {
        mesh.userData.shadowProxy.userData.useTransitionFade = false;
        mesh.userData.shadowProxy.material = this.getDefaultShadowProxyMaterial();
      }
      mesh.traverse((child: any) => {
        if (child.isMesh) {
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          materials.forEach((m: any) => {
            if (m.emissive) {
              m.emissive.set(0x000000);
              m.emissiveIntensity = 1.0;
            }
            if (m.opacity !== undefined) m.opacity = 1.0;
          });
        }
      });
      this.transitionData.mesh = null;
    }
  }

  resetMenuCardVisuals() {
    this.syncSelectionConfig();
    this.updateOutlineConfig();
    this.selectionFades.clear();
    this.currentHoverMesh = null;
    if (this.menuOutlineEffect) this.menuOutlineEffect.selection.clear();

    const dofConf = (VIEWER_CONFIG.visuals as any).menu_dof || {};
    if (this.menuBokehPass && this.menuBokehPass.enabled && this.menuBokehEffect) {
      this.menuBokehEffect.aperture = Number(dofConf.aperture ?? 0.003);
      this.menuBokehEffect.maxblur = Number(dofConf.maxblur ?? 0.003);
      const defaultFocus = Number(dofConf.focus ?? 2.0);
      this.menuBokehEffect.focus = defaultFocus;
      this.currentMenuFocusDistance = defaultFocus;
    }
    if (this.transitionData.mesh && this.transitionData.mesh.parent !== this.helixGroup) {
      this.restoreTransitionCard();
    }
    this.helixGroup.traverse((child: any) => {
      if (child.isMesh && child.userData && child.userData.isMenuItem) {
        child.visible = true;
        if (child.userData.finalPos) {
          child.position.copy(child.userData.finalPos);
          if (child.userData.finalRot) {
            child.rotation.copy(child.userData.finalRot);
          } else {
            child.lookAt(0, child.userData.finalPos.y, 0);
            child.rotation.y += Math.PI;
          }
        }
        child.scale.set(1, 1, 1);
        child.userData.selectionWeight = 0;
        child.userData.suppressShadow = false;
        if (child.userData.shadowProxy) {
          child.userData.shadowProxy.userData.useTransitionFade = false;
          child.userData.shadowProxy.material = this.getDefaultShadowProxyMaterial();
        }
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((m: any) => {
          if (m.emissive) {
            m.emissive.set(0x000000);
            m.emissiveIntensity = 1.0;
          }
          if (m.opacity !== undefined) m.opacity = 1.0;
        });
      }
    });
    this.transitionData.isActive = false;
  }

  startTransitionToViewer(mesh: any) {
    if (this.isTransitioning || this.transitionData.isActive) return;
    this.updateMenuHoverEffect(null);
    this.transitionData.isActive = true;
    this.transitionData.mode = 'autoScroll';
    this.transitionData.meshId = mesh.userData.id;
    this.transitionData.meshName = mesh.userData.name;
    this.transitionData.mesh = mesh;
    const selectedIdx = this.CATALOG_DATA.findIndex((item: any) => item.id === this.transitionData.meshId);
    if (selectedIdx !== -1) { this.targetScrollIndex = selectedIdx; }
    this.waitForScrollAndPop();
  }

  clearViewerMemory() {
    while (this.modelGroup.children.length > 0) {
      const child = this.modelGroup.children[0];
      child.traverse((node: any) => { if (node.isMesh) { if (node.geometry) node.geometry.dispose(); if (node.material) { if (Array.isArray(node.material)) node.material.forEach((m: any) => m.dispose()); else node.material.dispose(); } } });
      this.modelGroup.remove(child);
    }
    this.dynamicHoses.forEach(h => h.dispose());
    this.dynamicHoses = [];
    this.dynamicPistons = [];
    this.ledMaterials = [];
    if (this.contactShadowFloor) {
      this.contactShadowFloor.dispose();
      this.contactShadowFloor = null;
      this.contactShadowTargetJoint = null;
    }
    Object.values(this.partColliders).forEach(c => c.dispose());
    this.partColliders = {};
    this.activeCollisionPairs = [];
    this.pairMaskedTrianglesA.clear();
    this.pairMaskedTrianglesB.clear();
    this.jointTelemetry = {};
    this.lastCollisionPair = null;
    this.currentModelRoot = null;
    this.JOINT_CONFIG = []; this.selectableNodeNames = []; this.selectedMesh = null; this.selectionFades.clear();
    if (this.viewerOutlineEffect) this.viewerOutlineEffect.selection.clear();
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
    for (let key in this.loadedJoints) delete this.loadedJoints[key];
    for (let key in this.jointRings) { if (this.jointRings[key].geometry) this.jointRings[key].geometry.dispose(); if ((this.jointRings[key] as any).material) (this.jointRings[key] as any).material.dispose(); delete this.jointRings[key]; }
    for (let key in this.logicalTargets) delete this.logicalTargets[key];
    for (let key in this.jointAnimations) delete this.jointAnimations[key];
    this.isResetSequenceActive = false;
    this.renderStatusHudDom();
  }

  mapRangeClamped(value: number, inMin: number, inMax: number, outMin: number, outMax: number) {
    const trueMin = Math.min(inMin, inMax); const trueMax = Math.max(inMin, inMax); const clampedVal = Math.max(trueMin, Math.min(trueMax, value));
    if (Math.abs(inMax - inMin) < 0.0001) return outMin; return (clampedVal - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
  }

  mapPiecewiseClamped(value: number, srcArr: (number | string)[], dstArr: (number | string)[]): number {
    if (!srcArr || !dstArr || srcArr.length === 0 || dstArr.length === 0) return 0;
    if (srcArr.length === 1 || dstArr.length === 1) return Number(dstArr[0]);
    if (srcArr.length === 2) {
      return this.mapRangeClamped(value, Number(srcArr[0]), Number(srcArr[1]), Number(dstArr[0]), Number(dstArr[1]));
    }

    const count = Math.min(srcArr.length, dstArr.length);
    const ascending = Number(srcArr[count - 1]) >= Number(srcArr[0]);
    for (let i = 0; i < count - 1; i++) {
      const s0 = Number(srcArr[i]);
      const s1 = Number(srcArr[i + 1]);
      const d0 = Number(dstArr[i]);
      const d1 = Number(dstArr[i + 1]);
      if ((ascending && value <= Math.max(s0, s1)) || (!ascending && value >= Math.min(s0, s1)) || i === count - 2) {
        return this.mapRangeClamped(value, s0, s1, d0, d1);
      }
    }
    return Number(dstArr[count - 1]);
  }

  private evaluateConstraintTargetAngle(targetExpr: string, overrideJointId?: string, overrideDeg?: number): number {
    const tokens = targetExpr.split(/([+\-])/);
    let sum = 0;
    let sign = 1;
    for (const rawToken of tokens) {
      const token = rawToken.trim();
      if (!token) continue;
      if (token === '+') { sign = 1; continue; }
      if (token === '-') { sign = -1; continue; }
      const jointId = token.endsWith('_joint') ? token : `${token}_joint`;
      const val = (overrideJointId && jointId === overrideJointId && overrideDeg !== undefined)
        ? overrideDeg
        : (this.logicalTargets[jointId] ?? 0);
      sum += sign * val;
    }
    return sum;
  }

  getDynamicLimits(jointDef: JointConfigItem, overrideJointId?: string, overrideDeg?: number): [number, number] | null {
    if (!jointDef.limits) return null;
    const baseMin = Number(jointDef.limits[0]);
    const baseMax = Number(jointDef.limits[1]);
    let effectiveMin = baseMin;
    let effectiveMax = baseMax;

    const rules: JointConstraintRule[] = Array.isArray(jointDef.constraints) && jointDef.constraints.length > 0
      ? jointDef.constraints
      : (jointDef.constraint ? [jointDef.constraint] : []);

    for (const rule of rules) {
      if (!rule || !rule.target) continue;
      const targetVal = this.evaluateConstraintTargetAngle(rule.target, overrideJointId, overrideDeg);
      if (rule.minRef && Array.isArray(rule.minRef.src) && Array.isArray(rule.minRef.dst)) {
        const candidateMin = this.mapPiecewiseClamped(targetVal, rule.minRef.src, rule.minRef.dst);
        effectiveMin = Math.max(effectiveMin, candidateMin);
      }
      if (rule.maxRef && Array.isArray(rule.maxRef.src) && Array.isArray(rule.maxRef.dst)) {
        const candidateMax = this.mapPiecewiseClamped(targetVal, rule.maxRef.src, rule.maxRef.dst);
        effectiveMax = Math.min(effectiveMax, candidateMax);
      }
    }

    if (effectiveMin > effectiveMax) {
      const mid = (effectiveMin + effectiveMax) * 0.5;
      return [mid, mid];
    }
    return [Math.max(baseMin, effectiveMin), Math.min(baseMax, effectiveMax)];
  }

  private enforceDependentJointLimits(changedJointId: string) {
    const colConf = VIEWER_CONFIG.visuals.collision || DEFAULT_COLLISION_CONFIG;
    if (colConf.cascadingAutoClamp === false) return;

    for (const jDef of this.JOINT_CONFIG) {
      if (jDef.id === changedJointId || !jDef.limits) continue;
      const dynLimits = this.getDynamicLimits(jDef);
      if (!dynLimits) continue;

      const curDeg = this.logicalTargets[jDef.id] ?? 0;
      const [min, max] = dynLimits;
      let clampedDeg = curDeg;
      if (curDeg < min) clampedDeg = min;
      else if (curDeg > max) clampedDeg = max;

      if (Math.abs(clampedDeg - curDeg) > 0.001) {
        if (!this.checkLookAheadCollision(jDef.id, clampedDeg)) {
          this.logicalTargets[jDef.id] = clampedDeg;
        }
      }
    }
  }

  controlJointWithGesture(jointId: string, deltaVal: number) {
    const jointDef = this.JOINT_CONFIG.find(j => j.id === jointId); if (!jointDef) return;
    const obj = this.loadedJoints[jointId]; if (!obj) return;

    const currentTargetDeg = this.logicalTargets[jointId] !== undefined
      ? this.logicalTargets[jointId]
      : toDeg(obj.rotation[jointDef.axis as 'x' | 'y' | 'z']);
    let nextDeg = currentTargetDeg + deltaVal;

    // 2축(upper)과 3축(arm_frame) 상호 연동 파트 식별
    const isCoupledPitch = jointId === 'upper_joint' || jointId === 'arm_frame_joint';
    const depJointId = isCoupledPitch
      ? (jointId === 'upper_joint' ? 'arm_frame_joint' : 'upper_joint')
      : null;
    const depDef = depJointId ? this.JOINT_CONFIG.find(j => j.id === depJointId) : null;
    const curDepDeg = depJointId ? (this.logicalTargets[depJointId] ?? 0) : 0;

    // [1] JSON에 설정된 기본 limits(또는 선택적 constraint) 클램핑
    const dynamicLimits = this.getDynamicLimits(jointDef);
    let isLimitReached = false;
    if (dynamicLimits && !this.isCalibrationBypass) {
      const [min, max] = dynamicLimits;
      if (nextDeg <= min) { nextDeg = min; isLimitReached = true; }
      if (nextDeg >= max) { nextDeg = max; isLimitReached = true; }
    }

    // [2] 2축·3축 상호 연동 및 전 관절 선행 충돌 검사 (스위프 + 이진탐색 + 안전마진 솔버)
    let hitPair: [string, string] | null = null;
    let nextDepDeg = curDepDeg;

    if (isCoupledPitch && depDef && !this.isCalibrationBypass) {
      const computeDep = (primaryDeg: number): number => {
        const depLimits = this.getDynamicLimits(depDef, jointId, primaryDeg);
        let dep = curDepDeg;
        if (depLimits) {
          if (curDepDeg < depLimits[0]) dep = depLimits[0];
          else if (curDepDeg > depLimits[1]) dep = depLimits[1];
        }
        return dep;
      };

      const moveRes = this.solveCollisionFreeMove(
        jointId,
        currentTargetDeg,
        nextDeg,
        depJointId,
        curDepDeg,
        computeDep
      );
      nextDeg = moveRes.safeDeg;
      nextDepDeg = moveRes.safeDepDeg;
      hitPair = moveRes.hitPair;

      this.logicalTargets[jointId] = nextDeg;
      this.logicalTargets[depJointId!] = nextDepDeg;
    } else {
      // 1축, 4축, 5축 단일 관절 선행 충돌 검사 (스위프 관통 방지 포함)
      const moveRes = this.solveCollisionFreeMove(
        jointId,
        currentTargetDeg,
        nextDeg,
        null,
        0,
        () => 0
      );
      nextDeg = moveRes.safeDeg;
      hitPair = moveRes.hitPair;

      this.logicalTargets[jointId] = nextDeg;
      if (!this.isCalibrationBypass) {
        this.enforceDependentJointLimits(jointId);
      }
    }

    this.lastCollisionPair = hitPair;
    const isHitOrLimit = Boolean(hitPair || isLimitReached);
    if (isHitOrLimit) {
      if (!this.wasLimitOrCollisionActive) {
        const glitchConf = (VIEWER_CONFIG.visuals as any).glitch;
        this.triggerViewerGlitch(glitchConf?.duration ?? 0.2);
      }
      this.wasLimitOrCollisionActive = true;
    } else {
      this.wasLimitOrCollisionActive = false;
    }
    if (this.jointRings[jointId] && !VIEWER_CONFIG.visuals.debug) {
      this.jointRings[jointId].visible = true;
      (this.jointRings[jointId].material as any).opacity = 0.85;
      this.setJointRingFeedbackColor(jointId, hitPair ? 'collision' : (isLimitReached ? 'limit' : 'normal'));
      if (!this.jointAnimations[jointId]) {
        this.jointAnimations[jointId] = { startTime: performance.now(), duration: 500, isGesture: true };
      } else {
        this.jointAnimations[jointId].startTime = performance.now();
        this.jointAnimations[jointId].isGesture = true;
      }
    }

    this.syncAllJointTelemetry(jointId, isLimitReached, hitPair);
    this.renderStatusHudDom();
  }

  resetAllJoints() {
    this.glitchEndTime = 0;
    this.wasLimitOrCollisionActive = false;
    if (this.viewerGlitchEffect) this.viewerGlitchEffect.setActive(false);
    const now = performance.now();
    this.lastCollisionPair = null;
    this.JOINT_CONFIG.forEach(jointDef => {
      const obj = this.loadedJoints[jointDef.id]; if (!obj) return;
      const currentDeg = this.logicalTargets[jointDef.id] ?? 0;
      let targetDeg = 0;
      const limits = this.getDynamicLimits(jointDef);
      if (limits === null) targetDeg = Math.round(currentDeg / 360) * 360;
      else targetDeg = 0;
      this.logicalTargets[jointDef.id] = targetDeg;
      this.jointAnimations[jointDef.id] = {
        startTime: now,
        startRad: obj.rotation[jointDef.axis as 'x' | 'y' | 'z'],
        endRad: toRad(targetDeg),
        duration: 2000,
        showRing: false
      };
      this.setJointRingFeedbackColor(jointDef.id, 'normal');
      if (this.jointRings[jointDef.id] && !VIEWER_CONFIG.visuals.debug) this.jointRings[jointDef.id].visible = false;
    });
    this.syncAllJointTelemetry();
    this.renderStatusHudDom();
  }

  private getJointAxisLabel(jointId: string): string {
    const map: Record<string, string> = {
      lower_joint: '1축 (lower · Yaw)',
      upper_joint: '2축 (upper · Pitch)',
      arm_frame_joint: '3축 (arm_frame · Pitch)',
      arm_pipe_joint: '4축 (arm_pipe · Roll)',
      hand_joint: '5축 (hand · Pitch)'
    };
    return map[jointId] || jointId;
  }

  initJointTelemetry() {
    this.jointTelemetry = {};
    for (const jDef of this.JOINT_CONFIG) {
      const deg = roundDeg(this.logicalTargets[jDef.id] ?? 0);
      const baseLimits: [number, number] | null = jDef.limits
        ? [roundDeg(Number(jDef.limits[0])), roundDeg(Number(jDef.limits[1]))]
        : null;
      const dyn = this.getDynamicLimits(jDef);
      const dynamicLimits: [number, number] | null = dyn
        ? [roundDeg(dyn[0]), roundDeg(dyn[1])]
        : null;

      this.jointTelemetry[jDef.id] = {
        id: jDef.id,
        label: this.getJointAxisLabel(jDef.id),
        axis: jDef.axis,
        currentDeg: deg,
        targetDeg: deg,
        baseLimits,
        dynamicLimits,
        recordedMin: deg,
        recordedMax: deg,
        isLimitReached: false,
        isColliding: false,
        collidingWith: null
      };
    }
    this.publishTelemetryToStore();
  }

  private syncAllJointTelemetry(activeJointId?: string, activeLimitReached = false, hitPair: [string, string] | null = null) {
    for (const jDef of this.JOINT_CONFIG) {
      const tele = this.jointTelemetry[jDef.id];
      if (!tele) continue;
      const targetDeg = roundDeg(this.logicalTargets[jDef.id] ?? 0);
      const dyn = this.getDynamicLimits(jDef);
      tele.targetDeg = targetDeg;
      tele.dynamicLimits = dyn ? [roundDeg(dyn[0]), roundDeg(dyn[1])] : null;
      if (targetDeg < tele.recordedMin) tele.recordedMin = targetDeg;
      if (targetDeg > tele.recordedMax) tele.recordedMax = targetDeg;

      if (jDef.id === activeJointId) {
        tele.isLimitReached = activeLimitReached;
        tele.isColliding = Boolean(hitPair);
        tele.collidingWith = hitPair
          ? (hitPair[0] === jDef.id ? hitPair[1].replace('_joint', '') : hitPair[0].replace('_joint', ''))
          : null;
      } else if (dyn) {
        tele.isLimitReached = targetDeg <= dyn[0] + 0.05 || targetDeg >= dyn[1] - 0.05;
        tele.isColliding = false;
        tele.collidingWith = null;
      }
    }
    this.publishTelemetryToStore();
  }

  private publishTelemetryToStore() {
    if (typeof window !== 'undefined') {
      (window as any).__jointTelemetry = this.jointTelemetry;
    }
    try {
      const store = useViewerStore as any;
      if (typeof store.setState === 'function') {
        store.setState({ jointTelemetry: { ...this.jointTelemetry } });
      }
    } catch (_) {}
  }

  /**
   * 불필요한 constraint 수식을 모두 제거하고,
   * 깔끔한 단일 축 기본 제한 변수(u_min, u_max, f_min, f_max, h_lim)만 남긴 슬림한 JSON 생성
   */
  exportCalibratedJsonConfig(): string {
    const uTele = this.jointTelemetry['upper_joint'];
    const fTele = this.jointTelemetry['arm_frame_joint'];
    const hTele = this.jointTelemetry['hand_joint'];

    const uMin = Math.round(uTele?.baseLimits?.[0] ?? uTele?.recordedMin ?? -90);
    const uMax = Math.round(uTele?.baseLimits?.[1] ?? uTele?.recordedMax ?? 100);
    const fMin = Math.round(fTele?.baseLimits?.[0] ?? fTele?.recordedMin ?? -210);
    const fMax = Math.round(fTele?.baseLimits?.[1] ?? fTele?.recordedMax ?? 60);
    const hLim = Math.round(
      hTele?.baseLimits
        ? Math.max(Math.abs(hTele.baseLimits[0]), Math.abs(hTele.baseLimits[1]))
        : Math.max(Math.abs(hTele?.recordedMin ?? -90), Math.abs(hTele?.recordedMax ?? 90), 90)
    );

    const slimJson = {
      variables: {
        u_min: uMin,
        u_max: uMax,
        f_min: fMin,
        f_max: fMax,
        h_lim: hLim
      },
      joints: [
        { id: 'lower', axis: 'y', limits: null },
        { id: 'upper', axis: 'x', limits: ['$u_min', '$u_max'] },
        { id: 'arm_frame', axis: 'x', limits: ['$f_min', '$f_max'] },
        { id: 'arm_pipe', axis: 'z', limits: null },
        { id: 'hand', axis: 'x', limits: ['-$h_lim', '$h_lim'] }
      ]
    };
    return JSON.stringify(slimJson, null, 2);
  }

  captureCurrentAngleAsLimit(jointId: string, bound: 'min' | 'max') {
    const normalizedId = jointId.endsWith('_joint') ? jointId : `${jointId}_joint`;
    const jDef = this.JOINT_CONFIG.find(j => j.id === normalizedId);
    const tele = this.jointTelemetry[normalizedId];
    if (!jDef || !tele) return;

    const cur = Math.round(tele.targetDeg);
    if (!jDef.limits) jDef.limits = [-90, 90];
    if (bound === 'min') jDef.limits[0] = cur;
    else jDef.limits[1] = cur;

    tele.baseLimits = [Number(jDef.limits[0]), Number(jDef.limits[1])];
    tele.recordedMin = Math.min(tele.recordedMin, cur);
    tele.recordedMax = Math.max(tele.recordedMax, cur);
    this.syncAllJointTelemetry();
    this.renderStatusHudDom();
  }

  toggleStatusHud(forceVisible?: boolean) {
    this.statusHudVisible = forceVisible !== undefined ? forceVisible : !this.statusHudVisible;
    this.renderStatusHudDom();
  }

  private initStatusHudDom() {
    if (typeof document === 'undefined' || this.statusHudEl) return;
    if (VIEWER_CONFIG.visuals.status_hud?.enabled === false) return;

    const el = document.createElement('div');
    el.id = 'robot-joint-status-hud';
    Object.assign(el.style, {
      position: 'fixed',
      top: '16px',
      right: '16px',
      width: '350px',
      backgroundColor: 'rgba(15, 23, 42, 0.90)',
      backdropFilter: 'blur(10px)',
      color: '#f8fafc',
      fontFamily: 'monospace',
      fontSize: '12px',
      lineHeight: '1.45',
      padding: '14px 16px',
      borderRadius: '8px',
      border: '1px solid rgba(0, 173, 29, 0.45)',
      zIndex: '9999',
      pointerEvents: 'auto',
      userSelect: 'none',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      display: 'none'
    });

    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.getAttribute('data-hud-action');
      if (!action) return;
      e.stopPropagation();

      if (action === 'toggle-bypass') {
        this.isCalibrationBypass = !this.isCalibrationBypass;
        this.renderStatusHudDom();
      } else if (action === 'toggle-bvh') {
        VIEWER_CONFIG.visuals.collision.enabled = !VIEWER_CONFIG.visuals.collision.enabled;
        this.renderStatusHudDom();
      } else if (action === 'auto-scan') {
        this.autoScanPhysicalLimits();
        target.textContent = '스캔 완료! (JSON 복사 가능)';
        setTimeout(() => this.renderStatusHudDom(), 1200);
      } else if (action === 'copy-json') {
        const jsonStr = this.exportCalibratedJsonConfig();
        if (navigator.clipboard) {
          navigator.clipboard.writeText(jsonStr).catch(() => {});
        }
        console.log('[Slim Robot JSON Config]\n' + jsonStr);
        target.textContent = '클립보드에 복사 완료!';
        setTimeout(() => this.renderStatusHudDom(), 1200);
      } else if (action === 'set-min' || action === 'set-max') {
        const jId = target.getAttribute('data-joint-id');
        if (jId) this.captureCurrentAngleAsLimit(jId, action === 'set-min' ? 'min' : 'max');
      }
    });

    document.body.appendChild(el);
    this.statusHudEl = el;
  }

  private renderStatusHudDom() {
    if (!this.statusHudEl) return;
    const appState = useViewerStore.getState().appState;
    const shouldShow = this.statusHudVisible && appState !== 'MENU' && this.JOINT_CONFIG.length > 0 && VIEWER_CONFIG.visuals.status_hud?.enabled !== false;
    this.statusHudEl.style.display = shouldShow ? 'block' : 'none';
    if (!shouldShow) return;

    const focusJoints = ['lower_joint', 'upper_joint', 'arm_frame_joint', 'arm_pipe_joint', 'hand_joint'];
    const rowsHtml = focusJoints
      .map(id => this.jointTelemetry[id])
      .filter(Boolean)
      .map(t => {
        const isPitchControlled = t.id === 'upper_joint' || t.id === 'arm_frame_joint' || t.id === 'hand_joint';
        const baseStr = t.baseLimits ? `[${t.baseLimits[0]}° ~ ${t.baseLimits[1]}°]` : '[제한없음]';
        const statusBadge = t.isColliding
          ? `<span style="color:#ff453a;font-weight:700;">물리접촉 정지 (${t.collidingWith})</span>`
          : (t.isLimitReached ? `<span style="color:#ff9f0a;font-weight:700;">설정각도 도달</span>` : `<span style="color:#30d158;">정상</span>`);

        let pct = 50;
        if (t.baseLimits && t.baseLimits[1] > t.baseLimits[0]) {
          pct = Math.max(0, Math.min(100, ((t.targetDeg - t.baseLimits[0]) / (t.baseLimits[1] - t.baseLimits[0])) * 100));
        }

        return `
          <div style="margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.1);">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="color:${isPitchControlled ? '#7bff47' : '#94a3b8'};">${t.label}</strong>
              ${statusBadge}
            </div>
            <div style="display:flex;justify-content:space-between;margin-top:3px;">
              <span>현재각도: <b style="color:#fff;font-size:13px;">${t.targetDeg.toFixed(1)}°</b></span>
              <span style="color:#38bdf8;">기본제한: ${baseStr}</span>
            </div>
            ${isPitchControlled ? `
              <div style="height:5px;background:#1e293b;border-radius:3px;margin:4px 0;overflow:hidden;">
                <div style="width:${pct.toFixed(1)}%;height:100%;background:${t.isColliding ? '#ff453a' : (t.isLimitReached ? '#ff9f0a' : '#00ad1d')};"></div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#94a3b8;">
                <span>관측피크: [${t.recordedMin.toFixed(0)}°, ${t.recordedMax.toFixed(0)}°]</span>
                <span>
                  <span data-hud-action="set-min" data-joint-id="${t.id}" style="cursor:pointer;color:#cbd5e1;padding:1px 5px;border:1px solid #475569;border-radius:3px;margin-right:3px;">현재각→Min</span>
                  <span data-hud-action="set-max" data-joint-id="${t.id}" style="cursor:pointer;color:#cbd5e1;padding:1px 5px;border:1px solid #475569;border-radius:3px;">현재각→Max</span>
                </span>
              </div>
            ` : ''}
          </div>
        `;
      })
      .join('');

    const bvhEnabled = VIEWER_CONFIG.visuals.collision?.enabled !== false;
    const collisionAlert = this.lastCollisionPair
      ? `<div style="background:rgba(255,59,48,0.22);border:1px solid #ff453a;color:#ff6961;padding:5px 8px;border-radius:4px;margin-bottom:8px;font-weight:700;">
           파츠 접촉으로 멈춤: ${this.lastCollisionPair[0].replace('_joint', '')} ↔ ${this.lastCollisionPair[1].replace('_joint', '')}
         </div>`
      : '';

    this.statusHudEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(0,173,29,0.4);">
        <span style="font-weight:700;color:var(--color-secondary);font-size:13px;">JOINT STATUS &amp; CALIBRATOR</span>
        <span style="color:#94a3b8;font-size:11px;">${this.currentFPS} FPS (F2 숨김)</span>
      </div>
      ${collisionAlert}
      ${rowsHtml}
      <div style="display:flex;gap:6px;margin-top:8px;">
        <div data-hud-action="toggle-bvh" style="flex:1;text-align:center;cursor:pointer;padding:5px 4px;border-radius:4px;background:${bvhEnabled ? 'rgba(0,173,29,0.25)' : 'rgba(100,116,139,0.25)'};border:1px solid ${bvhEnabled ? '#00ad1d' : '#64748b'};color:#fff;font-size:11px;">
          BVH 물리충돌: ${bvhEnabled ? 'ON' : 'OFF'}
        </div>
        <div data-hud-action="toggle-bypass" style="flex:1;text-align:center;cursor:pointer;padding:5px 4px;border-radius:4px;background:${this.isCalibrationBypass ? 'rgba(255,159,10,0.3)' : 'rgba(100,116,139,0.25)'};border:1px solid ${this.isCalibrationBypass ? '#ff9f0a' : '#64748b'};color:#fff;font-size:11px;">
          기본제한 무시: ${this.isCalibrationBypass ? 'ON' : 'OFF'}
        </div>
      </div>
      <div data-hud-action="auto-scan" style="margin-top:6px;text-align:center;cursor:pointer;padding:6px;border-radius:4px;background:#1e3a8a;border:1px solid #3b82f6;color:#fff;font-weight:700;font-size:11.5px;">
        2·3·5축 물리 한계각 1초 자동 스캔 (Auto-Scan)
      </div>
      <div data-hud-action="copy-json" style="margin-top:6px;text-align:center;cursor:pointer;padding:6px;border-radius:4px;background:#00ad1d;color:#052e16;font-weight:700;font-size:11.5px;">
        슬림화된 JSON 설정값 복사 (Copy Slim JSON)
      </div>
    `;
  }
}

export const threeEngine = new ThreeEngine();

declare global { interface Window { viewerController: any; } }