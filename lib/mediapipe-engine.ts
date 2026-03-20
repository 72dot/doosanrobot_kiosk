import { GestureRecognizer, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

class LowPassFilter {
  y: number | null = null;
  s: number | null = null;
  reset(val: number) { this.y = val; this.s = val; }
  lastVal() { return this.y; }
  filter(val: number, alpha: number) {
      if (this.y === null) { this.s = val; this.y = val; } else { this.s = alpha * val + (1.0 - alpha) * this.s!; this.y = this.s; }
      return this.y;
  }
}

export class OneEuroFilter {
  minCutoff: number; beta: number; dcutoff: number;
  xFilter: LowPassFilter; dxFilter: LowPassFilter; tPrev: number | null;
  constructor(minCutoff = 1.0, beta = 0.0, dcutoff = 1.0) {
      this.minCutoff = minCutoff; this.beta = beta; this.dcutoff = dcutoff;
      this.xFilter = new LowPassFilter(); this.dxFilter = new LowPassFilter(); this.tPrev = null;
  }
  filter(x: number, t: number): number {
      if (this.tPrev === null) { this.tPrev = t; this.xFilter.reset(x); this.dxFilter.reset(0); return x; }
      const dt = t - this.tPrev; this.tPrev = t;
      if (dt <= 0) return this.xFilter.lastVal() || x;
      const dx = (x - this.xFilter.lastVal()!) / dt;
      const edx = this.dxFilter.filter(dx, this.alpha(dt, this.dcutoff));
      const cutoff = this.minCutoff + this.beta * Math.abs(edx);
      return this.xFilter.filter(x, this.alpha(dt, cutoff))!;
  }
  alpha(dt: number, cutoff: number) { const tau = 1.0 / (2 * Math.PI * cutoff); return 1.0 / (1.0 + tau / dt); }
}

export class MultiLandmarkSmoother {
  filters: { x: OneEuroFilter, y: OneEuroFilter, z: OneEuroFilter }[] = [];
  constructor() {
      for (let i = 0; i < 21; i++) { this.filters.push({ x: new OneEuroFilter(1.5, 5.0, 1.0), y: new OneEuroFilter(1.5, 5.0, 1.0), z: new OneEuroFilter(1.5, 5.0, 1.0) }); }
  }
  smooth(landmarks: any[], time: number) {
      if (!landmarks) return null;
      return landmarks.map((lm, i) => { const f = this.filters[i]; return { x: f.x.filter(lm.x, time), y: f.y.filter(lm.y, time), z: f.z.filter(lm.z, time), visibility: lm.visibility }; });
  }
}

export class MediaPipeEngine {
  private gestureRecognizer: GestureRecognizer | null = null;
  private drawingUtils: DrawingUtils | null = null;
  public smoothers = { "Left": new MultiLandmarkSmoother(), "Right": new MultiLandmarkSmoother() };
  private isLoaded = false;
  private canvasCtx: CanvasRenderingContext2D | null = null;

  async load(onProgress: (p: number) => void) {
      const _warn = console.warn;
      const _error = console.error;
      const _log = console.log;

      console.warn = (...args: any[]) => {
        const msg = args.join(' ');
        if (msg.includes('XNNPACK') || msg.includes('OpenGL') || msg.includes('Hand Gesture') || msg.includes('RGBELoader')) return;
        _warn(...args);
      };
      console.error = (...args: any[]) => {
        const msg = args.join(' ');
        if (msg.includes('XNNPACK') || msg.includes('OpenGL') || msg.includes('Hand Gesture') || msg.includes('RGBELoader')) return;
        _error(...args);
      };
      console.log = (...args: any[]) => {
        const msg = args.join(' ');
        if (msg.includes('XNNPACK') || msg.includes('OpenGL') || msg.includes('Hand Gesture') || msg.includes('RGBELoader')) return;
        _log(...args);
      };

      let progress = 0; 
      const interval = setInterval(() => { progress = Math.min(progress + 5, 90); onProgress(progress); }, 50);
      try {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
        this.gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
            baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task", delegate: "GPU" },
            runningMode: "VIDEO", numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4
        });
        clearInterval(interval); 
        onProgress(100);
        this.isLoaded = true;
      } catch (e) {
        clearInterval(interval);
        console.error("MediaPipe load failed", e);
        throw e;
      }
  }

  setCanvasContext(ctx: CanvasRenderingContext2D) {
      this.canvasCtx = ctx;
      this.drawingUtils = new DrawingUtils(ctx);
  }

  getRecognizer() {
      return this.gestureRecognizer;
  }

  getDrawingUtils() {
      return this.drawingUtils;
  }

  isReady() {
      return this.isLoaded;
  }
  
  clearSmoothers() {
      this.smoothers = { "Left": new MultiLandmarkSmoother(), "Right": new MultiLandmarkSmoother() };
  }
}

export const mediaPipeEngine = new MediaPipeEngine();
