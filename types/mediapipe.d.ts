declare module '@mediapipe/tasks-vision' {
  export class GestureRecognizer {
    static createFromOptions(resolver: any, options: any): Promise<GestureRecognizer>;
    static HAND_CONNECTIONS: any;
    recognizeForVideo(video: any, timestamp: number): any;
  }
  export class FilesetResolver {
    static forVisionTasks(path: string): Promise<any>;
  }
  export class DrawingUtils {
    constructor(ctx: CanvasRenderingContext2D);
    drawConnectors(landmarks: any, connections: any, options?: any): void;
    drawLandmarks(landmarks: any, options?: any): void;
  }
}
