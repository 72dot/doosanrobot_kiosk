"use client";

import { useEffect, useRef } from 'react';
import { Preloader } from '@/components/Preloader';
import { Header } from '@/components/Header';
import { Overlay } from '@/components/Overlay';
import { StatusPanel } from '@/components/StatusPanel';
import { WebcamPreview } from '@/components/WebcamPreview';
import { threeEngine } from '@/lib/three-engine';

export default function Home() {
  const containerRef = useRef<HTMLDivElement>(null);
  const handContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      threeEngine.init(containerRef.current, handContainerRef.current);
    }

    const KIOSK_MODE = true;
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
      {/* 3D 뷰어 캔버스 컨테이너 (z-0) */}
      <div ref={containerRef} className="absolute top-0 left-0 w-full h-full z-0" />

      {/* 상태 로딩 UI */}
      <Preloader />

      {/* 오버레이 통합 컨텐츠 */}
      <div id="ui-content" className="w-full h-full">
        <Overlay />
        <Header />
        <StatusPanel />
        <WebcamPreview />
      </div>

      {/* 홀로핸드 3D 전용 투명 캔버스 컨테이너 (z-[1000] - 항상 최상단) */}
      <div
        ref={handContainerRef}
        id="holo-hand-container"
        className="absolute top-0 left-0 w-full h-full z-[1000] pointer-events-none"
      />
    </main>
  );
}
