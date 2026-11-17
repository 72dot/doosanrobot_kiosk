"use client";

import { useEffect, useRef, useState } from 'react';
import { useViewerStore } from '../store/useViewerStore';
import { TextScramble } from '../lib/text-scramble';
import { threeEngine, RenderStatsData } from '../lib/three-engine';

const toDeg = (rad: number) => (rad * 180 / Math.PI);

export function StatusPanel() {
  const { 
    appState, 
    targetRotationX, targetRotationY, targetRotationZ,
    targetZoomPercent, selectedPart, 
    gestureModeStr, gestureLeftStr, gestureRightStr,
    isRenderStatusOpen, toggleRenderStatus
  } = useViewerStore();

  const [renderStats, setRenderStats] = useState<RenderStatsData | null>(null);

  const partRef = useRef<HTMLSpanElement>(null);
  const modeRef = useRef<HTMLSpanElement>(null);
  const leftRef = useRef<HTMLSpanElement>(null);
  const rightRef = useRef<HTMLSpanElement>(null);

  const scramblers = useRef<{ part?: TextScramble, mode?: TextScramble, left?: TextScramble, right?: TextScramble }>({});

  // 'r' 키(및 ㄱ 한타) 토글 리스너
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.key === 'ㄱ' || e.key === 'ㄲ') {
        toggleRenderStatus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleRenderStatus]);

  // RENDER STATUS 열려있을 때 150ms마다 통계 갱신
  useEffect(() => {
    if (!isRenderStatusOpen) return;
    setRenderStats(threeEngine.getRenderStats());
    const timer = setInterval(() => {
      setRenderStats(threeEngine.getRenderStats());
    }, 150);
    return () => clearInterval(timer);
  }, [isRenderStatusOpen]);

  useEffect(() => {
    if (modeRef.current && !scramblers.current.mode) scramblers.current.mode = new TextScramble(modeRef.current);
    if (leftRef.current && !scramblers.current.left) scramblers.current.left = new TextScramble(leftRef.current);
    if (rightRef.current && !scramblers.current.right) scramblers.current.right = new TextScramble(rightRef.current);
  }, []);

  useEffect(() => {
    if (selectedPart && partRef.current) {
      if (!scramblers.current.part || scramblers.current.part.el !== partRef.current) {
        scramblers.current.part = new TextScramble(partRef.current);
      }
      scramblers.current.part.setText(selectedPart);
    }
  }, [selectedPart, appState]);
  useEffect(() => { if (gestureModeStr) scramblers.current.mode?.setText(gestureModeStr); }, [gestureModeStr]);
  useEffect(() => { if (gestureLeftStr) scramblers.current.left?.setText(gestureLeftStr); }, [gestureLeftStr]);
  useEffect(() => { if (gestureRightStr) scramblers.current.right?.setText(gestureRightStr); }, [gestureRightStr]);

  const year = new Date().getFullYear();

  return (
    <>
      <div id="robot-values" className="absolute bottom-[30px] left-[30px] text-[var(--color1)] text-[.7rem] p-[10px] pointer-events-none z-[100] w-[360px] rounded-[10px] border border-white/30 shadow-[0_8px_32px_rgba(0,0,0,0.1),_inset_0_1px_0_rgba(255,255,255,0.5)]" 
           style={{ background: 'linear-gradient(135deg, rgba(255, 240, 235, 0.3) 0%, rgba(255, 255, 255, 0.2) 50%, rgba(245, 235, 255, 0.3) 100%)', backdropFilter: 'blur(10px) saturate(1.2)' }}>
        
        {appState === 'VIEWER' && (
          <>
            <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] block">ROBOT STATUS</span>
            <div id="robot-col" className="grid grid-cols-[1fr_1fr_1fr] gap-[5px] mb-[10px]">
              <div><span className="label text-[var(--color4)] mr-[5px]">X Axis</span><span>{(-toDeg(targetRotationX)).toFixed(1)}</span>°</div>
              <div><span className="label text-[var(--color4)] mr-[5px]">Y Axis</span><span>{toDeg(targetRotationY).toFixed(1)}</span>°</div>
              <div><span className="label text-[var(--color4)] mr-[5px]">Z Axis</span><span>{(-toDeg(targetRotationZ)).toFixed(1)}</span>°</div>
            </div>
            <div id="robot-col" className="grid grid-cols-[1fr_1fr_1fr] gap-[5px] mb-[10px]">
              <div><span className="label text-[var(--color4)] mr-[5px]">ZOOM</span><span>{Math.round(targetZoomPercent)}</span>%</div>
              <div className="col-span-2"><span className="label text-[var(--color4)] mr-[5px]">PARTS</span><span ref={partRef}>Ready</span></div>
            </div>
          </>
        )}

        <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] block">HAND GESTURE</span>
        <div id="gesture-col" className="grid grid-cols-[1fr_1fr_1fr] gap-[5px]">
            <div><span className="label text-[var(--color4)] mr-[5px]">ACTION</span><span ref={modeRef}>Ready</span></div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">L <span className="material-symbols-outlined flip">hand_gesture</span></span>
              <span ref={leftRef} style={{color:'#00a141', fontWeight:'bold', fontSize:'0.65rem'}}>None</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">R <span className="material-symbols-outlined">hand_gesture</span></span>
              <span ref={rightRef} style={{color:'#00a141', fontWeight:'bold', fontSize:'0.65rem'}}>None</span>
            </div>
        </div>
      </div>
      
      <div id="copy" className="absolute top-1/2 right-[32px] transform translate-x-1/2 -translate-y-1/2 -rotate-90 text-[.7rem] text-[var(--color4)] pointer-events-none">
        © {year} HD Hyundai Robotics
      </div>
      
      <div id="help" className="absolute top-0 right-0 px-[30px] h-[100px] content-center text-center z-[102] pointer-events-none">
        <div className="px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] border border-[var(--color5)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center gap-[2px]">
          <span className="material-symbols-outlined">question_mark</span> <span className="relative top-[1px]">HELP</span> <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
        </div>
      </div>

      {/* 우측 하단 렌더링 성능 모니터링 창 (R 키로 토글, 기본값: 숨김) */}
      {isRenderStatusOpen && renderStats && (
        <div id="render-status" className="absolute bottom-[30px] right-[30px] text-[var(--color1)] text-[.7rem] p-[10px] pointer-events-none z-[100] w-[360px] rounded-[10px] border border-white/30 shadow-[0_8px_32px_rgba(0,0,0,0.1),_inset_0_1px_0_rgba(255,255,255,0.5)] animate-fade-in"
             style={{ background: 'linear-gradient(135deg, rgba(235, 245, 255, 0.3) 0%, rgba(255, 255, 255, 0.2) 50%, rgba(235, 255, 245, 0.3) 100%)', backdropFilter: 'blur(10px) saturate(1.2)' }}>
          <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] flex justify-between items-center">
            <span>RENDER STATUS</span>
            <span className="text-[0.6rem] text-[var(--color4)]/80 font-normal">Toggle [R]</span>
          </span>
          <div className="grid grid-cols-2 gap-[5px] mb-[6px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">FPS</span>
              <span className={`font-bold ${renderStats.fps >= 50 ? 'text-[#00a141]' : renderStats.fps >= 30 ? 'text-amber-500' : 'text-red-500'}`}>
                {renderStats.fps}
              </span> FPS
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Frame Time</span>
              <span>{renderStats.frameTime}</span> ms
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[5px] mb-[6px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Triangles</span>
              <span className="font-mono">{renderStats.triangles.toLocaleString()}</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Calls</span>
              <span className="font-mono">{renderStats.calls}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[5px] mb-[6px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Geometries</span>
              <span className="font-mono">{renderStats.geometries}</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Textures</span>
              <span className="font-mono">{renderStats.textures}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[5px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Shaders</span>
              <span className="font-mono">{renderStats.programs}</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Resolution</span>
              <span className="text-[0.62rem]">{renderStats.resolution}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
