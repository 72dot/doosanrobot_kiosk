"use client";

import { useEffect, useRef } from 'react';
import { Preloader } from '@/components/Preloader';
import { Header } from '@/components/Header';
import { Overlay } from '@/components/Overlay';
import { StatusPanel } from '@/components/StatusPanel';
import { Controls } from '@/components/Controls';
import { WebcamPreview } from '@/components/WebcamPreview';
import { threeEngine } from '@/lib/three-engine';

export default function Home() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      threeEngine.init(containerRef.current);
    }

    const KIOSK_MODE = false;
    const camPreview = document.getElementById("cam-preview") as HTMLVideoElement | null;
    if (KIOSK_MODE) {
      document.body.style.cursor = "none";
      if (camPreview) camPreview.style.visibility = "hidden"; // 비디오만 숨김, 캔버스(랜드마크)는 유지
    }

    return () => {
      threeEngine.dispose();
      if (KIOSK_MODE) {
        document.body.style.cursor = "auto";
        if (camPreview) camPreview.style.visibility = "visible";
      }
    };
  }, []);

  return (
    <main className="w-full h-screen overflow-hidden bg-[var(--color3)]">
      {/* 3D 뷰어 캔버스 컨테이너 */}
      <div ref={containerRef} className="absolute top-0 left-0 w-full h-full" />

      {/* 상태 로딩 UI */}
      <Preloader />

      {/* 오버레이 통합 컨텐츠 */}
      <div id="ui-content" className="w-full h-full">
        <Overlay />
        <Header />
        <Controls />
        <StatusPanel />
        <WebcamPreview />
      </div>
    </main>
  );
}
