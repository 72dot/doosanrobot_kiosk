"use client";

import { useEffect, useRef, useState } from 'react';
import { useViewerStore } from '../store/useViewerStore';
import { TextScramble } from '../lib/text-scramble';
import { threeEngine, RenderStatsData } from '../lib/three-engine';
import { VIEWER_CONFIG, JointTelemetry } from '../lib/config';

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
  const [isJointHudOpen, setIsJointHudOpen] = useState(false);
  const [jointTelemetry, setJointTelemetry] = useState<Record<string, JointTelemetry>>({});
  const [bvhEnabled, setBvhEnabled] = useState(VIEWER_CONFIG.visuals.collision.enabled);
  const [bypassLimits, setBypassLimits] = useState(false);
  const [collisionPair, setCollisionPair] = useState<[string, string] | null>(null);
  const [hudNotice, setHudNotice] = useState<string | null>(null);

  const partRef = useRef<HTMLSpanElement>(null);
  const modeRef = useRef<HTMLSpanElement>(null);
  const leftRef = useRef<HTMLSpanElement>(null);
  const rightRef = useRef<HTMLSpanElement>(null);

  const scramblers = useRef<{ part?: TextScramble, mode?: TextScramble, left?: TextScramble, right?: TextScramble }>({});

  // 'r' 키(렌더 스테이터스) 및 'j' 키(관절 캘리브레이터) 토글 리스너 (한타 'ㄱ', 'ㅓ' 포함)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R' || e.key === 'ㄱ' || e.key === 'ㄲ') {
        toggleRenderStatus();
      } else if (e.code === 'KeyJ' || e.key === 'j' || e.key === 'J' || e.key === 'ㅓ') {
        e.preventDefault();
        setIsJointHudOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleRenderStatus]);

  // JOINT ANGLES & CALIBRATOR 창이 열리면 마우스 커서 표시, 닫히면 숨김(none)
  useEffect(() => {
    if (isJointHudOpen) {
      document.body.style.cursor = 'default';
    } else {
      document.body.style.cursor = 'none';
    }
  }, [isJointHudOpen]);

  // RENDER STATUS 열려있을 때 150ms마다 통계 갱신
  useEffect(() => {
    if (!isRenderStatusOpen) return;
    setRenderStats(threeEngine.getRenderStats());
    const timer = setInterval(() => {
      setRenderStats(threeEngine.getRenderStats());
    }, 150);
    return () => clearInterval(timer);
  }, [isRenderStatusOpen]);

  // VIEWER 모드에서 관절 각도 및 충돌 텔레메트리 100ms 주기 동기화 (HUD 열림 여부와 무관하게 항상 동기화)
  useEffect(() => {
    if (appState !== 'VIEWER') return;
    const syncTelemetry = () => {
      setJointTelemetry({ ...threeEngine.jointTelemetry });
      setCollisionPair(threeEngine.lastCollisionPair);
      setBvhEnabled(VIEWER_CONFIG.visuals.collision.enabled);
      setBypassLimits(threeEngine.isCalibrationBypass);
    };
    syncTelemetry();
    const timer = setInterval(syncTelemetry, 100);
    return () => clearInterval(timer);
  }, [appState]);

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

  const handleToggleBvh = () => {
    const next = !VIEWER_CONFIG.visuals.collision.enabled;
    VIEWER_CONFIG.visuals.collision.enabled = next;
    setBvhEnabled(next);
  };

  const handleToggleBypass = () => {
    const next = !threeEngine.isCalibrationBypass;
    threeEngine.isCalibrationBypass = next;
    setBypassLimits(next);
  };

  const handleAutoScan = () => {
    threeEngine.autoScanPhysicalLimits();
    setJointTelemetry({ ...threeEngine.jointTelemetry });
    setHudNotice('2·3·5축 물리 한계각 스캔 완료');
    setTimeout(() => setHudNotice(null), 1800);
  };

  const handleCopyJson = () => {
    const jsonStr = threeEngine.exportCalibratedJsonConfig();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(jsonStr).catch(() => {});
    }
    console.log('[Slim Robot JSON Config]\n' + jsonStr);
    setHudNotice('슬림 JSON 클립보드 복사 완료');
    setTimeout(() => setHudNotice(null), 1800);
  };

  const year = new Date().getFullYear();
  const focusJointIds = ['lower_joint', 'upper_joint', 'arm_frame_joint', 'arm_pipe_joint', 'hand_joint'];
  const jointList = focusJointIds.map(id => jointTelemetry[id]).filter(Boolean);

  // 로봇 관절 상태 판별: COLLISION(물리 접촉) > LIMIT(각도 제한 도달) > SAFE(안전)
  const robotStatus: 'SAFE' | 'LIMIT' | 'COLLISION' = (() => {
    if (collisionPair || Object.values(jointTelemetry).some(t => t.isColliding)) {
      return 'COLLISION';
    }
    const selectedJointId = selectedPart && selectedPart !== 'Ready'
      ? `${selectedPart.toLowerCase().replace(/ /g, '_')}_joint`
      : null;
    if (selectedJointId && jointTelemetry[selectedJointId]) {
      if (jointTelemetry[selectedJointId].isLimitReached) return 'LIMIT';
    } else if (Object.values(jointTelemetry).some(t => t.isLimitReached)) {
      return 'LIMIT';
    }
    return 'SAFE';
  })();

  return (
    <>
      <div id="robot-values" className="absolute bottom-[30px] left-[30px] text-[var(--color1)] text-[.7rem] p-[10px] pointer-events-none z-[100] w-[360px] rounded-[10px] border border-white/30 shadow-[0_8px_32px_rgba(0,0,0,0.1),_inset_0_1px_0_rgba(255,255,255,0.5)]" 
           style={{ background: 'linear-gradient(135deg, rgba(255, 240, 235, 0.3) 0%, rgba(255, 255, 255, 0.2) 50%, rgba(245, 235, 255, 0.3) 100%)', backdropFilter: 'blur(10px) saturate(1.2)' }}>
        
        {appState === 'VIEWER' && (
          <>
            <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] block font-bold">ROBOT STATUS</span>
            <div id="robot-col" className="grid grid-cols-[1fr_1fr_1fr] gap-[5px] mb-[10px]">
              <div><span className="label text-[var(--color4)] mr-[5px]">X Axis</span><span>{(-toDeg(targetRotationX)).toFixed(1)}</span>°</div>
              <div><span className="label text-[var(--color4)] mr-[5px]">Y Axis</span><span>{toDeg(targetRotationY).toFixed(1)}</span>°</div>
              <div><span className="label text-[var(--color4)] mr-[5px]">Z Axis</span><span>{(-toDeg(targetRotationZ)).toFixed(1)}</span>°</div>
            </div>
            <div id="robot-col" className="grid grid-cols-[1fr_1fr_1fr] gap-[5px] mb-[10px]">
              <div><span className="label text-[var(--color4)] mr-[5px]">ZOOM</span><span>{Math.round(targetZoomPercent)}</span>%</div>
              <div><span className="label text-[var(--color4)] mr-[5px]">PARTS</span><span ref={partRef}>Ready</span></div>
              <div>
                <span 
                  className="px-[7px] py-[1.5px] rounded-[4px] font-bold text-[0.65rem] tracking-wider flex items-center gap-[4.5px] transition-all duration-200"
                  style={{
                    width: 'fit-content',
                    backgroundColor: robotStatus === 'COLLISION' 
                      ? 'rgba(255, 59, 48, 0.22)' 
                      : (robotStatus === 'LIMIT' ? 'rgba(255, 159, 10, 0.22)' : 'rgba(0, 161, 65, 0.22)'),
                    color: robotStatus === 'COLLISION' 
                      ? '#ff453a' 
                      : (robotStatus === 'LIMIT' ? '#ff9f0a' : '#00a141'),
                    border: `1px solid ${robotStatus === 'COLLISION' 
                      ? 'rgba(255, 69, 58, 0.6)' 
                      : (robotStatus === 'LIMIT' ? 'rgba(255, 159, 10, 0.6)' : 'rgba(0, 161, 65, 0.6)')}`
                  }}
                >
                  <span 
                    className="w-[5px] h-[5px] rounded-full inline-block"
                    style={{
                      backgroundColor: robotStatus === 'COLLISION' 
                        ? '#ff453a' 
                        : (robotStatus === 'LIMIT' ? '#ff9f0a' : '#00a141'),
                      boxShadow: `0 0 6px ${robotStatus === 'COLLISION' 
                        ? '#ff453a' 
                        : (robotStatus === 'LIMIT' ? '#ff9f0a' : '#00a141')}`
                    }}
                  />
                  {robotStatus}
                </span>
              </div>
            </div>
          </>
        )}

        <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] block font-bold">HAND GESTURE</span>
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
        <div className="rotating-border-btn">
          <div className="relative z-10 px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center gap-[2px]">
            <span className="material-symbols-outlined">question_mark</span> <span className="relative top-[1px]">HELP</span> <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
          </div>
        </div>
      </div>

      {/* 우측 상단(HELP 버튼 아래) 관절 각도 및 충돌 캘리브레이션 창 (F2 키로 토글) */}
      {appState === 'VIEWER' && isJointHudOpen && jointList.length > 0 && (
        <div
          id="joint-status-hud"
          className="absolute top-[108px] right-[30px] text-[var(--color1)] text-[.7rem] p-[12px] pointer-events-auto z-[101] w-[360px] rounded-[10px] border border-white/30 shadow-[0_8px_32px_rgba(0,0,0,0.12),_inset_0_1px_0_rgba(255,255,255,0.5)]"
          style={{ background: 'linear-gradient(135deg, rgba(255, 255, 255, 0.72) 0%, rgba(240, 248, 244, 0.65) 100%)', backdropFilter: 'blur(12px) saturate(1.2)' }}
        >
          <span className="panel-section-title text-[var(--color4)] mb-[8px] border-b border-[rgba(180,180,180,.5)] pb-[5px] flex justify-between items-center font-bold">
            <span className="font-bold">JOINT ANGLES &amp; CALIBRATOR</span>
            <span className="text-[0.62rem] text-[var(--color4)]/80 font-normal">Toggle [J]</span>
          </span>

          {collisionPair && (
            <div className="mb-[8px] px-[8px] py-[4px] rounded-[5px] bg-red-500/15 border border-red-500/50 text-red-700 font-bold text-[0.68rem]">
              물리 접촉 정지: {collisionPair[0].replace('_joint', '')} ↔ {collisionPair[1].replace('_joint', '')}
            </div>
          )}

          {hudNotice && (
            <div className="mb-[8px] px-[8px] py-[4px] rounded-[5px] bg-emerald-500/20 border border-emerald-600/40 text-emerald-800 font-bold text-[0.68rem]">
              {hudNotice}
            </div>
          )}

          <div className="flex flex-col gap-[7px] mb-[8px]">
            {jointList.map((t) => {
              const isPitchControlled = t.id === 'upper_joint' || t.id === 'arm_frame_joint' || t.id === 'hand_joint';
              const limitText = t.baseLimits ? `[${t.baseLimits[0]}° ~ ${t.baseLimits[1]}°]` : '[제한없음]';
              let pct = 50;
              if (t.baseLimits && t.baseLimits[1] > t.baseLimits[0]) {
                pct = Math.max(0, Math.min(100, ((t.targetDeg - t.baseLimits[0]) / (t.baseLimits[1] - t.baseLimits[0])) * 100));
              }

              return (
                <div key={t.id} className="pb-[6px] border-b border-black/10 last:border-b-0 last:pb-0">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-[0.72rem]">{t.label}</span>
                    {t.isColliding ? (
                      <span className="text-red-600 font-bold">접촉정지 ({t.collidingWith})</span>
                    ) : t.isLimitReached ? (
                      <span className="text-amber-600 font-bold">각도제한</span>
                    ) : (
                      <span className="text-[#008a17] font-bold">정상</span>
                    )}
                  </div>
                  <div className="flex justify-between items-center mt-[2px] font-mono text-[0.68rem]">
                    <span>현재: <strong className="text-[0.78rem]">{t.targetDeg.toFixed(1)}°</strong></span>
                    <span className="text-[var(--color4)]">제한: {limitText}</span>
                  </div>
                  {isPitchControlled && (
                    <>
                      <div className="h-[4px] bg-black/10 rounded-full my-[4px] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-75 ${t.isColliding ? 'bg-red-500' : t.isLimitReached ? 'bg-amber-500' : 'bg-[#00a141]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex justify-between items-center text-[0.62rem] text-[var(--color4)]">
                        <span>피크: [{t.recordedMin.toFixed(0)}°, {t.recordedMax.toFixed(0)}°]</span>
                        <div className="flex gap-[4px]">
                          <button
                            type="button"
                            onClick={() => threeEngine.captureCurrentAngleAsLimit(t.id, 'min')}
                            className="px-[5px] py-[1px] rounded border border-black/20 bg-white/60 hover:bg-white text-[var(--color1)] cursor-pointer"
                          >
                            현재각→Min
                          </button>
                          <button
                            type="button"
                            onClick={() => threeEngine.captureCurrentAngleAsLimit(t.id, 'max')}
                            className="px-[5px] py-[1px] rounded border border-black/20 bg-white/60 hover:bg-white text-[var(--color1)] cursor-pointer"
                          >
                            현재각→Max
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-[6px] mb-[6px]">
            <button
              type="button"
              onClick={handleToggleBvh}
              className={`py-[5px] rounded-[5px] font-bold text-[0.66rem] border cursor-pointer ${bvhEnabled ? 'bg-[#00a141]/20 border-[#00a141] text-[#006828]' : 'bg-black/5 border-black/20 text-[var(--color4)]'}`}
            >
              BVH 물리충돌: {bvhEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={handleToggleBypass}
              className={`py-[5px] rounded-[5px] font-bold text-[0.66rem] border cursor-pointer ${bypassLimits ? 'bg-amber-500/25 border-amber-600 text-amber-900' : 'bg-black/5 border-black/20 text-[var(--color4)]'}`}
            >
              기본제한 무시: {bypassLimits ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-[6px]">
            <button
              type="button"
              onClick={handleAutoScan}
              className="py-[6px] rounded-[5px] bg-blue-700 hover:bg-blue-800 text-white font-bold text-[0.66rem] cursor-pointer"
            >
              1초 자동 한계 스캔
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="py-[6px] rounded-[5px] bg-[#00a141] hover:bg-[#008a37] text-white font-bold text-[0.66rem] cursor-pointer"
            >
              슬림 JSON 복사
            </button>
          </div>
        </div>
      )}

      {/* 우측 하단 렌더링 성능 모니터링 창 (R 키로 토글, 기본값: 숨김) */}
      {isRenderStatusOpen && renderStats && (
        <div id="render-status" className="absolute bottom-[30px] right-[30px] text-[var(--color1)] text-[.7rem] p-[10px] pointer-events-none z-[100] w-[360px] rounded-[10px] border border-white/30 shadow-[0_8px_32px_rgba(0,0,0,0.1),_inset_0_1px_0_rgba(255,255,255,0.5)] animate-fade-in"
             style={{ background: 'linear-gradient(135deg, rgba(235, 245, 255, 0.3) 0%, rgba(255, 255, 255, 0.2) 50%, rgba(235, 255, 245, 0.3) 100%)', backdropFilter: 'blur(10px) saturate(1.2)' }}>
          <span className="panel-section-title text-[var(--color4)] mb-[5px] border-b border-[rgba(180,180,180,.5)] pb-[5px] flex justify-between items-center font-bold">
            <span className="font-bold">RENDER STATUS</span>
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
              <span className="font-mono font-bold text-[#00a141]">{renderStats.triangles.toLocaleString()}</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Vertices</span>
              <span className="font-mono">{renderStats.vertices.toLocaleString()}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[5px] mb-[6px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Objects</span>
              <span className="font-mono">{renderStats.objects}</span>
            </div>
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Shaders</span>
              <span className="font-mono">{renderStats.programs}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[5px]">
            <div>
              <span className="label text-[var(--color4)] mr-[5px]">Draw Calls</span>
              <span className="font-mono">{renderStats.calls}</span>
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