import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getDracoLoader } from './draco-loader';
import { VIEWER_CONFIG } from './config';
import { resolveCssColor } from './color-utils';
import { useViewerStore } from '../store/useViewerStore';

// 1. [떨림 제거 핵심] 1€ Filter (One-Euro Filter)
export class OneEuroFilter1D {
  public minCutoff: number;
  public beta: number;
  public dCutoff: number;
  public xPrev: number | null = null;
  public dxPrev = 0;
  public tPrev: number | null = null;

  constructor(minCutoff = 1.0, beta = 28.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  alpha(cutoff: number, dt: number) {
    const tau = 1.0 / (2.0 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / dt);
  }

  filter(x: number, tSec: number) {
    if (this.tPrev === null || this.xPrev === null) {
      this.xPrev = x;
      this.tPrev = tSec;
      return x;
    }
    const dt = Math.max(1e-4, tSec - this.tPrev);
    this.tPrev = tSec;

    const dx = (x - this.xPrev) / dt;
    const edx = this.dxPrev + this.alpha(this.dCutoff, dt) * (dx - this.dxPrev);
    this.dxPrev = edx;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const a = this.alpha(cutoff, dt);
    const xHat = this.xPrev + a * (x - this.xPrev);
    this.xPrev = xHat;
    return xHat;
  }
}

export class OneEuroFilter3D {
  public fx: OneEuroFilter1D;
  public fy: OneEuroFilter1D;
  public fz: OneEuroFilter1D;

  constructor(minCutoff = 1.0, beta = 28.0, dCutoff = 1.0) {
    // Z축(깊이)은 단안 웹캠 특성상 노이즈가 더 크므로 minCutoff를 더 낮게 설정해 흔들림 억제
    this.fx = new OneEuroFilter1D(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter1D(minCutoff, beta, dCutoff);
    this.fz = new OneEuroFilter1D(minCutoff * 0.65, beta * 0.75, dCutoff);
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }

  filterTo(inVec: THREE.Vector3, tSec: number, outVec: THREE.Vector3) {
    outVec.set(
      this.fx.filter(inVec.x, tSec),
      this.fy.filter(inVec.y, tSec),
      this.fz.filter(inVec.z, tSec)
    );
  }
}

export interface HandJointData {
  root: THREE.Object3D | null;
  bones: Record<string, THREE.Bone>;
  bindPos: Record<string, THREE.Vector3>;
  bindQuat: Record<string, THREE.Quaternion>;
  bindFrameQuat: Record<string, THREE.Quaternion>;
  bindSegLen: Record<string, number>;
  bindPalmLen: number;
  metaRatios: Record<string, number>;
  chiralSign: number;
  pts: THREE.Vector3[];
  euroFilters: OneEuroFilter3D[];
  scaleFilter: OneEuroFilter1D;
  bonesInitialized: boolean;
  ptsInitialized: boolean;
  loaded: boolean;
  materials: THREE.ShaderMaterial[];
}

const FINGER_BONE_CHAINS: Record<string, [string, string, string][]> = {
  thumb: [
    ['thumb-metacarpal', 'thumb-metacarpal', 'thumb-phalanx-proximal'],
    ['thumb-phalanx-proximal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal'],
    ['thumb-phalanx-distal', 'thumb-phalanx-distal', 'thumb-tip'],
    ['thumb-tip', 'thumb-phalanx-distal', 'thumb-tip']
  ],
  index: [
    ['index-finger-metacarpal', 'index-finger-metacarpal', 'index-finger-phalanx-proximal'],
    ['index-finger-phalanx-proximal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate'],
    ['index-finger-phalanx-intermediate', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal'],
    ['index-finger-phalanx-distal', 'index-finger-phalanx-distal', 'index-finger-tip'],
    ['index-finger-tip', 'index-finger-phalanx-distal', 'index-finger-tip']
  ],
  middle: [
    ['middle-finger-metacarpal', 'middle-finger-metacarpal', 'middle-finger-phalanx-proximal'],
    ['middle-finger-phalanx-proximal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate'],
    ['middle-finger-phalanx-intermediate', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal'],
    ['middle-finger-phalanx-distal', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
    ['middle-finger-tip', 'middle-finger-phalanx-distal', 'middle-finger-tip']
  ],
  ring: [
    ['ring-finger-metacarpal', 'ring-finger-metacarpal', 'ring-finger-phalanx-proximal'],
    ['ring-finger-phalanx-proximal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate'],
    ['ring-finger-phalanx-intermediate', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal'],
    ['ring-finger-phalanx-distal', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
    ['ring-finger-tip', 'ring-finger-phalanx-distal', 'ring-finger-tip']
  ],
  pinky: [
    ['pinky-finger-metacarpal', 'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal'],
    ['pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate'],
    ['pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal'],
    ['pinky-finger-phalanx-distal', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'],
    ['pinky-finger-tip', 'pinky-finger-phalanx-distal', 'pinky-finger-tip']
  ]
};

const BONE_RADIUS_RATIOS: Record<string, number> = {
  'thumb-metacarpal': 0.115,
  'thumb-phalanx-proximal': 0.095,
  'thumb-phalanx-distal': 0.082,
  'index-finger-phalanx-proximal': 0.085,
  'index-finger-phalanx-intermediate': 0.074,
  'index-finger-phalanx-distal': 0.066,
  'middle-finger-phalanx-proximal': 0.088,
  'middle-finger-phalanx-intermediate': 0.076,
  'middle-finger-phalanx-distal': 0.068,
  'ring-finger-phalanx-proximal': 0.082,
  'ring-finger-phalanx-intermediate': 0.072,
  'ring-finger-phalanx-distal': 0.063,
  'pinky-finger-phalanx-proximal': 0.074,
  'pinky-finger-phalanx-intermediate': 0.064,
  'pinky-finger-phalanx-distal': 0.056
};

const FINGER_SPECS = [
  { name: 'index',  kor: '검지', prefix: 'index-finger',  knuckle: 5,  pip: 6,  dip: 7,  tip: 8,  opposeWeight: 0.05 },
  { name: 'middle', kor: '중지', prefix: 'middle-finger', knuckle: 9,  pip: 10, dip: 11, tip: 12, opposeWeight: 0.12 },
  { name: 'ring',   kor: '약지', prefix: 'ring-finger',   knuckle: 13, pip: 14, dip: 15, tip: 16, opposeWeight: 0.28 },
  { name: 'pinky',  kor: '소지', prefix: 'pinky-finger',  knuckle: 17, pip: 18, dip: 19, tip: 20, opposeWeight: 0.42 }
];

// 2. 폴리곤 UV 경계선 각짐 제거 (Normal Welding) + 손목 그라데이션 어트리뷰트(aWristFade) 생성
function prepareSmoothGeometryAndWristFade(geometry: THREE.BufferGeometry, bp: Record<string, THREE.Vector3>) {
  geometry.computeVertexNormals();
  const posAttr = geometry.attributes.position;
  const normAttr = geometry.attributes.normal;
  if (!posAttr || !normAttr) return;

  const spatialMap = new Map<string, THREE.Vector3>();

  for (let i = 0; i < posAttr.count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 1e4)}_${Math.round(posAttr.getY(i) * 1e4)}_${Math.round(posAttr.getZ(i) * 1e4)}`;
    let sumNorm = spatialMap.get(key);
    if (!sumNorm) {
      sumNorm = new THREE.Vector3();
      spatialMap.set(key, sumNorm);
    }
    sumNorm.x += normAttr.getX(i);
    sumNorm.y += normAttr.getY(i);
    sumNorm.z += normAttr.getZ(i);
  }

  for (const sumNorm of spatialMap.values()) {
    sumNorm.normalize();
  }

  for (let i = 0; i < posAttr.count; i++) {
    const key = `${Math.round(posAttr.getX(i) * 1e4)}_${Math.round(posAttr.getY(i) * 1e4)}_${Math.round(posAttr.getZ(i) * 1e4)}`;
    const smoothN = spatialMap.get(key);
    if (smoothN) {
      normAttr.setXYZ(i, smoothN.x, smoothN.y, smoothN.z);
    }
  }
  normAttr.needsUpdate = true;

  // [손목 그라데이션 알파 계산]
  const wristPos = bp['wrist'] || new THREE.Vector3();
  const knucklePos = bp['middle-finger-phalanx-proximal'] || new THREE.Vector3(0, 0, -0.08);
  const palmAxis = new THREE.Vector3().subVectors(knucklePos, wristPos);
  const palmLen = Math.max(0.04, palmAxis.length());
  palmAxis.normalize();

  const projections = new Float32Array(posAttr.count);
  let sMin = Infinity;
  const tmpV = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    tmpV.fromBufferAttribute(posAttr, i).sub(wristPos);
    const s = tmpV.dot(palmAxis);
    projections[i] = s;
    if (s < sMin) sMin = s;
  }

  // sMin(손목 끝 절단면: opacity 0%) -> fadeEnd(손바닥 아랫부분 끝: opacity 100%)
  // 절단면(sMin)보다 앞선 지점(14%)부터 0%로 시작하여 모델 절단면 완전 은폐
  const fadeStart = sMin + palmLen * 0.14;
  const fadeEnd = sMin + palmLen * 0.65;
  const fadeSpan = Math.max(1e-5, fadeEnd - fadeStart);

  const wristFadeArray = new Float32Array(posAttr.count);
  for (let i = 0; i < posAttr.count; i++) {
    const t = THREE.MathUtils.clamp((projections[i] - fadeStart) / fadeSpan, 0.0, 1.0);
    // 부드러운 S-Curve(Smoothstep) 그라데이션 적용
    wristFadeArray[i] = t * t * (3.0 - 2.0 * t);
  }

  geometry.setAttribute('aWristFade', new THREE.BufferAttribute(wristFadeArray, 1));
}

// 3. 깊이 패스(Pass 1) & 프레넬 홀로그램 패스(Pass 2) 셰이더 생성
function createDepthPrepassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: `
      attribute float aWristFade;
      varying float vWristFade;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        vWristFade = aWristFade;
        #include <skinbase_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      varying float vWristFade;
      void main() {
        // 완전히 투명해진 손목 끝부분이 뒤쪽 손가락을 가리지 않도록 깊이 기록 제외
        if (vWristFade < 0.05) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      }
    `,
    colorWrite: false,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
}

function createFresnelSkinMaterial(config: any): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCoreColor: { value: new THREE.Color(resolveCssColor(config.coreColor, '#37c400')) },
      uRimColor: { value: new THREE.Color(resolveCssColor(config.rimColor, '#7bff47')) },
      uFresnelPower: { value: config.fresnelPower ?? 0.8 },
      uCoreAlpha: { value: config.coreAlpha ?? 0.0 },
      uRimAlpha: { value: config.rimAlpha ?? 1.0 }
    },
    vertexShader: `
      attribute float aWristFade;
      varying float vWristFade;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        vWristFade = aWristFade;
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        vNormal = normalize(transformedNormal);

        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        vViewDir = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      uniform float uFresnelPower;
      uniform float uCoreAlpha;
      uniform float uRimAlpha;
      varying float vWristFade;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        if (vWristFade <= 0.02) discard;

        vec3 N = normalize(vNormal);
        vec3 V = normalize(vViewDir);

        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, uFresnelPower);
        float rimFactor = smoothstep(0.0, 1.0, fresnel);

        vec3 finalColor = mix(uCoreColor, uRimColor * 1.25, rimFactor);
        // 손바닥 끝(100%) -> 손목 끝(0%) 그라데이션 투명도(vWristFade) 곱연산
        float finalAlpha = mix(uCoreAlpha, uRimAlpha, rimFactor) * vWristFade;

        gl_FragColor = vec4(finalColor, finalAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    side: THREE.FrontSide
  });
}

// 4. 두 3D 선분(캡슐 중심축) 간의 최단 거리 점 계산
function closestPointsBetweenSegments(
  p1: THREE.Vector3, q1: THREE.Vector3,
  p2: THREE.Vector3, q2: THREE.Vector3,
  outPt1: THREE.Vector3, outPt2: THREE.Vector3
) {
  const d1 = new THREE.Vector3().subVectors(q1, p1);
  const d2 = new THREE.Vector3().subVectors(q2, p2);
  const r = new THREE.Vector3().subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);

  let s = 0, t = 0;
  if (a <= 1e-8 && e <= 1e-8) {
    outPt1.copy(p1);
    outPt2.copy(p2);
    return { s: 0, t: 0, dist: outPt1.distanceTo(outPt2) };
  }
  if (a <= 1e-8) {
    s = 0;
    t = THREE.MathUtils.clamp(f / e, 0, 1);
  } else {
    const c = d1.dot(r);
    if (e <= 1e-8) {
      t = 0;
      s = THREE.MathUtils.clamp(-c / a, 0, 1);
    } else {
      const b = d1.dot(d2);
      const denom = a * e - b * b;
      if (denom !== 0) {
        s = THREE.MathUtils.clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }
  outPt1.copy(p1).addScaledVector(d1, s);
  outPt2.copy(p2).addScaledVector(d2, t);
  return { s, t, dist: outPt1.distanceTo(outPt2) };
}

// 5. 3-Joint 손가락 체인 FABRIK 역운동학 솔버
function solveChainFABRIK(
  jointKeys: string[],
  segLens: number[],
  targetEndPos: THREE.Vector3,
  posMap: Record<string, THREE.Vector3>,
  blendWeight: number
) {
  const n = jointKeys.length;
  const p = jointKeys.map((k) => posMap[k].clone());
  const rootPos = p[0].clone();
  const goal = new THREE.Vector3().lerpVectors(p[n - 1], targetEndPos, blendWeight);

  const dir = new THREE.Vector3();
  for (let iter = 0; iter < 3; iter++) {
    p[n - 1].copy(goal);
    for (let i = n - 2; i >= 0; i--) {
      dir.subVectors(p[i], p[i + 1]);
      if (dir.lengthSq() < 1e-8) dir.set(0, 1, 0);
      else dir.normalize();
      p[i].copy(p[i + 1]).addScaledVector(dir, segLens[i]);
    }
    p[0].copy(rootPos);
    for (let i = 0; i < n - 1; i++) {
      dir.subVectors(p[i + 1], p[i]);
      if (dir.lengthSq() < 1e-8) dir.set(0, 1, 0);
      else dir.normalize();
      p[i + 1].copy(p[i]).addScaledVector(dir, segLens[i]);
    }
  }

  for (let i = 1; i < n; i++) {
    posMap[jointKeys[i]].copy(p[i]);
  }
}

export class HandEngine {
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private gltfLoader = new GLTFLoader().setDRACOLoader(getDracoLoader());

  // 시점 상태 (true: 거울 모드, false: Y축 180도 회전된 1인칭 시점)
  public isMirror = true;
  // 사용자가 'P' 키로 명시적으로 변경한 시점 상태 (null이면 설정 파일 기본값 사용)
  public userPerspectiveOverride: boolean | null = null;

  public glbHands: Record<'Left' | 'Right', HandJointData> = {
    Left: this.createHandState(1),
    Right: this.createHandState(-1)
  };

  private _rawPts = Array.from({ length: 21 }, () => new THREE.Vector3());
  private _zAxis = new THREE.Vector3();
  private _yAxis = new THREE.Vector3();
  private _xAxis = new THREE.Vector3();
  private _rotMat = new THREE.Matrix4();
  private _swingQuat = new THREE.Quaternion();
  private _inwardOrtho = new THREE.Vector3();

  private liveJointPos: Record<string, THREE.Vector3> = {};
  private liveFrameQuat: Record<string, THREE.Quaternion> = {};
  private deltaQuat = new THREE.Quaternion();
  private targetWorldQuat = new THREE.Quaternion();
  private targetWorldMat = new THREE.Matrix4();
  private invParentMat = new THREE.Matrix4();
  private localMat = new THREE.Matrix4();
  private scaleVec = new THREE.Vector3();
  private _decompPos = new THREE.Vector3();
  private _decompQuat = new THREE.Quaternion();
  private _decompScale = new THREE.Vector3();

  public isLoaded = false;
  private loadedCount = 0;
  private keydownBound = false;

  private createHandState(chiralSign: number): HandJointData {
    return {
      root: null,
      bones: {},
      bindPos: {},
      bindQuat: {},
      bindFrameQuat: {},
      bindSegLen: {},
      bindPalmLen: 0.085,
      metaRatios: {},
      chiralSign,
      pts: Array.from({ length: 21 }, () => new THREE.Vector3()),
      euroFilters: Array.from({ length: 21 }, () => new OneEuroFilter3D(0.95, 26.0, 1.0)),
      scaleFilter: new OneEuroFilter1D(0.45, 4.0, 1.0),
      bonesInitialized: false,
      ptsInitialized: false,
      loaded: false,
      materials: []
    };
  }

  init(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;

    // 시점 설정 반영: 사용자가 이미 오버라이드한 경우 해당 값 유지, 아닐 때만 초깃값 적용
    const store = useViewerStore.getState();
    if (store.isPerspectiveOverridden || this.userPerspectiveOverride !== null) {
      const activePerspective = this.userPerspectiveOverride !== null ? this.userPerspectiveOverride : store.isPerspective;
      this.isMirror = !activePerspective;
      this.userPerspectiveOverride = activePerspective;
    } else {
      const style = VIEWER_CONFIG.visuals?.holo_hand || {};
      const pVal: any = style.perspective;
      const initialPerspective = (pVal === true || pVal === 'on' || pVal === 'true');
      this.isMirror = !initialPerspective;
      store.setPerspective(initialPerspective, false);
    }

    if (!this.keydownBound && typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
      this.keydownBound = true;
    }

    this.loadAssets();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'KeyP' || e.key === 'p' || e.key === 'P' || e.key === 'ㅔ' || e.key === 'ㅖ') {
      this.togglePerspective();
    }
  };

  public togglePerspective() {
    this.isMirror = !this.isMirror;
    const currentPerspective = !this.isMirror;
    this.userPerspectiveOverride = currentPerspective;
    useViewerStore.getState().setPerspective(currentPerspective, true);
    this.resetFilterState();
    console.log(`[HandEngine] 시점 모드 전환: ${this.isMirror ? '거울 모드 (Mirror)' : '1인칭 시점 (Perspective)'}`);
  }

  public setPerspective(enabled: boolean, isUserOverride = true) {
    if (this.userPerspectiveOverride !== null && !isUserOverride) {
      return;
    }
    this.isMirror = !enabled;
    if (isUserOverride) {
      this.userPerspectiveOverride = enabled;
    }
    useViewerStore.getState().setPerspective(enabled, isUserOverride);
    this.resetFilterState();
  }

  private resetFilterState() {
    (['Left', 'Right'] as const).forEach(side => {
      this.glbHands[side].ptsInitialized = false;
      this.glbHands[side].bonesInitialized = false;
    });
  }

  updateHoloStyle(config?: any) {
    const style = config || VIEWER_CONFIG.visuals?.holo_hand || {};
    const coreColor = new THREE.Color(resolveCssColor(style.coreColor, '#37c400'));
    const rimColor = new THREE.Color(resolveCssColor(style.rimColor, '#7bff47'));
    const fresnelPower = style.fresnelPower ?? 0.8;
    const coreAlpha = style.coreAlpha ?? 0.0;
    const rimAlpha = style.rimAlpha ?? 1.0;

    // 사용자가 'P' 키로 변경한 적이 없는 경우에만 설정 파일(DOOSAN_catalog.json)의 기본값 적용
    const store = useViewerStore.getState();
    if (!store.isPerspectiveOverridden && this.userPerspectiveOverride === null && style.perspective !== undefined) {
      const pVal: any = style.perspective;
      const isPerspective = (pVal === true || pVal === 'on' || pVal === 'true');
      this.isMirror = !isPerspective;
      store.setPerspective(isPerspective, false);
      this.resetFilterState();
    }

    (['Left', 'Right'] as const).forEach(side => {
      this.glbHands[side].materials.forEach(mat => {
        if (mat.uniforms) {
          mat.uniforms.uCoreColor.value = coreColor;
          mat.uniforms.uRimColor.value = rimColor;
          mat.uniforms.uFresnelPower.value = fresnelPower;
          mat.uniforms.uCoreAlpha.value = coreAlpha;
          mat.uniforms.uRimAlpha.value = rimAlpha;
        }
      });
    });
  }

  loadAssets() {
    this.loadedCount = 0;
    // WebXR Hand 규격: Left: hand_left.glb, Right: hand_right.glb
    this.loadGlbHand('Left', 'hand_left.glb');
    this.loadGlbHand('Right', 'hand_right.glb');
  }

  private loadGlbHand(side: 'Left' | 'Right', filename: string) {
    const url = VIEWER_CONFIG.modelPath + filename;
    this.gltfLoader.load(
      url,
      (gltf) => {
        const model = gltf.scene;
        const handData = this.glbHands[side];
        const style = VIEWER_CONFIG.visuals?.holo_hand || {};

        const depthMat = createDepthPrepassMaterial();
        const fresnelMat = createFresnelSkinMaterial(style);
        handData.materials.push(fresnelMat);

        let skinnedMesh: THREE.SkinnedMesh | null = null;
        model.traverse((child: any) => {
          child.frustumCulled = false;
          if (child.isSkinnedMesh) {
            skinnedMesh = child;
          }
          if (child.isBone) {
            handData.bones[child.name] = child;
          }
        });

        const sMesh = skinnedMesh as THREE.SkinnedMesh | null;
        if (sMesh && sMesh.skeleton) {
          const skel = sMesh.skeleton;
          skel.bones.forEach((bone, idx) => {
            const bindMat = new THREE.Matrix4().copy(skel.boneInverses[idx]).invert();
            const p = new THREE.Vector3();
            const q = new THREE.Quaternion();
            const s = new THREE.Vector3();
            bindMat.decompose(p, q, s);
            handData.bindPos[bone.name] = p;
            handData.bindQuat[bone.name] = q;
          });

          const bp = handData.bindPos;

          // 정점 법선 스무딩 및 손목 그라데이션 어트리뷰트(aWristFade) 주입
          prepareSmoothGeometryAndWristFade(sMesh.geometry, bp);

          const count = sMesh.geometry.index
            ? sMesh.geometry.index.count
            : sMesh.geometry.attributes.position.count;
          sMesh.geometry.clearGroups();
          sMesh.geometry.addGroup(0, count, 0);
          sMesh.geometry.addGroup(0, count, 1);
          sMesh.material = [depthMat, fresnelMat];

          if (bp['wrist'] && bp['middle-finger-phalanx-proximal']) {
            handData.bindPalmLen = bp['wrist'].distanceTo(bp['middle-finger-phalanx-proximal']);
          }

          const fingers = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
          for (const f of fingers) {
            if (bp['wrist'] && bp[`${f}-metacarpal`] && bp[`${f}-phalanx-proximal`]) {
              const dMeta = bp['wrist'].distanceTo(bp[`${f}-metacarpal`]);
              const dProx = bp['wrist'].distanceTo(bp[`${f}-phalanx-proximal`]);
              handData.metaRatios[f] = dProx > 0 ? dMeta / dProx : 0.28;
            }
          }

          if (bp['wrist'] && bp['middle-finger-phalanx-proximal'] && bp['pinky-finger-phalanx-proximal'] && bp['index-finger-phalanx-proximal']) {
            const vForward = new THREE.Vector3().subVectors(bp['middle-finger-phalanx-proximal'], bp['wrist']);
            const vAcross = new THREE.Vector3().subVectors(bp['pinky-finger-phalanx-proximal'], bp['index-finger-phalanx-proximal']);
            const bindNormal = new THREE.Vector3()
              .crossVectors(vForward, vAcross)
              .multiplyScalar(handData.chiralSign)
              .normalize();

            const wristDir = vForward.clone().normalize();
            const wristHingeX = new THREE.Vector3().crossVectors(bindNormal, wristDir).normalize();
            const wristFQ = new THREE.Quaternion();
            this.makeHingeQuat(wristDir, wristHingeX, wristFQ);
            handData.bindFrameQuat['wrist'] = wristFQ;

            const prevDir = new THREE.Vector3();
            const currDir = new THREE.Vector3();
            const currHingeX = new THREE.Vector3();

            Object.values(FINGER_BONE_CHAINS).forEach((chain) => {
              for (let k = 0; k < chain.length; k++) {
                const [boneName, startKey, endKey] = chain[k];
                if (!bp[endKey] || !bp[startKey]) continue;
                const segVec = new THREE.Vector3().subVectors(bp[endKey], bp[startKey]);
                handData.bindSegLen[boneName] = segVec.length();
                currDir.copy(segVec).normalize();

                if (k === 0) {
                  currHingeX.crossVectors(bindNormal, currDir).normalize();
                } else {
                  this.transportHingeAxis(prevDir, currDir, currHingeX, currHingeX);
                }

                const fq = new THREE.Quaternion();
                this.makeHingeQuat(currDir, currHingeX, fq);
                handData.bindFrameQuat[boneName] = fq;
                prevDir.copy(currDir);
              }
            });
          }
        }

        model.visible = false;
        if (this.scene) this.scene.add(model);
        handData.root = model;
        handData.loaded = true;

        this.loadedCount++;
        if (this.loadedCount >= 2) {
          this.isLoaded = true;
          console.log('[HandEngine] 3D 홀로그램 핸드 (Holo Green) 로드 완료');
        }
      },
      undefined,
      (err) => {
        console.error(`[HandEngine] ${side} 핸드 로드 실패 (${url}):`, err);
      }
    );
  }

  private computeHybridLandmarks(lm: any[], wlm: any[] | null, handObj: HandJointData, nowSec: number, vWidth = 1280, vHeight = 720) {
    if (!this.camera) return;
    const outPts = handObj.pts;
    const vAspect = vWidth / vHeight;
    const wAspect = window.innerWidth / window.innerHeight;
    const fovRad = (this.camera.fov * Math.PI) / 180;
    const frustumH = 2 * Math.tan(fovRad / 2) * this.camera.position.z;
    const frustumW = frustumH * wAspect;

    let scaleX: number, scaleY: number;
    if (wAspect > vAspect) {
      scaleX = frustumW;
      scaleY = frustumW / vAspect;
    } else {
      scaleY = frustumH;
      scaleX = frustumH * vAspect;
    }

    let metricScale = scaleX;
    if (wlm && wlm.length === 21) {
      const calcAxisScale = (a: number, b: number) => {
        const s2D = Math.hypot((lm[b].x - lm[a].x) * scaleX, (lm[b].y - lm[a].y) * scaleY);
        const m3D = Math.max(0.035, Math.hypot(wlm[b].x - wlm[a].x, wlm[b].y - wlm[a].y, wlm[b].z - wlm[a].z));
        return s2D / m3D;
      };
      metricScale = Math.max(0.25, calcAxisScale(0, 9), calcAxisScale(5, 17));
    }

    const zSign = this.isMirror ? -1 : 1;
    const wristZ = zSign * lm[0].z * scaleX;

    for (let i = 0; i < 21; i++) {
      const x = (0.5 - lm[i].x) * scaleX;
      const y = (0.5 - lm[i].y) * scaleY;
      let z: number;
      if (wlm && wlm[i]) {
        const relMetricZ = zSign * (wlm[i].z - wlm[0].z) * metricScale;
        const relScreenZ = zSign * (lm[i].z - lm[0].z) * scaleX;
        z = wristZ + (relMetricZ * 0.75 + relScreenZ * 0.25);
      } else {
        z = zSign * lm[i].z * scaleX;
      }
      this._rawPts[i].set(x, y, z);
    }

    const palmRef = Math.max(0.05, this._rawPts[0].distanceTo(this._rawPts[9]), this._rawPts[5].distanceTo(this._rawPts[17]) * 1.15);
    const tipClusters = [
      [8, 7, 6],
      [12, 11, 10],
      [16, 15, 14],
      [20, 19, 18]
    ];

    let bestAlignWeight = 0;
    let targetThumbZ = this._rawPts[4].z;

    for (const [tipIdx, dipIdx, pipIdx] of tipClusters) {
      const dXY = Math.hypot(this._rawPts[4].x - this._rawPts[tipIdx].x, this._rawPts[4].y - this._rawPts[tipIdx].y);
      const normXY = dXY / palmRef;
      if (normXY < 0.42) {
        const w = THREE.MathUtils.smoothstep(0.42, 0.12, normXY);
        const midZ = (this._rawPts[4].z + this._rawPts[tipIdx].z) * 0.5;
        const zDiffFinger = midZ - this._rawPts[tipIdx].z;

        this._rawPts[tipIdx].z += zDiffFinger * w * 0.90;
        this._rawPts[dipIdx].z += zDiffFinger * w * 0.60;
        this._rawPts[pipIdx].z += zDiffFinger * w * 0.30;

        if (w > bestAlignWeight) {
          bestAlignWeight = w;
          targetThumbZ = midZ;
        }
      }
    }

    if (bestAlignWeight > 0) {
      const zDiffThumb = targetThumbZ - this._rawPts[4].z;
      this._rawPts[4].z += zDiffThumb * bestAlignWeight * 0.90;
      this._rawPts[3].z += zDiffThumb * bestAlignWeight * 0.60;
      this._rawPts[2].z += zDiffThumb * bestAlignWeight * 0.30;
    }

    // 1€ Filter 적용
    if (!handObj.ptsInitialized) {
      for (let i = 0; i < 21; i++) {
        handObj.euroFilters[i].reset();
        handObj.euroFilters[i].filterTo(this._rawPts[i], nowSec, outPts[i]);
      }
      handObj.scaleFilter.reset();
      handObj.ptsInitialized = true;
    } else {
      for (let i = 0; i < 21; i++) {
        handObj.euroFilters[i].filterTo(this._rawPts[i], nowSec, outPts[i]);
      }
    }
  }

  private makeHingeQuat(dir: THREE.Vector3, hingeX: THREE.Vector3, outQuat: THREE.Quaternion) {
    this._zAxis.copy(dir).normalize();
    this._yAxis.crossVectors(this._zAxis, hingeX);
    if (this._yAxis.lengthSq() < 1e-6) {
      this._yAxis.set(0, 1, 0);
    } else {
      this._yAxis.normalize();
    }
    this._xAxis.crossVectors(this._yAxis, this._zAxis).normalize();
    this._rotMat.makeBasis(this._xAxis, this._yAxis, this._zAxis);
    outQuat.setFromRotationMatrix(this._rotMat);
  }

  private transportHingeAxis(prevDir: THREE.Vector3, currDir: THREE.Vector3, prevHingeX: THREE.Vector3, outHingeX: THREE.Vector3) {
    if (prevDir.dot(currDir) < -0.95) {
      outHingeX.copy(prevHingeX);
      return;
    }
    this._swingQuat.setFromUnitVectors(prevDir, currDir);
    outHingeX.copy(prevHingeX).applyQuaternion(this._swingQuat).normalize();
  }

  private applyBoneTransform(h: HandJointData, boneName: string, isFirstFrame: boolean) {
    const bone = h.bones[boneName];
    const bindQ = h.bindQuat[boneName];
    const bindFQ = h.bindFrameQuat[boneName];
    const liveFQ = this.liveFrameQuat[boneName];
    const pos = this.liveJointPos[boneName];
    if (!bone || !bindQ || !bindFQ || !liveFQ || !pos) return;

    this.deltaQuat.copy(bindFQ).invert();
    this.deltaQuat.premultiply(liveFQ);
    this.targetWorldQuat.multiplyQuaternions(this.deltaQuat, bindQ);

    this.targetWorldMat.compose(pos, this.targetWorldQuat, this.scaleVec);

    if (bone.parent) {
      bone.parent.updateWorldMatrix(true, false);
      this.invParentMat.copy(bone.parent.matrixWorld).invert();
      this.localMat.multiplyMatrices(this.invParentMat, this.targetWorldMat);
      this.localMat.decompose(this._decompPos, this._decompQuat, this._decompScale);

      // 본 로컬 변환 구면 선형 보간 (Slerp 0.65)
      if (isFirstFrame) {
        bone.position.copy(this._decompPos);
        bone.quaternion.copy(this._decompQuat);
        bone.scale.copy(this._decompScale);
      } else {
        bone.position.lerp(this._decompPos, 0.65);
        bone.quaternion.slerp(this._decompQuat, 0.65);
        bone.scale.lerp(this._decompScale, 0.65);
      }
      bone.updateMatrixWorld(true);
    }
  }

  private updateGlbHand(side: 'Left' | 'Right', pts: THREE.Vector3[], nowSec: number) {
    const h = this.glbHands[side];
    if (!h.loaded) return;

    const style = VIEWER_CONFIG.visuals?.holo_hand || {};
    const CONTACT_TIGHTNESS = style.contactTightness ?? 0.75;
    const PINCH_SNAP_RADIUS_RATIO = style.pinchSnapRadiusRatio ?? 0.20;

    const isFirstFrame = !h.bonesInitialized;

    // 스케일 계산 및 1€ 필터 스무딩
    const palmLenVert = pts[0].distanceTo(pts[9]);
    const palmLenHoriz = pts[5].distanceTo(pts[17]) * 1.15;
    const rawPalmLen = Math.max(0.05, Math.hypot(palmLenVert, palmLenHoriz) * 0.72);
    const livePalmLen = h.scaleFilter.filter(rawPalmLen, nowSec);
    const scaleFactor = livePalmLen / h.bindPalmLen;
    this.scaleVec.set(scaleFactor, scaleFactor, scaleFactor);

    const vForward = new THREE.Vector3().subVectors(pts[9], pts[0]);
    const vAcross = new THREE.Vector3().subVectors(pts[17], pts[5]);
    const liveNormal = new THREE.Vector3()
      .crossVectors(vForward, vAcross)
      .multiplyScalar(h.chiralSign)
      .normalize();

    // [단계 A] 초기 해부학적 FK 관절 위치 계산
    this.liveJointPos['wrist'] = pts[0].clone();
    const wristDir = vForward.clone().normalize();
    const wristHingeX = new THREE.Vector3().crossVectors(liveNormal, wristDir).normalize();
    this.liveFrameQuat['wrist'] = this.liveFrameQuat['wrist'] || new THREE.Quaternion();
    this.makeHingeQuat(wristDir, wristHingeX, this.liveFrameQuat['wrist']);

    const prevDir = new THREE.Vector3();
    const currDir = new THREE.Vector3();
    const currHingeX = new THREE.Vector3();

    // (1) 엄지 초기 FK 위치
    const thumbChain = FINGER_BONE_CHAINS.thumb;
    const thumbLm = [1, 2, 3, 4];
    this.liveJointPos['thumb-metacarpal'] = pts[1].clone();
    for (let k = 0; k < 3; k++) {
      const [boneName, startKey, endKey] = thumbChain[k];
      currDir.subVectors(pts[thumbLm[k + 1]], pts[thumbLm[k]]).normalize();
      const segLen = (h.bindSegLen[boneName] || 0.025) * scaleFactor;
      this.liveJointPos[endKey] = this.liveJointPos[startKey].clone().addScaledVector(currDir, segLen);
    }

    // (2) 네 손가락 초기 FK 위치
    for (const spec of FINGER_SPECS) {
      const fPrefix = spec.prefix;
      const chain = FINGER_BONE_CHAINS[spec.name];
      const ratio = h.metaRatios[fPrefix] || 0.28;

      const rawTipDist = pts[4].distanceTo(pts[spec.tip]);
      const pinchProx = THREE.MathUtils.smoothstep(PINCH_SNAP_RADIUS_RATIO * 1.25 * livePalmLen, 0.10 * livePalmLen, rawTipDist);

      this.liveJointPos[`${fPrefix}-metacarpal`] = new THREE.Vector3().lerpVectors(pts[0], pts[spec.knuckle], ratio);
      const knucklePos = pts[spec.knuckle].clone();
      if (pinchProx > 0 && spec.opposeWeight > 0) {
        knucklePos.lerp(pts[2], pinchProx * spec.opposeWeight * 0.22);
      }
      this.liveJointPos[`${fPrefix}-phalanx-proximal`] = knucklePos;

      currDir.subVectors(this.liveJointPos[`${fPrefix}-phalanx-proximal`], this.liveJointPos[`${fPrefix}-metacarpal`]).normalize();
      currHingeX.crossVectors(liveNormal, currDir).normalize();
      prevDir.copy(currDir);

      const tipToWristDist = pts[spec.tip].distanceTo(pts[0]);
      const pipToWristDist = Math.max(1e-4, pts[spec.pip].distanceTo(pts[0]));
      const segSumLen = Math.max(
        1e-4,
        pts[spec.knuckle].distanceTo(pts[spec.pip]) +
        pts[spec.pip].distanceTo(pts[spec.dip]) +
        pts[spec.dip].distanceTo(pts[spec.tip])
      );
      const chordLen = pts[spec.knuckle].distanceTo(pts[spec.tip]);

      const curlWeight = THREE.MathUtils.smoothstep(1.14, 0.96, tipToWristDist / pipToWristDist);
      const bendWeight = Math.max(curlWeight, THREE.MathUtils.smoothstep(0.90, 0.78, chordLen / segSumLen));

      const lmIndices = [null, spec.knuckle, spec.pip, spec.dip, spec.tip];
      for (let k = 1; k <= 3; k++) {
        const [boneName, startKey, endKey] = chain[k];
        currDir.subVectors(pts[lmIndices[k + 1] as number], pts[lmIndices[k] as number]).normalize();
        this._inwardOrtho.crossVectors(currHingeX, prevDir).normalize();

        if (k >= 2) {
          const latDamp = THREE.MathUtils.lerp(0.88, 0.45, pinchProx);
          const lateralNoise = currDir.dot(currHingeX);
          currDir.addScaledVector(currHingeX, -latDamp * lateralNoise).normalize();

          const inwardComp = currDir.dot(this._inwardOrtho);
          if (inwardComp < 0) {
            const reflectStrength = THREE.MathUtils.lerp(1.0, 2.0, bendWeight);
            currDir.addScaledVector(this._inwardOrtho, -reflectStrength * inwardComp).normalize();
          } else if (curlWeight > 0.05 && inwardComp < 0.20) {
            currDir.addScaledVector(this._inwardOrtho, (0.20 - inwardComp) * curlWeight).normalize();
          }

          if (prevDir.dot(currDir) < -0.35) {
            currDir.copy(prevDir).multiplyScalar(-0.35).addScaledVector(this._inwardOrtho, 0.936).normalize();
          }
        } else if (k === 1) {
          const inwardComp = currDir.dot(this._inwardOrtho);
          if (inwardComp < 0) {
            const reflectStrength = THREE.MathUtils.lerp(0.9, 2.0, bendWeight);
            currDir.addScaledVector(this._inwardOrtho, -reflectStrength * inwardComp).normalize();
          }
        }

        this.transportHingeAxis(prevDir, currDir, currHingeX, currHingeX);
        const segLen = (h.bindSegLen[boneName] || 0.022) * scaleFactor;
        this.liveJointPos[endKey] = this.liveJointPos[startKey].clone().addScaledVector(currDir, segLen);
        prevDir.copy(currDir);
      }
    }

    // [단계 B: 엄지-손가락 자석 핀치 접촉 IK]
    const rThumbTip = BONE_RADIUS_RATIOS['thumb-phalanx-distal'] * livePalmLen * CONTACT_TIGHTNESS;
    const thumbKeys = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'];
    const thumbBaseLens = [
      (h.bindSegLen['thumb-metacarpal'] || 0.03) * scaleFactor,
      (h.bindSegLen['thumb-phalanx-proximal'] || 0.025) * scaleFactor,
      (h.bindSegLen['thumb-phalanx-distal'] || 0.022) * scaleFactor
    ];

    const thumbTargetAccum = new THREE.Vector3();
    let thumbWeightSum = 0;

    for (const spec of FINGER_SPECS) {
      const fPrefix = spec.prefix;
      const rFingerTip = BONE_RADIUS_RATIOS[`${fPrefix}-phalanx-distal`] * livePalmLen * CONTACT_TIGHTNESS;
      const desiredPadDist = rThumbTip + rFingerTip;

      const uThumb = new THREE.Vector3().subVectors(this.liveJointPos['thumb-tip'], this.liveJointPos['thumb-phalanx-distal']).normalize();
      const uFinger = new THREE.Vector3().subVectors(this.liveJointPos[`${fPrefix}-tip`], this.liveJointPos[`${fPrefix}-phalanx-distal`]).normalize();

      const padThumb = this.liveJointPos['thumb-tip'].clone().addScaledVector(uThumb, -rThumbTip * 0.85);
      const padFinger = this.liveJointPos[`${fPrefix}-tip`].clone().addScaledVector(uFinger, -rFingerTip * 0.85);

      const rawDist = pts[4].distanceTo(pts[spec.tip]);
      const fkPadDist = padThumb.distanceTo(padFinger);
      const snapRange = PINCH_SNAP_RADIUS_RATIO * livePalmLen;

      if (rawDist < snapRange || fkPadDist < desiredPadDist * 1.45) {
        const wRaw = THREE.MathUtils.smoothstep(snapRange, desiredPadDist * 0.85, rawDist);
        const wFk = THREE.MathUtils.smoothstep(desiredPadDist * 1.45, desiredPadDist * 0.95, fkPadDist);
        const pinchWeight = Math.max(wRaw, wFk);

        if (pinchWeight > 0.05) {
          const midPt = new THREE.Vector3().addVectors(padThumb, padFinger).multiplyScalar(0.5);
          const contactNormal = new THREE.Vector3().subVectors(padFinger, padThumb);
          if (contactNormal.lengthSq() < 1e-8) {
            contactNormal.subVectors(pts[spec.tip], pts[4]);
          }
          contactNormal.normalize();

          const goalPadThumb = midPt.clone().addScaledVector(contactNormal, -desiredPadDist * 0.5);
          const goalPadFinger = midPt.clone().addScaledVector(contactNormal, +desiredPadDist * 0.5);

          const goalTipThumb = goalPadThumb.addScaledVector(uThumb, rThumbTip * 0.85);
          const goalTipFinger = goalPadFinger.addScaledVector(uFinger, rFingerTip * 0.85);

          const fKeys = [
            `${fPrefix}-phalanx-proximal`,
            `${fPrefix}-phalanx-intermediate`,
            `${fPrefix}-phalanx-distal`,
            `${fPrefix}-tip`
          ];
          const baseLens = [
            (h.bindSegLen[`${fPrefix}-phalanx-proximal`] || 0.028) * scaleFactor,
            (h.bindSegLen[`${fPrefix}-phalanx-intermediate`] || 0.020) * scaleFactor,
            (h.bindSegLen[`${fPrefix}-phalanx-distal`] || 0.016) * scaleFactor
          ];
          const totalBaseLen = baseLens[0] + baseLens[1] + baseLens[2];
          const neededLen = this.liveJointPos[fKeys[0]].distanceTo(goalTipFinger);
          const stretch = THREE.MathUtils.clamp(neededLen / Math.max(1e-4, totalBaseLen), 1.0, 1.12);
          const stretchedLens = baseLens.map((l) => l * stretch);

          solveChainFABRIK(fKeys, stretchedLens, goalTipFinger, this.liveJointPos, pinchWeight);

          thumbTargetAccum.addScaledVector(goalTipThumb, pinchWeight);
          thumbWeightSum += pinchWeight;
        }
      }
    }

    if (thumbWeightSum > 0) {
      const finalThumbGoal = thumbTargetAccum.divideScalar(thumbWeightSum);
      const totalThumbLen = thumbBaseLens[0] + thumbBaseLens[1] + thumbBaseLens[2];
      const neededThumbLen = this.liveJointPos['thumb-metacarpal'].distanceTo(finalThumbGoal);
      const thumbStretch = THREE.MathUtils.clamp(neededThumbLen / Math.max(1e-4, totalThumbLen), 1.0, 1.12);
      const stretchedThumbLens = thumbBaseLens.map((l) => l * thumbStretch);

      const maxPinchW = Math.min(1.0, thumbWeightSum);
      solveChainFABRIK(thumbKeys, stretchedThumbLens, finalThumbGoal, this.liveJointPos, maxPinchW);
    }

    // [단계 C: 3D 캡슐-투-캡슐 관통 방지 솔버]
    const ptA = new THREE.Vector3();
    const ptB = new THREE.Vector3();
    const pushDir = new THREE.Vector3();
    const segDirA = new THREE.Vector3();

    const getCapsuleSegment = (startKey: string, endKey: string, radius: number, outStart: THREE.Vector3, outEnd: THREE.Vector3) => {
      outStart.copy(this.liveJointPos[startKey]);
      outEnd.copy(this.liveJointPos[endKey]);
      if (endKey.endsWith('-tip')) {
        segDirA.subVectors(outEnd, outStart);
        const len = segDirA.length();
        if (len > 1e-5) {
          segDirA.divideScalar(len);
          outEnd.addScaledVector(segDirA, -Math.min(radius * 0.85, len * 0.45));
        }
      }
    };

    const capStartA = new THREE.Vector3(), capEndA = new THREE.Vector3();
    const capStartB = new THREE.Vector3(), capEndB = new THREE.Vector3();

    for (let iter = 0; iter < 3; iter++) {
      const thumbSegs: [string, string, number][] = [
        ['thumb-phalanx-proximal', 'thumb-phalanx-distal', BONE_RADIUS_RATIOS['thumb-phalanx-proximal'] * livePalmLen * CONTACT_TIGHTNESS],
        ['thumb-phalanx-distal', 'thumb-tip', rThumbTip]
      ];

      for (const [tStart, tEnd, rT] of thumbSegs) {
        for (const spec of FINGER_SPECS) {
          const fp = spec.prefix;
          const fSegs: [string, string, number][] = [
            [`${fp}-phalanx-proximal`, `${fp}-phalanx-intermediate`, BONE_RADIUS_RATIOS[`${fp}-phalanx-proximal`] * livePalmLen * CONTACT_TIGHTNESS],
            [`${fp}-phalanx-intermediate`, `${fp}-phalanx-distal`, BONE_RADIUS_RATIOS[`${fp}-phalanx-intermediate`] * livePalmLen * CONTACT_TIGHTNESS],
            [`${fp}-phalanx-distal`, `${fp}-tip`, BONE_RADIUS_RATIOS[`${fp}-phalanx-distal`] * livePalmLen * CONTACT_TIGHTNESS]
          ];

          for (const [fStart, fEnd, rF] of fSegs) {
            getCapsuleSegment(tStart, tEnd, rT, capStartA, capEndA);
            getCapsuleSegment(fStart, fEnd, rF, capStartB, capEndB);

            const { s, t, dist } = closestPointsBetweenSegments(capStartA, capEndA, capStartB, capEndB, ptA, ptB);
            const minDist = rT + rF;

            if (dist < minDist) {
              const overlap = minDist - dist;
              if (dist > 1e-6) {
                pushDir.subVectors(ptB, ptA).divideScalar(dist);
              } else {
                pushDir.subVectors(this.liveJointPos[fEnd], this.liveJointPos[tEnd]).normalize();
              }

              const pushThumb = -overlap * 0.5;
              const pushFinger = +overlap * 0.5;

              if (s > 0.15) this.liveJointPos[tEnd].addScaledVector(pushDir, pushThumb);
              if (s < 0.85 && tStart !== 'thumb-metacarpal') this.liveJointPos[tStart].addScaledVector(pushDir, pushThumb * 0.5);

              if (t > 0.15) this.liveJointPos[fEnd].addScaledVector(pushDir, pushFinger);
              if (t < 0.85 && !fStart.endsWith('-proximal')) this.liveJointPos[fStart].addScaledVector(pushDir, pushFinger * 0.5);
            }
          }
        }
      }

      for (let i = 0; i < FINGER_SPECS.length - 1; i++) {
        const fp1 = FINGER_SPECS[i].prefix;
        const fp2 = FINGER_SPECS[i + 1].prefix;
        const adjPairs = [
          [`${fp1}-phalanx-intermediate`, `${fp1}-phalanx-distal`, `${fp2}-phalanx-intermediate`, `${fp2}-phalanx-distal`],
          [`${fp1}-phalanx-distal`, `${fp1}-tip`, `${fp2}-phalanx-distal`, `${fp2}-tip`]
        ];
        for (const [s1, e1, s2, e2] of adjPairs) {
          const r1 = (BONE_RADIUS_RATIOS[s1] || 0.065) * livePalmLen * CONTACT_TIGHTNESS * 0.92;
          const r2 = (BONE_RADIUS_RATIOS[s2] || 0.065) * livePalmLen * CONTACT_TIGHTNESS * 0.92;
          getCapsuleSegment(s1, e1, r1, capStartA, capEndA);
          getCapsuleSegment(s2, e2, r2, capStartB, capEndB);

          const { dist } = closestPointsBetweenSegments(capStartA, capEndA, capStartB, capEndB, ptA, ptB);
          if (dist < r1 + r2 && dist > 1e-6) {
            const overlap = (r1 + r2 - dist) * 0.45;
            pushDir.subVectors(ptB, ptA).divideScalar(dist);
            this.liveJointPos[e1].addScaledVector(pushDir, -overlap);
            this.liveJointPos[e2].addScaledVector(pushDir, +overlap);
          }
        }
      }
    }

    // [단계 D: 최종 본 트랜스폼 적용]
    this.applyBoneTransform(h, 'wrist', isFirstFrame);

    Object.entries(FINGER_BONE_CHAINS).forEach(([fingerName, chain]) => {
      for (let k = 0; k < chain.length - 1; k++) {
        const [boneName, startKey, endKey] = chain[k];
        currDir.subVectors(this.liveJointPos[endKey], this.liveJointPos[startKey]);
        const currentLen = currDir.length();
        if (currentLen > 1e-6) currDir.divideScalar(currentLen);
        else currDir.set(0, 1, 0);

        if (k === 0) {
          currHingeX.crossVectors(liveNormal, currDir).normalize();
        } else {
          this.transportHingeAxis(prevDir, currDir, currHingeX, currHingeX);
        }

        this.liveFrameQuat[boneName] = this.liveFrameQuat[boneName] || new THREE.Quaternion();
        this.makeHingeQuat(currDir, currHingeX, this.liveFrameQuat[boneName]);

        prevDir.copy(currDir);
        this.applyBoneTransform(h, boneName, isFirstFrame);
      }

      const tipBoneName = chain[chain.length - 1][0];
      const distalBoneName = chain[chain.length - 2][0];
      this.liveFrameQuat[tipBoneName] = this.liveFrameQuat[distalBoneName];
      this.applyBoneTransform(h, tipBoneName, isFirstFrame);
    });

    h.bonesInitialized = true;
  }

  updateHands(landmarksList: any[][], worldLandmarksList: any[][] | null, handednessList: any[], nowSec = performance.now() * 0.001) {
    if (!this.isLoaded) return;

    if (!landmarksList || landmarksList.length === 0) {
      (['Left', 'Right'] as const).forEach(side => {
        const h = this.glbHands[side];
        if (h.root) h.root.visible = false;
        h.ptsInitialized = false;
        h.bonesInitialized = false;
      });
      return;
    }

    const usedSides = new Set<'Left' | 'Right'>();

    for (let i = 0; i < landmarksList.length; i++) {
      const lm = landmarksList[i];
      const wlm = worldLandmarksList && worldLandmarksList[i] ? worldLandmarksList[i] : null;

      // MediaPipe label 판정
      let rawLabel = 'Left';
      if (handednessList && handednessList[i] && handednessList[i].length > 0) {
        rawLabel = handednessList[i][0].categoryName || handednessList[i][0].displayName || 'Left';
      }

      // MediaPipe의 미러링 기준: 전면 카메라 거울상에서 실제 오른손은 'Left'로 라벨링됨
      const isActualRightHand = (rawLabel === 'Left');

      let side: 'Left' | 'Right';
      if (this.isMirror) {
        side = isActualRightHand ? 'Left' : 'Right';
      } else {
        side = isActualRightHand ? 'Right' : 'Left';
      }

      if (usedSides.has(side)) {
        side = side === 'Left' ? 'Right' : 'Left';
      }
      usedSides.add(side);

      const handObj = this.glbHands[side];
      this.computeHybridLandmarks(lm, wlm, handObj, nowSec);

      if (handObj.loaded && handObj.root) {
        handObj.root.visible = true;
        this.updateGlbHand(side, handObj.pts, nowSec);
      }
    }

    // 감지되지 않은 손은 숨김 및 필터 리셋
    (['Left', 'Right'] as const).forEach(side => {
      if (!usedSides.has(side)) {
        const h = this.glbHands[side];
        if (h.root) h.root.visible = false;
        h.ptsInitialized = false;
        h.bonesInitialized = false;
      }
    });
  }

  dispose() {
    if (this.keydownBound && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
      this.keydownBound = false;
    }

    (['Left', 'Right'] as const).forEach(side => {
      const h = this.glbHands[side];
      if (h.root && this.scene) {
        this.scene.remove(h.root);
        h.root.traverse((child: any) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) {
            if (Array.isArray(child.material)) child.material.forEach((m: any) => m.dispose());
            else child.material.dispose();
          }
        });
        h.root = null;
        h.bones = {};
        h.materials = [];
        h.loaded = false;
      }
    });
    this.scene = null;
    this.camera = null;
    this.isLoaded = false;
  }
}

export const handEngine = new HandEngine();
