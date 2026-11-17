import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import {
  EffectComposer as PPComposer,
  RenderPass as PPRenderPass,
  EffectPass as PPEffectPass,
  OutlineEffect as PPOutlineEffect,
  BlendFunction,
  KernelSize
} from 'postprocessing';
import gsap from 'gsap';
import { getDracoLoader } from './draco-loader';
import { VIEWER_CONFIG, ASSETS_BASE_URL, DEFAULT_CABLES_CONFIG, CablesConfig, CableItemConfig } from './config';
import { CanvasTextScramble, TitleTextScramble } from './text-scramble';
import { useViewerStore } from '../store/useViewerStore';
import { handEngine } from './hand-engine';

const toRad = (deg: number) => deg * (Math.PI / 180);
const toDeg = (rad: number) => rad * (180 / Math.PI);

export interface RenderStatsData {
  fps: number;
  frameTime: number;
  triangles: number;
  calls: number;
  geometries: number;
  textures: number;
  programs: number;
  lines: number;
  points: number;
  resolution: string;
}

function hexToSRGBVector(hex: string): THREE.Vector3 {
  const cleanHex = hex.replace('#', '').trim();
  if (cleanHex.length === 3) {
    const r = parseInt(cleanHex[0] + cleanHex[0], 16) / 255;
    const g = parseInt(cleanHex[1] + cleanHex[1], 16) / 255;
    const b = parseInt(cleanHex[2] + cleanHex[2], 16) / 255;
    return new THREE.Vector3(r, g, b);
  }
  const r = parseInt(cleanHex.substring(0, 2) || 'ff', 16) / 255;
  const g = parseInt(cleanHex.substring(2, 4) || 'ff', 16) / 255;
  const b = parseInt(cleanHex.substring(4, 6) || 'ff', 16) / 255;
  return new THREE.Vector3(r, g, b);
}

function axisStringToVector(axisStr = 'y', target = new THREE.Vector3()): THREE.Vector3 {
  const clean = axisStr.trim().toLowerCase();
  switch (clean) {
    case 'x':
    case '+x':
      return target.set(1, 0, 0);
    case '-x':
      return target.set(-1, 0, 0);
    case 'y':
    case '+y':
      return target.set(0, 1, 0);
    case '-y':
      return target.set(0, -1, 0);
    case 'z':
    case '+z':
      return target.set(0, 0, 1);
    case '-z':
      return target.set(0, 0, -1);
    default:
      return target.set(0, 1, 0);
  }
}

/**
 * GC(가비지 컬렉션) 0바이트 고성능 실시간 베지어 튜브 클래스
 * rootModel(gltf.scene) 로컬 좌표계에서 연산하여 블렌더 단위(m) 반지름과 1:1 매칭됨
 */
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

  private localAxisStart = new THREE.Vector3();
  private localAxisEnd = new THREE.Vector3();
  private localRefAxis = new THREE.Vector3();

  private posAttr: THREE.BufferAttribute;
  private normAttr: THREE.BufferAttribute;
  private posArray: Float32Array;
  private normArray: Float32Array;

  private cosTable: Float32Array;
  private sinTable: Float32Array;

  private tangents: THREE.Vector3[];
  private normals: THREE.Vector3[];
  private binormals: THREE.Vector3[];

  // 재사용 행렬 및 벡터 (메모리 할당 방지)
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
    startAxis?: string;
    endAxis?: string;
  }) {
    this.rootModel = options.rootModel;
    this.anchorStart = options.anchorStart;
    this.anchorEnd = options.anchorEnd;
    this.radius = options.radius ?? 0.04;
    this.tubularSegments = options.tubularSegments ?? 32;
    this.radialSegments = options.radialSegments ?? 16;
    this.tension = options.tension ?? 0.45;

    axisStringToVector(options.startAxis ?? 'y', this.localAxisStart);
    axisStringToVector(options.endAxis ?? 'y', this.localAxisEnd);

    // 시작 단면의 비틀림(Twist) 점프를 막기 위한 기준 수직축 설정
    if (Math.abs(this.localAxisStart.x) < 0.9) {
      this.localRefAxis.set(1, 0, 0);
    } else {
      this.localRefAxis.set(0, 0, 1);
    }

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

    // 최초 1회만 TubeGeometry를 생성하여 인덱스 및 UV 구조 확보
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

    // 첫 프레임 정점 정렬 수행
    this.update();
  }

  private updateCurveControlPoints(): void {
    // 앵커들의 부모 계층만 국소적으로 월드 행렬 갱신 (전체 씬 그래프 순회 방지)
    this.rootModel.updateWorldMatrix(true, false);
    this.anchorStart.updateWorldMatrix(true, false);
    this.anchorEnd.updateWorldMatrix(true, false);

    // rootModel(gltf.scene) 기준 로컬 변환 행렬 계산 (블렌더 원본 미터 단위 유지)
    this.invRootMatrix.copy(this.rootModel.matrixWorld).invert();
    this.relMatrixStart.multiplyMatrices(this.invRootMatrix, this.anchorStart.matrixWorld);
    this.relMatrixEnd.multiplyMatrices(this.invRootMatrix, this.anchorEnd.matrixWorld);

    this.vStart.setFromMatrixPosition(this.relMatrixStart);
    this.vEnd.setFromMatrixPosition(this.relMatrixEnd);

    this.dirStart.copy(this.localAxisStart).transformDirection(this.relMatrixStart);
    this.dirEnd.copy(this.localAxisEnd).transformDirection(this.relMatrixEnd);

    // 시작 앵커와 함께 회전하는 기준 축 (튜브 비틀림 스냅 현상 원천 방지)
    this.refStart.copy(this.localRefAxis).transformDirection(this.relMatrixStart);

    const dist = this.vStart.distanceTo(this.vEnd);
    const handleLength = Math.max(dist * this.tension, this.radius * 0.5);

    this.curve.v0.copy(this.vStart);
    this.curve.v1.copy(this.vStart).addScaledVector(this.dirStart, handleLength);
    this.curve.v2.copy(this.vEnd).addScaledVector(this.dirEnd, handleLength);
    this.curve.v3.copy(this.vEnd);
  }

  private computeFrames(): void {
    const segments = this.tubularSegments;

    for (let i = 0; i <= segments; i++) {
      this.curve.getTangentAt(i / segments, this.tangents[i]);
    }

    // 앵커의 로컬 기준 축을 사용해 첫 세그먼트 Normal 결정 (연속성 보장)
    const t0 = this.tangents[0];
    this.normals[0].crossVectors(t0, this.refStart);
    if (this.normals[0].lengthSq() < 1e-6) {
      this.refStart.set(0, 1, 0);
      if (Math.abs(t0.y) > 0.9) this.refStart.set(1, 0, 0);
      this.normals[0].crossVectors(t0, this.refStart);
    }
    this.normals[0].normalize();
    this.binormals[0].crossVectors(t0, this.normals[0]).normalize();

    // Parallel Transport Frame (Bishop Frame) 전파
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
      this.curve.getPointAt(i / segments, this.pCurr);

      const N = this.normals[i];
      const B = this.binormals[i];

      for (let j = 0; j <= radial; j++) {
        const cos = this.cosTable[j];
        const sin = this.sinTable[j];

        let nx = cos * N.x + sin * B.x;
        let ny = cos * N.y + sin * B.y;
        let nz = cos * N.z + sin * B.z;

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

class ThreeEngine {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(80, 1, 0.1, 1000); // aspect updated on resize
  renderer!: THREE.WebGLRenderer;
  handRenderer: THREE.WebGLRenderer | null = null;
  menuComposer!: EffectComposer;
  viewerComposer!: PPComposer;
  viewerOutlineEffect!: PPOutlineEffect;
  get composer() { return this.menuComposer; }
  set composer(val: EffectComposer) { this.menuComposer = val; }
  bloomPass!: UnrealBloomPass;
  outlinePass!: OutlinePass;
  gtaoPass!: GTAOPass;
  outputPass!: OutputPass;

  menuGroup = new THREE.Group();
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
  JOINT_CONFIG: any[] = [];
  loadedJoints: Record<string, THREE.Object3D> = {};
  jointRings: Record<string, THREE.Mesh> = {};
  logicalTargets: Record<string, number> = {};
  jointAnimations: Record<string, any> = {};

  // 동적 케이블(튜브) 관리 프로퍼티
  dynamicHoses: HighPerfDynamicHose[] = [];
  currentModelRoot: THREE.Object3D | null = null;

  selectableNodeNames: string[] = [];
  selectedMesh: THREE.Object3D | null = null;
  selectionColor = 0x00e600;
  selectionAlpha = 1.0;
  selectionFades = new Map<string, any>();
  SELECTION_FADE_DURATION = 0.5;

  menuHoverFades = new Map<string, any>();
  MENU_FADE_DURATION = 500;
  currentHoverMesh: THREE.Object3D | null = null;

  raycaster = new THREE.Raycaster();
  menuRaycaster = new THREE.Raycaster();

  isTransitioning = false;
  isResetSequenceActive = false;
  isFirstMenuLoad = true;
  isIntroAnimating = false;
  introCameraLookAt = new THREE.Vector3(0, -10, -5);

  targetCamPos = new THREE.Vector3(0, 0, 0);
  targetFOV = 80;
  targetScrollIndex = 0;

  baseScale = 1.0;
  currentZoomPercent = 100;

  overlayProgress = 0;
  OVERLAY_DURATION = 1000;

  transitionData = {
    isActive: false, mode: null as string | null, mesh: null as any, meshId: null as string | null, meshName: null as string | null, startTime: 0, duration: 1000,
    startWorldPos: new THREE.Vector3(), startWorldRot: new THREE.Quaternion(), startWorldScale: new THREE.Vector3(),
    targetLocalPos: new THREE.Vector3(), targetLocalRot: new THREE.Euler(), targetLocalScale: new THREE.Vector3()
  };

  animationId: number | null = null;
  resizeHandler: () => void;

  updateBackgroundColorFromCSS() {
    if (typeof window === 'undefined') return;
    const rawHex = getComputedStyle(document.documentElement).getPropertyValue('--color3').trim() || '#ffffff';
    const srgbVec = hexToSRGBVector(rawHex);
    if (this.outputPass?.material?.uniforms?.uBgColor) {
      this.outputPass.material.uniforms.uBgColor.value.copy(srgbVec);
    }
  }

  constructor() {
    this.scene.background = null;
    this.scene.add(this.modelGroup);
    this.scene.add(this.menuGroup);
    this.scene.add(this.viewerLightGroup);
    this.scene.add(this.menuLightGroup);

    // 카메라는 기본 0번(로봇)과 1번(메뉴) 레이어를 모두 보도록 설정
    this.camera.layers.enable(1);
    this.menuRaycaster.layers.set(1);

    // ====================================================
    // [1] 뷰어 모드 전용 조명 (로봇팔 Z=0 최적화 3점 조명 + 4K 타이트 섀도우)
    // ====================================================
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.15);
    this.viewerLightGroup.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
    keyLight.position.set(6, 8, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.00005;
    keyLight.shadow.normalBias = 0.035;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -3.5;
    keyLight.shadow.camera.right = 3.5;
    keyLight.shadow.camera.top = 4.0;
    keyLight.shadow.camera.bottom = -1.5;
    this.viewerLightGroup.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd0e0ff, 0.7);
    fillLight.position.set(-6, 2, 4);
    fillLight.castShadow = false;
    this.viewerLightGroup.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 2.0);
    rimLight.position.set(0, 5, -8);
    rimLight.castShadow = false;
    this.viewerLightGroup.add(rimLight);

    // ====================================================
    // [2] 메뉴 모드 전용 조명 (정면 카드 Z=-2.0 조준 고휘도 크리스탈 글래스 조명 리그)
    // ====================================================
    // 1. 메뉴판 전체의 기본 명도를 시원하게 끌어올리는 전역 앰비언트 (4.0)
    const menuAmbient = new THREE.AmbientLight(0xffffff, 4.0);
    this.menuLightGroup.add(menuAmbient);

    // 2. 정면 활성 카드(Z=-2.0)를 전면에서 강력하게 비추는 메인 주광 (7.5)
    // 위치: (0, 1.2, 2.5) 카메라 바로 위에서 정면 카드(0, 0, -2)를 직격 조사
    const menuKeyLight = new THREE.DirectionalLight(0xffffff, 7.5);
    menuKeyLight.position.set(0, 1.2, 2.5);
    menuKeyLight.target.position.set(0, 0, -2);
    this.menuLightGroup.add(menuKeyLight);
    this.menuLightGroup.add(menuKeyLight.target);

    // 3. 카드 상단 베벨 유리에 눈부신 엣지 광택을 내는 크리스탈 탑 림 라이트 (4.5)
    const menuTopRim = new THREE.DirectionalLight(0xffffff, 4.5);
    menuTopRim.position.set(0, 4.5, -0.5);
    menuTopRim.target.position.set(0, 0, -2);
    this.menuLightGroup.add(menuTopRim);
    this.menuLightGroup.add(menuTopRim.target);

    // 4. 우측 보조광 (3.5)
    const menuRightFill = new THREE.DirectionalLight(0xffffff, 3.5);
    menuRightFill.position.set(4.0, 1.5, -0.5);
    menuRightFill.target.position.set(0, 0, -2);
    this.menuLightGroup.add(menuRightFill);
    this.menuLightGroup.add(menuRightFill.target);

    // 5. 좌측 보조광 (3.5)
    const menuLeftFill = new THREE.DirectionalLight(0xffffff, 3.5);
    menuLeftFill.position.set(-4.0, 1.5, -0.5);
    menuLeftFill.target.position.set(0, 0, -2);
    this.menuLightGroup.add(menuLeftFill);
    this.menuLightGroup.add(menuLeftFill.target);

    // 6. 하단 업라이트 (3.0) - 카드의 하단부와 텍스트 음영 완전 제거
    const menuBottomUp = new THREE.DirectionalLight(0xffffff, 3.0);
    menuBottomUp.position.set(0, -3.5, 0.0);
    menuBottomUp.target.position.set(0, 0, -2);
    this.menuLightGroup.add(menuBottomUp);
    this.menuLightGroup.add(menuBottomUp.target);

    // 조명 객체들의 레이어를 0과 1 모두 활성화하여 레이어 격리 문제 원천 방지
    [menuAmbient, menuKeyLight, menuTopRim, menuRightFill, menuLeftFill, menuBottomUp].forEach(l => {
      l.layers.enable(0);
      l.layers.enable(1);
    });

    // 초기 상태: 기본 MENU 모드이므로 메뉴 조명 켜짐, 뷰어 조명 꺼짐
    this.menuLightGroup.visible = true;
    this.viewerLightGroup.visible = false;

    this.resizeHandler = this.onWindowResize.bind(this);
  }

  init(container: HTMLElement, handContainer?: HTMLElement | null) {
    if (this.renderer) return;

    this.updateBackgroundColorFromCSS();

    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();

    this.renderer = new THREE.WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      alpha: true // 투명 배경 지원
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x000000, 0.0); // 배경 알파를 0.0으로 클리어
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    if (handContainer) {
      this.handRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      this.handRenderer.setSize(window.innerWidth, window.innerHeight);
      this.handRenderer.setPixelRatio(window.devicePixelRatio);
      this.handRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.handRenderer.setClearColor(0x000000, 0); // 완전 투명 배경
      handContainer.appendChild(this.handRenderer.domElement);
    }

    // ====================================================
    // [1] 메뉴 모드 전용 순정 Three.js 파이프라인 (크리스탈 글래스 광학 100% 보존)
    // ====================================================
    const renderScene = new RenderPass(this.scene, this.camera);
    renderScene.clearAlpha = 0.0;

    // 관절 틈새 및 오목한 구조의 깊은 음영을 위한 GTAOPass (32 샘플링으로 디더링 노이즈 뭉개짐 제거)
    this.gtaoPass = new GTAOPass(this.scene, this.camera, window.innerWidth, window.innerHeight);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.3;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.12,
      distanceExponent: 1.5,
      thickness: 0.25,
      scale: 1.0,
      samples: 32
    });

    this.outlinePass = new OutlinePass(new THREE.Vector2(window.innerWidth, window.innerHeight), this.scene, this.camera);

    // 배경과 격리된 조인트 링(발광 배수 2.2)의 선명한 블룸 효과
    const bloomParams = { strength: 0.18, radius: 0.15, threshold: 1.15 };
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), bloomParams.strength, bloomParams.radius, bloomParams.threshold);
    if (this.bloomPass.blendMaterial) {
      // 조인트 링 등의 발광 RGB는 가산하고, 배경 알파(0.0)는 보존하여 OutputPass에서 합성 가능하게 함
      this.bloomPass.blendMaterial.blending = THREE.CustomBlending;
      this.bloomPass.blendMaterial.blendEquation = THREE.AddEquation;
      this.bloomPass.blendMaterial.blendSrc = THREE.OneFactor;
      this.bloomPass.blendMaterial.blendDst = THREE.OneFactor;
      this.bloomPass.blendMaterial.blendSrcAlpha = THREE.ZeroFactor;
      this.bloomPass.blendMaterial.blendDstAlpha = THREE.OneFactor;
    }

    // OutputPass: 알파 채널 마스킹을 통해 CSS --color3 배경을 오차 없이 100% 합성
    this.outputPass = new OutputPass();
    const rawBgHex = typeof window !== 'undefined'
      ? (getComputedStyle(document.documentElement).getPropertyValue('--color3').trim() || '#ffffff')
      : '#ffffff';
    const initialBg = hexToSRGBVector(rawBgHex);

    this.outputPass.material.uniforms['uBgColor'] = { value: initialBg };
    this.outputPass.material.uniforms['uIsViewerMode'] = { value: 0.0 };
    this.outputPass.material.fragmentShader = this.outputPass.material.fragmentShader
      .replace(
        'uniform sampler2D tDiffuse;',
        'uniform sampler2D tDiffuse;\nuniform vec3 uBgColor;\nuniform float uIsViewerMode;'
      )
      .replace(
        '#ifdef SRGB_TRANSFER',
        'if ( uIsViewerMode > 0.5 ) {\n\t\t\t\tgl_FragColor.rgb = mix( vec3( 1.0 ), gl_FragColor.rgb, clamp( gl_FragColor.a, 0.0, 1.0 ) );\n\t\t\t}\n\n\t\t\t#ifdef SRGB_TRANSFER'
      )
      .replace(
        /#endif\s*}/,
        '#endif\n\t\t\tif ( uIsViewerMode <= 0.5 ) {\n\t\t\t\tgl_FragColor.rgb = mix( uBgColor, gl_FragColor.rgb, gl_FragColor.a );\n\t\t\t}\n\t\t\tgl_FragColor.a = 1.0;\n\t\t}'
      );
    this.outputPass.material.needsUpdate = true;

    this.menuComposer = new EffectComposer(this.renderer);
    this.menuComposer.addPass(renderScene);
    this.menuComposer.addPass(this.gtaoPass);
    this.menuComposer.addPass(this.bloomPass);
    this.menuComposer.addPass(this.outputPass);

    // ====================================================
    // [2] 뷰어 모드 전용 pmndrs/postprocessing 파이프라인 (다크 프린징 원천 박멸 및 가려진 은면 투과)
    // ====================================================
    this.viewerComposer = new PPComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: 2
    });
    const viewerRenderPass = new PPRenderPass(this.scene, this.camera);
    this.viewerComposer.addPass(viewerRenderPass);

    const outlineConf = VIEWER_CONFIG.visuals.outline;
    this.viewerOutlineEffect = new PPOutlineEffect(this.scene, this.camera, {
      blendFunction: BlendFunction.ALPHA, // 투명 배경에서 검은 번짐 방지 및 선명한 알파 합성
      edgeStrength: Number(outlineConf?.edgeStrength ?? 5.0),
      pulseSpeed: 0.0,
      visibleEdgeColor: new THREE.Color(outlineConf?.visibleEdgeColor || '#00a141').getHex(),
      hiddenEdgeColor: new THREE.Color(outlineConf?.hiddenEdgeColor || '#006529').getHex(),
      kernelSize: KernelSize.VERY_LARGE, // VERY_LARGE: 넓고 부드러운 글로우 (VERY_SMALL=0 ~ HUGE=5)
      blur: true,
      xRay: true // 가려진 은면 외곽선 투과 표시
    });
    const viewerEffectPass = new PPEffectPass(this.camera, this.viewerOutlineEffect);
    this.viewerComposer.addPass(viewerEffectPass);
    this.updateOutlineConfig();

    window.addEventListener('resize', this.resizeHandler);

    this.handCamera.aspect = window.innerWidth / window.innerHeight;
    this.handCamera.position.set(0, 0, 2.0);
    this.handCamera.updateProjectionMatrix();
    handEngine.init(this.handScene, this.handCamera);

    if (typeof window !== 'undefined') {
      (window as any).threeEngine = this;
    }

    this.startLoop();
  }

  dispose() {
    if (this.animationId) cancelAnimationFrame(this.animationId);
    window.removeEventListener('resize', this.resizeHandler);
    this.renderer?.dispose();
    this.handRenderer?.dispose();
    this.gtaoPass?.dispose();
    this.outlinePass?.dispose();
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.menuComposer?.dispose();
    this.viewerComposer?.dispose();
    this.viewerOutlineEffect?.dispose();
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
    this.gtaoPass?.setSize(window.innerWidth, window.innerHeight);
  }

  updateOutlineConfig(config?: any) {
    const conf = config || VIEWER_CONFIG.visuals.outline;
    if (!conf) return;
    if (this.viewerOutlineEffect) {
      if (conf.edgeStrength !== undefined) this.viewerOutlineEffect.edgeStrength = Number(conf.edgeStrength);
      if (conf.visibleEdgeColor) this.viewerOutlineEffect.visibleEdgeColor.set(conf.visibleEdgeColor);
      if (conf.hiddenEdgeColor) this.viewerOutlineEffect.hiddenEdgeColor.set(conf.hiddenEdgeColor);
      if (conf.pulsePeriod !== undefined) {
        this.viewerOutlineEffect.pulseSpeed = Number(conf.pulsePeriod) > 0 ? (1.0 / Number(conf.pulsePeriod)) : 0.0;
      }
    }
    if (this.outlinePass) {
      if (conf.edgeStrength !== undefined) this.outlinePass.edgeStrength = Number(conf.edgeStrength);
      if (conf.edgeGlow !== undefined) this.outlinePass.edgeGlow = Number(conf.edgeGlow);
      if (conf.edgeThickness !== undefined) this.outlinePass.edgeThickness = Number(conf.edgeThickness);
      if (conf.pulsePeriod !== undefined) this.outlinePass.pulsePeriod = Number(conf.pulsePeriod);
      if (conf.visibleEdgeColor) this.outlinePass.visibleEdgeColor.set(conf.visibleEdgeColor);
      if (conf.hiddenEdgeColor) this.outlinePass.hiddenEdgeColor.set(conf.hiddenEdgeColor);
    }
  }

  async loadCatalogData(onProgress: (p: number) => void) {
    try {
      const jsonRes = await fetch(`${VIEWER_CONFIG.modelPath}HD_catalog.json?v=${Date.now()}`);
      if (!jsonRes.ok) throw new Error("HD_catalog.json 파일을 찾을 수 없습니다.");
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
          if (s.menu_glow) { VIEWER_CONFIG.visuals.menu_glow = s.menu_glow; }
          else { VIEWER_CONFIG.visuals.menu_glow = { color: "#00a141", intensity: 10.0 }; }
          if (s.holo_hand) {
            VIEWER_CONFIG.visuals.holo_hand = Object.assign(VIEWER_CONFIG.visuals.holo_hand || {}, s.holo_hand);
            handEngine.updateHoloStyle(VIEWER_CONFIG.visuals.holo_hand);
          }
          if (s.selection) {
            VIEWER_CONFIG.visuals.selection = Object.assign(VIEWER_CONFIG.visuals.selection || {}, s.selection);
            if (s.selection.tint_color) this.selectionColor = new THREE.Color(s.selection.tint_color).getHex();
            if (s.selection.tint_alpha !== undefined) this.selectionAlpha = parseFloat(s.selection.tint_alpha);
          }
          if (s.outline) {
            VIEWER_CONFIG.visuals.outline = Object.assign(VIEWER_CONFIG.visuals.outline || {}, s.outline);
            this.updateOutlineConfig(VIEWER_CONFIG.visuals.outline);
          }
        }
      }
      this.CATALOG_DATA = robotList.map((item: any, index: number) => ({ ...item, no: String(index + 1).padStart(2, '0') }));
      this.buildMenuGallery();
      onProgress(100);
    } catch (e) {
      console.error("[DEBUG] 카탈로그 로드 실패:", e);
      VIEWER_CONFIG.visuals.menu_glow = { color: "#00a141", intensity: 10.0 };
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

  buildMenuGallery() {
    const RADIUS = 3.0; const Y_STEP = -0.7; const THETA_STEP = 0.6; const TOTAL_COUNT = this.CATALOG_DATA.length;
    const panelWidth = 1.2; const panelHeight = 1.2; const shape = this.createRoundedRectShape(panelWidth, panelHeight, 0.05);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 5 });
    geometry.center();
    const posAttribute = geometry.attributes.position; const uvAttribute = geometry.attributes.uv;
    for (let i = 0; i < posAttribute.count; i++) {
      const x = posAttribute.getX(i); const y = posAttribute.getY(i); const z = posAttribute.getZ(i);
      if (z > 0) { const u = (x + (panelWidth / 2)) / panelWidth; const v = (y + (panelHeight / 2)) / panelHeight; uvAttribute.setXY(i, u, v); }
      else { uvAttribute.setXY(i, 0, 0); }
    }
    uvAttribute.needsUpdate = true;

    this.CATALOG_DATA.forEach((item, index) => {
      const theta = index * THETA_STEP; const x = RADIUS * Math.sin(theta); const z = RADIUS * Math.cos(theta); const y = index * Y_STEP;
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512; const ctx = canvas.getContext('2d')!;
      const texture = new THREE.CanvasTexture(canvas); texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter; texture.colorSpace = THREE.SRGBColorSpace;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `${ASSETS_BASE_URL}textures/${item.id}.webp`;
      const baseCanvas = document.createElement('canvas'); baseCanvas.width = 512; baseCanvas.height = 512; const baseCtx = baseCanvas.getContext('2d')!;

      const drawContent = (textData: any) => {
        const dataArray = Array.isArray(textData) ? textData : textData.split('').map((c: string) => ({ char: c, isScrambled: false }));
        ctx.clearRect(0, 0, 512, 512); ctx.drawImage(baseCanvas, 0, 0);
        ctx.font = 'bold 36px HYUNDAI, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        let currentX = 30; const baseY = 512 - 30;
        dataArray.forEach((d: any) => { if (d.isScrambled) { ctx.fillStyle = '#00ff24'; ctx.globalAlpha = 0.8; } else { ctx.fillStyle = '#00a141'; ctx.globalAlpha = 1.0; } ctx.fillText(d.char, currentX, baseY); currentX += ctx.measureText(d.char).width; });
        ctx.globalAlpha = 1.0; texture.needsUpdate = true;
      };

      img.onload = () => {
        const cornerRadius = 20; baseCtx.clearRect(0, 0, 512, 512); baseCtx.fillStyle = "rgba(255, 255, 255, 0.025)"; baseCtx.beginPath(); baseCtx.roundRect(0, 0, 512, 512, cornerRadius); baseCtx.fill();
        baseCtx.lineWidth = 4; baseCtx.strokeStyle = "rgba(255, 255, 255, 0.1)"; baseCtx.stroke();
        const imgPadding = 40; baseCtx.drawImage(img, imgPadding, imgPadding, 512 - imgPadding * 2, 512 - imgPadding * 2);
        const currentNo = String(index + 1).padStart(2, '0'); const totalNo = String(TOTAL_COUNT).padStart(2, '0'); const totalSuffix = ` ⁄ ${totalNo}`;
        baseCtx.textBaseline = 'top'; baseCtx.textAlign = 'right'; baseCtx.font = '24px HYUNDAI, sans-serif'; baseCtx.fillStyle = '#999'; baseCtx.fillText(`${totalSuffix}`, 512 - 30, 30);
        const suffixWidth = baseCtx.measureText(`${totalSuffix}`).width; baseCtx.font = 'bold 24px HYUNDAI, sans-serif'; baseCtx.fillStyle = '#00a141'; baseCtx.fillText(`${currentNo}`, 512 - 30 - suffixWidth, 30);
        drawContent(item.name);
      };
      img.onerror = () => { baseCtx.fillStyle = "rgba(255, 255, 255, 1)"; baseCtx.fillRect(0, 0, 512, 512); baseCtx.fillStyle = "#333"; baseCtx.textAlign = "center"; baseCtx.font = 'bold 36px HYUNDAI, sans-serif'; baseCtx.fillText("NO IMAGE", 256, 256); drawContent(item.name); };

      const glassParams = {
        color: 0xffffff,
        metalness: 0.0,
        roughness: 0.0,
        transmission: 0.85,
        thickness: 0.05,
        ior: 1.5,
        dispersion: 5.0,
        envMapIntensity: 0.0,
        transparent: true,
        side: THREE.DoubleSide
      };
      const glassSideMat = new THREE.MeshPhysicalMaterial(glassParams);
      const glassFaceMat = new THREE.MeshPhysicalMaterial({ ...glassParams, map: texture });
      const mesh = new THREE.Mesh(geometry, [glassFaceMat, glassSideMat]);

      // 메뉴 카드가 0번/1번 조명을 모두 온전히 수광할 수 있도록 레이어 등록
      mesh.layers.enable(0);
      mesh.layers.enable(1);

      mesh.position.set(x, y, z); mesh.lookAt(0, y, 0); mesh.rotation.y += Math.PI;
      const finalPos = new THREE.Vector3(x, y, z); const dir = new THREE.Vector3(x, 0, z).normalize(); const offsetPos = new THREE.Vector3(x, y, z).add(dir.multiplyScalar(6.0));
      mesh.userData = { isMenuItem: true, id: item.id, name: item.name, originalName: item.name, scrambler: new CanvasTextScramble(drawContent, item.name), finalPos: finalPos, offsetPos: offsetPos };
      if (this.isFirstMenuLoad) { mesh.position.copy(offsetPos); glassFaceMat.opacity = 0; glassSideMat.opacity = 0; } else { mesh.position.copy(finalPos); }
      this.menuGroup.add(mesh);
    });
    this.menuGroup.position.set(0, 0, -5.0); this.menuGroup.rotation.set(0, 0, 0);
  }

  async loadEnvAssets(onProgress: (p: number) => void) {
    return new Promise<void>((resolve, reject) => {
      new HDRLoader().setPath(VIEWER_CONFIG.envPath).load(VIEWER_CONFIG.envFile, (env) => {
        env.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.environment = env;
        // 환경광(IBL) 과다로 인해 섀도우가 씻겨나가지 않도록 강도 제어 (0.3)
        (this.scene as any).environmentIntensity = 0.3;
        onProgress(100);
        resolve();
      }, (xhr) => { if (xhr.total > 0) onProgress((xhr.loaded / xhr.total) * 100); }, (err) => { console.error(err); reject(err); });
    });
  }

  resolveConfigVariables(data: any) {
    const vars = data?.variables;
    const compute = (expr: string) => {
      if (!vars) return 0;
      let processed = expr.replace(/\$([a-zA-Z0-9_]+)/g, (m, varName) => (vars[varName] === undefined) ? '0' : vars[varName]);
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
      if (data.joints) traverse(data.joints);
    }

    if (data.visuals) {
      if (data.visuals.base_plate) Object.assign(VIEWER_CONFIG.visuals.base_plate, data.visuals.base_plate);
      if (data.visuals.joint_rings) Object.assign(VIEWER_CONFIG.visuals.joint_rings, data.visuals.joint_rings);
      if (data.visuals.debug !== undefined) VIEWER_CONFIG.visuals.debug = data.visuals.debug;
      if (data.visuals.cables) Object.assign(VIEWER_CONFIG.visuals.cables, data.visuals.cables);
    }
    if (data.cables) {
      Object.assign(VIEWER_CONFIG.visuals.cables, data.cables);
    }

    return data.joints || data;
  }

  async loadJointConfig() {
    // 모델 전환 시 이전 모델의 케이블 설정이 남지 않도록 기본값으로 초기화
    VIEWER_CONFIG.visuals.cables = { ...DEFAULT_CABLES_CONFIG, items: [] };

    if (!VIEWER_CONFIG.configFile) return;
    try {
      const jsonRes = await fetch(`${VIEWER_CONFIG.modelPath}${VIEWER_CONFIG.configFile}?v=${Date.now()}`);
      if (!jsonRes.ok) throw new Error(`Config ${VIEWER_CONFIG.configFile} not found`);
      const rawData = await jsonRes.json();
      let finalJointConfig = [];
      if (rawData.selection) {
        if (rawData.selection.tint_color) this.selectionColor = new THREE.Color(rawData.selection.tint_color).getHex();
        if (rawData.selection.tint_alpha !== undefined) this.selectionAlpha = parseFloat(rawData.selection.tint_alpha);
      }
      if (rawData && (rawData.variables || rawData.visuals || rawData.cables)) {
        finalJointConfig = this.resolveConfigVariables(rawData);
      } else if (Array.isArray(rawData)) {
        finalJointConfig = rawData;
      } else if (rawData && rawData.joints) {
        finalJointConfig = rawData.joints;
      }

      if (finalJointConfig && finalJointConfig.length > 0) {
        finalJointConfig.forEach((joint: any) => {
          if (joint.id !== undefined) { joint.id = String(joint.id); if (!joint.id.endsWith('_joint')) { joint.id = joint.id + '_joint'; } }
          if (joint.constraint && joint.constraint.target !== undefined) { joint.constraint.target = String(joint.constraint.target); if (!joint.constraint.target.endsWith('_joint')) { joint.constraint.target = joint.constraint.target + '_joint'; } }
        });
        this.JOINT_CONFIG = finalJointConfig;
        this.selectableNodeNames = this.JOINT_CONFIG.map(joint => joint.id.replace('_joint', ''));
      }
    } catch (e) {
      console.warn("Config Load Error", e);
      this.JOINT_CONFIG = [];
    }
  }

  /**
   * 모델 내에서 'HD.cable' (또는 설정된 재질명 / *_cable 메쉬의 재질)을 찾아 복제 반환
   */
  extractCableMaterial(model: THREE.Object3D, targetMatName = 'HD.cable'): THREE.MeshStandardMaterial {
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
      // TubeGeometry에는 color 버텍스 어트리뷰트가 없으므로 vertexColors 비활성화
      if (cloned.vertexColors) {
        cloned.vertexColors = false;
      }
      cloned.side = THREE.FrontSide;
      cloned.needsUpdate = true;
      return cloned;
    }

    // 폴백 기본 케이블 재질
    return new THREE.MeshStandardMaterial({
      name: targetMatName,
      color: 0x1a1a1a,
      metalness: 0.05,
      roughness: 0.55,
      envMapIntensity: 0.6
    });
  }

  /**
   * 로봇모델명.json의 cables 설정 및 hoseN_start / hoseN_end 규칙에 따라 동적 튜브 생성
   */
  initDynamicHoses(model: THREE.Object3D, cableConfig: CablesConfig) {
    this.dynamicHoses = [];
    if (!cableConfig || !cableConfig.enabled) return;

    const prefix = cableConfig.prefix || 'hose';
    const baseMaterial = this.extractCableMaterial(model, cableConfig.material || 'HD.cable');
    const customItems = Array.isArray(cableConfig.items) ? cableConfig.items : [];

    // count가 명시되어 있으면 1..count, 없으면 items 길이 또는 최대 10개까지 자동 탐색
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
        // count가 명시되지 않은 자동 탐색 모드에서는 더 이상 없으면 중단
        if (cableConfig.count <= 0 && i > customItems.length) break;
        continue;
      }

      const defaultAxis = itemOverride.axis || cableConfig.axis || 'y';

      const hose = new HighPerfDynamicHose({
        name: `${hoseId}_mesh`,
        rootModel: model,
        anchorStart,
        anchorEnd,
        material: baseMaterial.clone(),
        radius: Number(itemOverride.radius ?? cableConfig.radius ?? 0.04),
        tubularSegments: Number(itemOverride.tubularSegments ?? cableConfig.tubularSegments ?? 32),
        radialSegments: Number(itemOverride.radialSegments ?? cableConfig.radialSegments ?? 16),
        tension: Number(itemOverride.tension ?? cableConfig.tension ?? 0.45),
        startAxis: itemOverride.startAxis || defaultAxis,
        endAxis: itemOverride.endAxis || defaultAxis
      });

      model.add(hose.mesh);
      this.dynamicHoses.push(hose);
    }
  }

  /**
   * 관절 회전 후 월드 행렬을 최신화하고 모든 동적 튜브의 정점 버퍼를 갱신
   */
  updateDynamicHoses() {
    if (this.dynamicHoses.length === 0 || !this.currentModelRoot) return;
    for (let i = 0; i < this.dynamicHoses.length; i++) {
      this.dynamicHoses[i].update();
    }
  }

  createBaseGradient(parentObj: THREE.Object3D, config: any) {
    if (!config || !config.enabled) return;
    if (VIEWER_CONFIG.visuals.debug) { const geo = new THREE.CircleGeometry(config.radius, 32); const mat = new THREE.MeshBasicMaterial({ color: 0xff0000, wireframe: true, side: THREE.DoubleSide }); const mesh = new THREE.Mesh(geo, mat); mesh.rotation.x = -Math.PI / 2; parentObj.add(mesh); return; }
    const vertexShader = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`; const fragmentShader = `uniform vec4 colorInner; uniform vec4 colorOuter; varying vec2 vUv; void main() { float dist = distance(vUv, vec2(0.5)); float t = smoothstep(0.0, 0.5, dist); gl_FragColor = mix(colorInner, colorOuter, t); }`;
    const geometry = new THREE.PlaneGeometry(config.radius * 2, config.radius * 2); const material = new THREE.ShaderMaterial({ uniforms: { colorInner: { value: new THREE.Vector4(...config.color_inner) }, colorOuter: { value: new THREE.Vector4(...config.color_outer) } }, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide }); const mesh = new THREE.Mesh(geometry, material); mesh.rotation.x = -Math.PI / 2; parentObj.add(mesh);
  }

  createJointRing(parentObj: THREE.Object3D, jointId: string, visualConfig: any) {
    if (!visualConfig || !visualConfig.enabled) return; const debugMode = VIEWER_CONFIG.visuals.debug; const geometry = new THREE.TorusGeometry(visualConfig.radius, visualConfig.tube, 32, 100); let material;
    if (debugMode) { material = new THREE.MeshBasicMaterial({ color: 0x00ff00, wireframe: true, depthTest: false }); } else { const glowColor = new THREE.Color(visualConfig.color); glowColor.multiplyScalar(2.2); material = new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: true }); }
    const ring = new THREE.Mesh(geometry, material); const jointConf = this.JOINT_CONFIG.find(j => j.id === jointId);
    if (jointConf) { if (jointConf.axis === 'x') ring.rotation.y = Math.PI / 2; else if (jointConf.axis === 'y') ring.rotation.x = Math.PI / 2; } ring.visible = debugMode; parentObj.add(ring); this.jointRings[jointId] = ring;
  }

  async loadModelAssets(onProgress: (p: number) => void, specificFile: string | null = null) {
    const fileToLoad = specificFile || VIEWER_CONFIG.modelFile;
    if (!fileToLoad || fileToLoad.startsWith('empty')) { onProgress(100); return; }
    await this.loadJointConfig();
    return new Promise<void>((resolve, reject) => {
      const loader = new GLTFLoader().setPath(VIEWER_CONFIG.modelPath);
      loader.setDRACOLoader(getDracoLoader());
      // GLB 내장 Blob 텍스처 로드 시 fetch() 대신 new Image() (TextureLoader)를 사용하도록 등록하여 CSP connect-src 차단 방지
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
          this.createBaseGradient(targetObj, pConf);
        }
        this.JOINT_CONFIG.forEach(config => {
          const foundObj = model.getObjectByName(config.id);
          if (foundObj) {
            foundObj.rotation.order = 'ZYX'; this.loadedJoints[config.id] = foundObj;
            this.logicalTargets[config.id] = toDeg(foundObj.rotation[config.axis as 'x' | 'y' | 'z']);
            this.createJointRing(foundObj, config.id, visuals.joint_rings);
          }
        });
        model.traverse((m: any) => {
          if (m.isMesh) {
            if (m.material) m.material = m.material.clone();
            if (m.geometry.type === 'TorusGeometry' || m.material.type === 'ShaderMaterial' || m.material.wireframe) {
              m.castShadow = false;
              m.receiveShadow = false;
            } else {
              m.castShadow = true;
              m.receiveShadow = true;
              if (m.material.isMeshStandardMaterial || m.material.isMeshPhysicalMaterial) {
                const matName = (m.material.name || '').toLowerCase();
                const nodeName = (m.name || '').toLowerCase();
                const isMetal = matName.includes('metal') || matName.includes('steel') || matName.includes('chrome') || matName.includes('joint') || nodeName.includes('shaft') || nodeName.includes('bolt');
                if (isMetal) {
                  m.material.metalness = 0.85;
                  m.material.roughness = 0.25;
                } else {
                  m.material.metalness = 0.05;
                  m.material.roughness = 0.55;
                }
                m.material.envMapIntensity = 0.6;
                m.material.needsUpdate = true;
              }
            }
          }
        });
        this.modelGroup.add(model);
        model.updateMatrixWorld(true);

        // 고정 케이블 PBR 세팅 완료 후 동적 케이블(hose1 ~ hoseN) 초기화
        if (visuals.cables && visuals.cables.enabled) {
          this.initDynamicHoses(model, visuals.cables);
        }

        resolve();
      }, (xhr) => { if (xhr.total > 0) onProgress((xhr.loaded / xhr.total) * 100); }, (err) => { console.error(err); reject(err); });
    });
  }

  // Anim functions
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
    }

    if (Math.abs(this.camera.fov - this.targetFOV) > 0.1) { this.camera.fov += (this.targetFOV - this.camera.fov) * 0.1; this.camera.updateProjectionMatrix(); }
    if (!this.isIntroAnimating) { this.camera.position.lerp(this.targetCamPos, 0.1); }

    const state = useViewerStore.getState();

    // 모드(MENU vs VIEWER)에 따른 전용 조명 그룹 및 OutputPass 모드 자동 동기화
    const isMenu = state.appState === 'MENU';
    if (this.menuLightGroup.visible !== isMenu) {
      this.menuLightGroup.visible = isMenu;
      this.viewerLightGroup.visible = !isMenu;
    }
    if (this.outputPass?.material?.uniforms?.uIsViewerMode) {
      this.outputPass.material.uniforms.uIsViewerMode.value = isMenu ? 0.0 : 1.0;
    }

    if (state.appState === 'MENU') {
      const Y_STEP = -0.7; const THETA_STEP = 0.6; const idealRotY = -(this.targetScrollIndex * THETA_STEP); const idealPosY = -(this.targetScrollIndex * Y_STEP);
      this.menuGroup.rotation.y += (idealRotY - this.menuGroup.rotation.y) * 0.1; this.menuGroup.position.y += (idealPosY - this.menuGroup.position.y) * 0.1;
      if (this.isIntroAnimating) { this.camera.lookAt(this.introCameraLookAt); } else { this.camera.lookAt(0, this.camera.position.y, -5); }
    } else { this.camera.lookAt(0, 0, 0); }

    if (this.mixer) this.mixer.update(delta);

    // Apply store configs
    this.currentZoomPercent += (state.targetZoomPercent - this.currentZoomPercent) * 0.05;
    if (this.modelGroup.children.length > 0) this.modelGroup.scale.setScalar(this.currentZoomPercent / 100);
    this.modelGroup.position.lerp(new THREE.Vector3(state.targetPositionX, state.targetPositionY, 0), 0.05);
    this.modelGroup.rotation.x += (state.targetRotationX - this.modelGroup.rotation.x) * 0.05;
    this.modelGroup.rotation.y += (state.targetRotationY - this.modelGroup.rotation.y) * 0.05;
    this.modelGroup.rotation.z += (state.targetRotationZ - this.modelGroup.rotation.z) * 0.05;

    this.updateJointAnimations();
    // 관절 회전 직후 1프레임 지연 없이 동적 튜브 정점 버퍼 동기화
    this.updateDynamicHoses();
    this.updateSelectionFades(delta);
    this.updateMenuGlowAnimations();

    if (state.appState === 'MENU') {
      if (this.menuComposer) {
        this.menuComposer.render();
      } else {
        this.renderer?.render(this.scene, this.camera);
      }
    } else {
      // 줌 비율에 따라 아웃라인 edgeStrength를 비례 스케일링
      // (줌인 시 모델이 커지면 아웃라인도 비례하여 두꺼워지도록)
      if (this.viewerOutlineEffect && this.selectedMesh) {
        const baseStrength = Number(VIEWER_CONFIG.visuals.outline?.edgeStrength ?? 5.0);
        const zoomFactor = this.currentZoomPercent / 100;
        // 너무 얇거나 두꺼워지지 않도록 0.3x ~ 3.0x 범위로 클램프
        const clampedFactor = Math.max(0.3, Math.min(3.0, zoomFactor));
        this.viewerOutlineEffect.edgeStrength = baseStrength * clampedFactor;
      }
      if (this.viewerComposer) {
        this.viewerComposer.render(delta);
      } else if (this.menuComposer) {
        this.menuComposer.render();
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

    return {
      fps: this.currentFPS,
      frameTime: this.currentFrameTime,
      triangles: info?.render.triangles ?? 0,
      calls: info?.render.calls ?? 0,
      geometries: info?.memory.geometries ?? 0,
      textures: info?.memory.textures ?? 0,
      programs: (info as any)?.programs?.length ?? 0,
      lines: info?.render.lines ?? 0,
      points: info?.render.points ?? 0,
      resolution: `${w}x${h} (${Math.round(dpr * 10) / 10}x)`
    };
  }

  // Utils for animations
  updateJointAnimations() {
    const now = performance.now();
    this.JOINT_CONFIG.forEach(config => {
      const obj = this.loadedJoints[config.id]; if (!obj) return;
      const anim = this.jointAnimations[config.id]; const axis = config.axis as 'x' | 'y' | 'z';
      if (anim) {
        const elapsed = now - anim.startTime;
        if (anim.isGesture) {
          if (elapsed > 200) {
            const fadeProgress = (elapsed - 200) / 500;
            if (fadeProgress >= 1) { if (this.jointRings[config.id]) this.jointRings[config.id].visible = false; delete this.jointAnimations[config.id]; }
            else if (this.jointRings[config.id]) { (this.jointRings[config.id].material as any).opacity = (VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0) * (1 - fadeProgress); }
          } else { if (this.jointRings[config.id]) (this.jointRings[config.id].material as any).opacity = VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0; }
        } else {
          const progress = Math.min(elapsed / anim.duration, 1.0);
          if (anim.showRing && this.jointRings[config.id]) {
            const maxTargetOpacity = VIEWER_CONFIG.visuals.joint_rings.opacity || 1.0; let currentAlpha = 0;
            if (progress < 0.2) currentAlpha = (progress / 0.2) * maxTargetOpacity; else if (progress > 0.8) currentAlpha = ((1.0 - progress) / 0.2) * maxTargetOpacity; else currentAlpha = maxTargetOpacity;
            (this.jointRings[config.id].material as any).opacity = currentAlpha;
          }
          if (elapsed >= anim.duration) { obj.rotation[axis] = anim.endRad; if (anim.showRing && this.jointRings[config.id] && !VIEWER_CONFIG.visuals.debug) { this.jointRings[config.id].visible = false; (this.jointRings[config.id].material as any).opacity = 0; } delete this.jointAnimations[config.id]; return; }
          const timeProgress = elapsed / anim.duration;
          const easedProgress = gsap.parseEase("expo.inOut")(timeProgress);
          obj.rotation[axis] = anim.startRad + (anim.endRad - anim.startRad) * easedProgress; return;
        }
      }
      const targetDeg = this.logicalTargets[config.id];
      if (targetDeg !== undefined) {
        const targetRad = toRad(targetDeg); const currentRad = obj.rotation[axis]; const diff = targetRad - currentRad;
        if (Math.abs(diff) > 0.0001) obj.rotation[axis] += diff * 0.1; else obj.rotation[axis] = targetRad;
      }
    });
  }

  updateSelectionFades(delta: number) {
    if (this.selectionFades.size === 0) return; const speed = 1.0 / this.SELECTION_FADE_DURATION;
    for (const [uuid, data] of this.selectionFades.entries()) {
      const { mesh, target, current } = data; let next = current;
      if (target > current) next = Math.min(target, current + speed * delta); else next = Math.max(target, current - speed * delta);
      data.current = next; mesh.userData.selectionWeight = next;
      const baseColor = new THREE.Color(this.selectionColor);
      // 그림자 영역이 백화(Whiteout)되지 않고 선명한 그린 틴트를 유지하도록 emissive 강도를 0.25로 조정
      const intensity = this.selectionAlpha * next * 0.25;
      baseColor.multiplyScalar(intensity);
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((mat: any) => { if (mat?.emissive) mat.emissive.copy(baseColor); });
      } else if (mesh.material?.emissive) {
        mesh.material.emissive.copy(baseColor);
      }
      if ((target === 0 && next === 0) || (target === 1 && next === 1)) this.selectionFades.delete(uuid);
    }
  }

  updateMenuGlowAnimations() {
    if (this.menuHoverFades.size === 0) return; const now = performance.now(); const keysToDelete = [];
    const maxIntensity = typeof VIEWER_CONFIG.visuals.menu_glow?.intensity === 'number' ? VIEWER_CONFIG.visuals.menu_glow.intensity : parseFloat(String(VIEWER_CONFIG.visuals.menu_glow?.intensity || '10.0'));
    for (const [uuid, data] of this.menuHoverFades.entries()) {
      const { mesh, start, target, startTime, color } = data; const elapsed = now - startTime; let progress = elapsed / this.MENU_FADE_DURATION; if (progress > 1.0) progress = 1.0;
      const currentIntensity = start + (target - start) * progress; const sideMat = mesh.material[1];
      if (sideMat) {
        sideMat.emissiveIntensity = currentIntensity; const glowColor = new THREE.Color(color); sideMat.emissive.copy(glowColor);
        let tintRatio = currentIntensity / maxIntensity; if (tintRatio < 0) tintRatio = 0; if (tintRatio > 1) tintRatio = 1;
        const baseColor = new THREE.Color(0xffffff); sideMat.color.copy(baseColor).lerp(glowColor, tintRatio * 0.5);
      }
      if (progress >= 1.0) { keysToDelete.push(uuid); }
    }
    keysToDelete.forEach(key => this.menuHoverFades.delete(key));
  }

  checkRaycast(normalizedX: number, normalizedY: number) {
    if (this.selectableNodeNames.length === 0) return null;
    const ndcX = ((1 - normalizedX) * 2) - 1;
    const ndcY = -(normalizedY * 2) + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const intersects = this.raycaster.intersectObjects(this.modelGroup.children, true);

    for (const hit of intersects) {
      // 히트된 메쉬에서 위로 올라가며 직속 *_joint와 그 아래 직계 자식(partRoot)을 찾음
      let curr: THREE.Object3D | null = hit.object;
      let partRoot: THREE.Object3D = hit.object;

      while (curr && curr !== this.modelGroup) {
        if (curr.name.endsWith('_joint')) {
          const baseName = curr.name.replace(/_joint$/, '');

          // 유효한 관절이고, 클릭한 파츠가 'baseName' 또는 'baseName_*' 규칙에 맞는지 확인
          const isValidPart =
            partRoot.name === baseName || partRoot.name.startsWith(`${baseName}_`);

          if (this.selectableNodeNames.includes(baseName) && isValidPart) {
            // 'hand_a', 'hand_b' 등을 집었더라도 항상 대표 객체인 'hand'를 반환 (일관성 유지)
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
    const intersects = this.menuRaycaster.intersectObjects(this.menuGroup.children, false); if (intersects.length > 0) return intersects[0].object; return null;
  }

  playMenuIntroAnimation() {
    this.isIntroAnimating = true;
    const startCamPos = new THREE.Vector3(0, 12, 2);
    const endCamPos = this.targetCamPos.clone();
    const startLookAt = new THREE.Vector3(0, -12, -5);
    const startZoom = 4.0;
    const endZoom = 1.0;

    this.camera.position.copy(startCamPos); this.introCameraLookAt.copy(startLookAt); this.camera.zoom = startZoom; this.camera.updateProjectionMatrix();

    const items = this.menuGroup.children.filter(c => c.userData.isMenuItem); const totalItems = items.length;
    const staggerTime = 0.12; const animDuration = 1.2;
    const startItems = Math.floor(totalItems * (2 / 3)); const cameraStartTime = startItems * staggerTime;
    const cameraDuration = ((totalItems - 1) * staggerTime + animDuration) - cameraStartTime;

    let camProxy = { p: 0 };
    gsap.to(camProxy, {
      p: 1, duration: cameraDuration, delay: cameraStartTime, ease: "expo.inOut",
      onUpdate: () => {
        this.camera.position.lerpVectors(startCamPos, endCamPos, camProxy.p);
        const currentEndLookAt = new THREE.Vector3(0, this.camera.position.y, -5);
        this.introCameraLookAt.lerpVectors(startLookAt, currentEndLookAt, camProxy.p);
        this.camera.zoom = startZoom + (endZoom - startZoom) * camProxy.p;
        this.camera.updateProjectionMatrix();
      },
      onComplete: () => {
        this.camera.position.copy(endCamPos); this.camera.zoom = endZoom; this.camera.updateProjectionMatrix();
        this.isIntroAnimating = false; this.isFirstMenuLoad = false;
      }
    });

    items.forEach((item, i) => {
      let itemProxy = { p: 0 }; const order = (totalItems - 1) - i;
      item.position.copy(item.userData.offsetPos);
      const materials: any[] = Array.isArray((item as THREE.Mesh).material) ? (item as THREE.Mesh).material as any[] : [(item as THREE.Mesh).material];
      materials.forEach((mat: any) => { if (mat) mat.opacity = 0; });

      gsap.to(itemProxy, {
        p: 1, duration: animDuration, delay: order * staggerTime, ease: "back.out(1.70158)",
        onUpdate: () => {
          item.position.lerpVectors(item.userData.offsetPos, item.userData.finalPos, itemProxy.p);
          materials.forEach((mat: any) => { if (mat) mat.opacity = itemProxy.p; });
        }
      });
    });
  }

  // Fade effects
  registerFade(mesh: any, targetWeight: number) {
    if (!this.selectionFades.has(mesh.uuid)) { this.selectionFades.set(mesh.uuid, { mesh: mesh, current: mesh.userData.selectionWeight || 0, target: targetWeight }); }
    else { this.selectionFades.get(mesh.uuid).target = targetWeight; }
  }

  registerMenuFade(mesh: any, targetIntensity: number, colorHex: string | number) {
    if (!mesh) return; let startIntensity = 0; const sideMat = mesh.material[1]; if (sideMat) { startIntensity = sideMat.emissiveIntensity; }
    this.menuHoverFades.set(mesh.uuid, { mesh: mesh, startTime: performance.now(), start: startIntensity, target: targetIntensity, color: colorHex });
  }

  updateMenuHoverEffect(targetMesh: any) {
    const glowConfig = VIEWER_CONFIG.visuals.menu_glow || { color: "#00a141", intensity: 10.0 };
    const maxIntensity = typeof glowConfig.intensity === 'number' ? glowConfig.intensity : parseFloat(String(glowConfig.intensity));
    if (this.currentHoverMesh && this.currentHoverMesh !== targetMesh) { this.registerMenuFade(this.currentHoverMesh, 0.0, glowConfig.color); }
    if (targetMesh) {
      if (this.currentHoverMesh !== targetMesh) {
        this.registerMenuFade(targetMesh, maxIntensity, glowConfig.color);
        if (targetMesh.userData.scrambler && targetMesh.userData.originalName) { targetMesh.userData.scrambler.setText(targetMesh.userData.originalName); }
        this.currentHoverMesh = targetMesh;
      }
    } else { this.currentHoverMesh = null; }
  }

  getPartMeshes(targetObj: THREE.Object3D | null): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    if (!targetObj) return meshes;

    // targetObj의 부모를 따라 올라가서 정확한 *_joint 객체와 baseName을 찾음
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

    // jointObj의 직계 자식 중 'baseName' 이거나 'baseName_'으로 시작하는 모든 파츠 수집
    jointObj.children.forEach(child => {
      // 다른 하위 관절(*_joint)은 제외
      if (child.name.endsWith('_joint')) return;

      if (child.name === baseName || child.name.startsWith(`${baseName}_`)) {
        child.traverse((node: any) => {
          if (node.isMesh) {
            // 조인트 링(TorusGeometry)이나 바닥 판(ShaderMaterial) 제외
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
        // 이전 선택 파츠들의 그린 틴트 해제
        if (this.selectedMesh) {
          const prevMeshes = this.getPartMeshes(this.selectedMesh);
          prevMeshes.forEach(m => this.registerFade(m, 0));
        }

        // 새 선택 파츠(hand + hand_parts) 등록 및 그린 틴트 적용
        this.selectedMesh = hitMesh;
        const targetMeshes = this.getPartMeshes(this.selectedMesh);
        targetMeshes.forEach(m => this.registerFade(m, 1));

        // pmndrs OutlineEffect에 형제 메쉬 배열 전체 등록 (하나의 합쳐진 외곽선으로 글로우 처리됨)
        if (this.viewerOutlineEffect) {
          this.viewerOutlineEffect.selection.clear();
          this.viewerOutlineEffect.selection.set(targetMeshes);
        }

        // 레거시 OutlinePass 호환 유지
        if (this.outlinePass) {
          this.outlinePass.selectedObjects = targetMeshes;
        }

        const displayName = hitMesh.name.replace('_joint', '').replace(/_/g, ' ').toUpperCase();
        store.setSelectedPart(displayName);
      }
    } else {
      if (this.selectedMesh) {
        const prevMeshes = this.getPartMeshes(this.selectedMesh);
        prevMeshes.forEach(m => this.registerFade(m, 0));
        this.selectedMesh = null;
        if (this.viewerOutlineEffect) this.viewerOutlineEffect.selection.clear();
        if (this.outlinePass) this.outlinePass.selectedObjects = [];
        store.setSelectedPart("Ready");
      }
    }
  }

  // Animation Transition Wait Loop
  waitForScrollAndPop() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'autoScroll') return;
    const Y_STEP = -0.7; const THETA_STEP = 0.6;
    const idealRotY = -(this.targetScrollIndex * THETA_STEP); const idealPosY = -(this.targetScrollIndex * Y_STEP);
    const distRot = Math.abs(this.menuGroup.rotation.y - idealRotY); const distPos = Math.abs(this.menuGroup.position.y - idealPosY);

    if (distRot < 0.01 && distPos < 0.01) {
      this.menuGroup.rotation.y = idealRotY; this.menuGroup.position.y = idealPosY; this.transitionData.mode = 'toViewer'; this.scene.attach(this.transitionData.mesh);
      this.transitionData.startWorldPos.copy(this.transitionData.mesh.position); this.transitionData.startWorldRot.copy(this.transitionData.mesh.quaternion); this.transitionData.startWorldScale.copy(this.transitionData.mesh.scale);
      this.animateTransitionToViewer();
    } else { requestAnimationFrame(this.waitForScrollAndPop.bind(this)); }
  }

  animateTransitionToViewer() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'toViewer') return;
    const targetPos = new THREE.Vector3(0, 0, -2.5); const targetQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI); const targetScale = new THREE.Vector3(4, 4, 4);
    let proxy = { p: 0 };
    gsap.to(proxy, {
      p: 1, duration: this.transitionData.duration / 1000, ease: "expo.inOut",
      onUpdate: () => {
        const eased = proxy.p;
        this.transitionData.mesh.position.lerpVectors(this.transitionData.startWorldPos, targetPos, eased); this.transitionData.mesh.quaternion.slerpQuaternions(this.transitionData.startWorldRot, targetQuat, eased); this.transitionData.mesh.scale.lerpVectors(this.transitionData.startWorldScale, targetScale, eased);
        const flashFactor = Math.pow(eased, 4); this.bloomPass.strength = 0.2 + (3.0 - 0.2) * flashFactor;
        this.transitionData.mesh.traverse((child: any) => { if (child.isMesh) { const materials = Array.isArray(child.material) ? child.material : [child.material]; materials.forEach((m: any) => { m.emissive.set(0xffffff); m.emissiveIntensity = flashFactor * 20; }); } });
        this.menuGroup.traverse((child: any) => { if (child.isMesh) { const materials = Array.isArray(child.material) ? child.material : [child.material]; materials.forEach((m: any) => { m.emissive.set(0xffffff); m.emissiveIntensity = flashFactor * 20; }); } });
      },
      onComplete: () => {
        this.transitionData.isActive = false;
        if (window.viewerController) {
          window.viewerController.switchToViewer(this.transitionData.meshId, this.transitionData.meshName);
        }
      }
    });
  }

  animateTransitionToMenu() {
    if (!this.transitionData.isActive || this.transitionData.mode !== 'toMenu') return;
    const tempObj = new THREE.Object3D();
    tempObj.position.copy(this.transitionData.targetLocalPos); tempObj.rotation.copy(this.transitionData.targetLocalRot); tempObj.scale.copy(this.transitionData.targetLocalScale);
    this.menuGroup.add(tempObj); this.menuGroup.updateMatrixWorld(true);
    const targetWorldPos = new THREE.Vector3(); tempObj.getWorldPosition(targetWorldPos);
    const targetWorldQuat = new THREE.Quaternion(); tempObj.getWorldQuaternion(targetWorldQuat);
    const targetWorldScale = new THREE.Vector3(); tempObj.getWorldScale(targetWorldScale);
    this.menuGroup.remove(tempObj);

    let proxy = { p: 0 };
    gsap.to(proxy, {
      p: 1, duration: this.transitionData.duration / 1000, ease: "expo.inOut",
      onUpdate: () => {
        const eased = proxy.p;
        this.transitionData.mesh.position.lerpVectors(this.transitionData.startWorldPos, targetWorldPos, eased); this.transitionData.mesh.quaternion.slerpQuaternions(this.transitionData.startWorldRot, targetWorldQuat, eased); this.transitionData.mesh.scale.lerpVectors(this.transitionData.startWorldScale, targetWorldScale, eased);
        const flashFactor = Math.pow(1.0 - eased, 4); this.bloomPass.strength = 0.2 + (3.0 - 0.2) * flashFactor;
        this.transitionData.mesh.traverse((child: any) => { if (child.isMesh) { const materials = Array.isArray(child.material) ? child.material : [child.material]; materials.forEach((m: any) => { m.emissiveIntensity = flashFactor * 20; if (eased >= 1.0) { m.emissive.set(0x000000); } }); } });
        this.menuGroup.traverse((child: any) => { if (child.isMesh) { const materials = Array.isArray(child.material) ? child.material : [child.material]; materials.forEach((m: any) => { m.emissiveIntensity = flashFactor * 20; if (eased >= 1.0) { m.emissive.set(0x000000); } }); } });
      },
      onComplete: () => { this.transitionData.isActive = false; this.menuGroup.attach(this.transitionData.mesh); this.transitionData.mesh.position.copy(this.transitionData.targetLocalPos); this.transitionData.mesh.rotation.copy(this.transitionData.targetLocalRot); this.transitionData.mesh.scale.copy(this.transitionData.targetLocalScale); this.transitionData.meshId = null; }
    });
  }

  startTransitionToViewer(mesh: any) {
    if (this.isTransitioning || this.transitionData.isActive) return;
    this.transitionData.isActive = true; this.transitionData.mode = 'autoScroll';
    this.transitionData.meshId = mesh.userData.id; this.transitionData.meshName = mesh.userData.name; this.transitionData.mesh = mesh;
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
    this.currentModelRoot = null;
    this.JOINT_CONFIG = []; this.selectableNodeNames = []; this.selectedMesh = null; this.selectionFades.clear();
    if (this.viewerOutlineEffect) this.viewerOutlineEffect.selection.clear();
    if (this.outlinePass) this.outlinePass.selectedObjects = [];
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
    for (let key in this.loadedJoints) delete this.loadedJoints[key];
    for (let key in this.jointRings) { if (this.jointRings[key].geometry) this.jointRings[key].geometry.dispose(); if ((this.jointRings[key] as any).material) (this.jointRings[key] as any).material.dispose(); delete this.jointRings[key]; }
    for (let key in this.logicalTargets) delete this.logicalTargets[key];
    for (let key in this.jointAnimations) delete this.jointAnimations[key];
    this.isResetSequenceActive = false;
  }

  mapRangeClamped(value: number, inMin: number, inMax: number, outMin: number, outMax: number) {
    const trueMin = Math.min(inMin, inMax); const trueMax = Math.max(inMin, inMax); const clampedVal = Math.max(trueMin, Math.min(trueMax, value));
    if (Math.abs(inMax - inMin) < 0.0001) return outMin; return (clampedVal - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
  }

  getDynamicLimits(config: any) {
    if (!config.limits) return null;
    let curMin = config.limits[0]; let curMax = config.limits[1];
    if (config.constraint && config.constraint.target) {
      const targetConfig = this.JOINT_CONFIG.find(j => j.id === config.constraint.target);
      if (targetConfig) {
        const targetVal = this.logicalTargets[targetConfig.id] ?? 0; const c = config.constraint;
        if (c.minRef) curMin = this.mapRangeClamped(targetVal, c.minRef.src[0], c.minRef.src[1], c.minRef.dst[0], c.minRef.dst[1]);
        if (c.maxRef) curMax = this.mapRangeClamped(targetVal, c.maxRef.src[0], c.maxRef.src[1], c.maxRef.dst[0], c.maxRef.dst[1]);
      }
    }
    return [Math.max(config.limits[0], curMin), Math.min(config.limits[1], curMax)];
  }

  controlJointWithGesture(jointId: string, deltaVal: number) {
    const config = this.JOINT_CONFIG.find(j => j.id === jointId); if (!config) return;
    const obj = this.loadedJoints[jointId]; if (!obj) return;
    let currentTargetDeg = this.logicalTargets[jointId] !== undefined ? this.logicalTargets[jointId] : toDeg(obj.rotation[config.axis as 'x' | 'y' | 'z']);
    let nextDeg = currentTargetDeg + deltaVal; const dynamicLimits = this.getDynamicLimits(config);
    if (dynamicLimits) { const [min, max] = dynamicLimits; if (nextDeg < min) nextDeg = min; if (nextDeg > max) nextDeg = max; }
    this.logicalTargets[jointId] = nextDeg;
    if (this.jointRings[jointId] && !VIEWER_CONFIG.visuals.debug) {
      this.jointRings[jointId].visible = true; (this.jointRings[jointId].material as any).opacity = 0.8;
      if (!this.jointAnimations[jointId]) { this.jointAnimations[jointId] = { startTime: performance.now(), duration: 500, isGesture: true }; }
      else { this.jointAnimations[jointId].startTime = performance.now(); this.jointAnimations[jointId].isGesture = true; }
    }
  }

  resetAllJoints() {
    const now = performance.now();
    this.JOINT_CONFIG.forEach(config => {
      const obj = this.loadedJoints[config.id]; if (!obj) return;
      let currentDeg = this.logicalTargets[config.id] ?? 0; let targetDeg = 0;
      const limits = this.getDynamicLimits(config); if (limits === null) targetDeg = Math.round(currentDeg / 360) * 360; else targetDeg = 0;
      this.logicalTargets[config.id] = targetDeg;
      this.jointAnimations[config.id] = { startTime: now, startRad: obj.rotation[config.axis as 'x' | 'y' | 'z'], endRad: toRad(targetDeg), duration: 2000, showRing: false };
      if (this.jointRings[config.id] && !VIEWER_CONFIG.visuals.debug) this.jointRings[config.id].visible = false;
    });
  }
}

export const threeEngine = new ThreeEngine();

// Window reference mapping for callbacks
declare global { interface Window { viewerController: any; } }
