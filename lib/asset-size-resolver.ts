import { ASSETS_BASE_URL, VIEWER_CONFIG } from './config';

export interface MenuLoadingTargets {
  coreTarget: number;
  envTarget: number;
  robotsTarget: number;
  details: {
    coreBytes: number;
    envBytes: number;
    robotsBytes: number;
    totalBytes: number;
  };
}

class AssetSizeResolver {
  private sizeCache = new Map<string, number>();
  private menuTargetsCache: MenuLoadingTargets | null = null;

  // 정적 폴백 기본 크기 (네트워크 오류, 오프라인, CORS 헤더 누락 시 사용)
  private readonly FALLBACK_SIZES = {
    mediapipeWasm: 8689767,
    mediapipeModel: 8373440,
    dracoWasm: 620000,
    jsBundleBase: 1200000,
    envmapHdr: 1613605,
    robotWebpAverage: 450000,
    robotGlbDefault: 2200000
  };

  /**
   * 단일 리소스의 Content-Length를 HTTP HEAD 요청으로 비동기 측정
   */
  async fetchContentLength(url: string, timeoutMs = 1200): Promise<number | null> {
    if (this.sizeCache.has(url)) {
      return this.sizeCache.get(url)!;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(url, {
        method: 'HEAD',
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.ok) {
        const lenStr = res.headers.get('content-length');
        if (lenStr) {
          const bytes = parseInt(lenStr, 10);
          if (!isNaN(bytes) && bytes > 0) {
            this.sizeCache.set(url, bytes);
            return bytes;
          }
        }
      }
    } catch {
      // 네트워크 타임아웃 또는 CORS 등으로 인한 실패 시 null 반환
    }
    return null;
  }

  /**
   * 메뉴 모드 3단계 에셋의 실제 용량을 병렬 실측하여 목표 % 구간을 동적 계산
   */
  async resolveMenuLoadingTargets(forceRefresh = false): Promise<MenuLoadingTargets> {
    if (this.menuTargetsCache && !forceRefresh) {
      return this.menuTargetsCache;
    }

    const wasmUrl = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm/vision_wasm_internal.wasm";
    const modelUrl = "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";
    const envUrl = `${VIEWER_CONFIG.envPath}${VIEWER_CONFIG.envFile}`;
    const catalogUrl = `${VIEWER_CONFIG.modelPath}DOOSAN_catalog.json`;

    // 1. Core Engine 및 Environment HEAD 요청 병렬 전송
    const coreTasks = Promise.all([
      this.fetchContentLength(wasmUrl).then(v => v ?? this.FALLBACK_SIZES.mediapipeWasm),
      this.fetchContentLength(modelUrl).then(v => v ?? this.FALLBACK_SIZES.mediapipeModel)
    ]);

    const envTask = this.fetchContentLength(envUrl).then(v => v ?? this.FALLBACK_SIZES.envmapHdr);

    // 2. Robots 카탈로그 조회 및 각 모델 이미지 목록 병렬 측정
    const robotsTask = (async () => {
      let catalogBytes = 1200;
      let robotIds: string[] = [];

      try {
        const catRes = await fetch(catalogUrl);
        if (catRes.ok) {
          const catLen = catRes.headers.get('content-length');
          if (catLen) catalogBytes = parseInt(catLen, 10) || 1200;
          const raw = await catRes.json();
          const list = Array.isArray(raw) ? raw : (raw.robots || []);
          robotIds = Array.from(new Set(list.map((r: any) => r.id).filter(Boolean))) as string[];
        }
      } catch {
        robotIds = ['HDT1000', 'HH4E', 'HH7', 'UH012', 'UH020', 'HH030L', 'UH035'];
      }

      if (robotIds.length === 0) {
        robotIds = ['HDT1000', 'HH4E', 'HH7', 'UH012', 'UH020', 'HH030L', 'UH035'];
      }

      const imgTasks = robotIds.map(id => {
        const imgUrl = `${ASSETS_BASE_URL}textures/${id}.webp`;
        return this.fetchContentLength(imgUrl).then(v => v ?? this.FALLBACK_SIZES.robotWebpAverage);
      });

      const imgSizes = await Promise.all(imgTasks);
      const totalImagesBytes = imgSizes.reduce((sum, s) => sum + s, 0);
      return catalogBytes + totalImagesBytes;
    })();

    // 3. 3단계 리소스 바이트 합산
    const [[wasmMb, modelMb], envBytes, robotsBytes] = await Promise.all([
      coreTasks,
      envTask,
      robotsTask
    ]);

    const coreBytes = wasmMb + modelMb + this.FALLBACK_SIZES.dracoWasm + this.FALLBACK_SIZES.jsBundleBase;
    const totalBytes = coreBytes + envBytes + robotsBytes;

    // 4. 용량 비례 목표 % 계산
    let rawCorePct = Math.round((coreBytes / totalBytes) * 100);
    let rawEnvPct = Math.round(((coreBytes + envBytes) / totalBytes) * 100);

    // 최소/최대 안전 범위 클램핑 (UI 시각적 어색함 방지)
    const coreTarget = Math.max(35, Math.min(82, rawCorePct));
    const envTarget = Math.max(coreTarget + 5, Math.min(94, rawEnvPct));
    const robotsTarget = 100;

    const result: MenuLoadingTargets = {
      coreTarget,
      envTarget,
      robotsTarget,
      details: {
        coreBytes,
        envBytes,
        robotsBytes,
        totalBytes
      }
    };

    console.info(`[AssetSizeResolver] Dynamic Loading Ratios: Core=${coreTarget}% (${(coreBytes / 1024 / 1024).toFixed(1)}MB), Env=${envTarget}% (${(envBytes / 1024 / 1024).toFixed(1)}MB), Robots=100% (${(robotsBytes / 1024 / 1024).toFixed(1)}MB) | Total=${(totalBytes / 1024 / 1024).toFixed(1)}MB`);

    this.menuTargetsCache = result;
    return result;
  }

  /**
   * 뷰어 모드 로딩 시 로봇 GLB 파일의 Content-Length 조회
   */
  async getModelAssetSize(modelId: string): Promise<number> {
    const glbUrl = `${VIEWER_CONFIG.modelPath}${modelId}.glb`;
    const size = await this.fetchContentLength(glbUrl);
    return size ?? this.FALLBACK_SIZES.robotGlbDefault;
  }
}

export const assetSizeResolver = new AssetSizeResolver();
