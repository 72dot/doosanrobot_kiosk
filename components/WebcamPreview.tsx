"use client";

import { useEffect, useRef } from 'react';
import { appController } from '../lib/app-controller';
import { useViewerStore } from '../store/useViewerStore';

export function WebcamPreview() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { isOverlayOpen } = useViewerStore();

  useEffect(() => {
    if (videoRef.current && canvasRef.current) {
      appController.init(videoRef.current, canvasRef.current);
    }
  }, []);

  return (
    <>
      <video
        ref={videoRef}
        id="cam-preview"
        className="flip absolute bottom-[30px] right-[30px] bg-transparent backdrop-blur-[10px] saturate-120 grayscale border border-white mix-blend-multiply w-[320px] rounded-[10px] shadow-glass z-[100]"
        autoPlay playsInline muted
      />
      <canvas
        ref={canvasRef}
        id="output-canvas"
        className="flip absolute top-0 left-0 w-full h-full z-[1000] pointer-events-none"
        style={{ opacity: isOverlayOpen ? 0 : 1 }}
      />
    </>
  );
}
