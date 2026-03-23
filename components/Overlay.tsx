"use client";

import { useViewerStore } from '../store/useViewerStore';
import clsx from 'clsx';
import React from 'react';

const Keycap = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center justify-center bg-white/70 border border-white/60 shadow-sm rounded-[6px] px-[7px] py-[1px] text-[#222] font-bold text-[1.05rem]">
    {children}
  </span>
);

const ActionRow = ({ badge, keys, desc }: { badge: string; keys: React.ReactNode; desc: React.ReactNode }) => (
  <div className="flex items-center gap-[15px] mb-[15px] pb-[15px] border-b border-black/5 last:border-0 last:pb-0 last:mb-[10px]">
    <div className="w-[85px] shrink-0 text-center bg-[var(--color1)] text-white text-[0.85rem] tracking-wider font-bold py-[5px] rounded-[20px] shadow-sm">{badge}</div>
    <div className="w-[155px] shrink-0 flex items-center flex-wrap gap-y-[4px] gap-x-[2px] align-middle">{keys}</div>
    <div className="text-[1rem] text-[#444] font-medium leading-[1.3] flex-1 break-keep">
      {typeof desc === 'string' ? <span dangerouslySetInnerHTML={{ __html: desc }} /> : desc}
    </div>
  </div>
);

const GlassCard = ({ title, children, className = "" }: { title: string, children: React.ReactNode, className?: string }) => (
  <div className={clsx("p-[30px] rounded-[20px] border border-white/50 shadow-glass flex flex-col", className)}
    style={{ background: 'linear-gradient(135deg, rgba(255, 240, 235, 0.5) 0%, rgba(255, 255, 255, 0.4) 50%, rgba(245, 235, 255, 0.5) 100%)', backdropFilter: 'blur(12px) saturate(1.2)' }}>
    <h3 className="text-[1.8rem] font-bold text-[var(--color1)] mb-[20px] drop-shadow-[0_1px_2px_rgba(255,255,255,0.8)]">{title}</h3>
    <div className="flex-1 flex flex-col justify-center">
      {children}
    </div>
  </div>
);

export function Overlay() {
  const { isOverlayOpen } = useViewerStore();

  return (
    <div
      id="overlay"
      className={clsx(
        "absolute top-0 left-0 w-full h-full bg-white/50 flex justify-center items-center z-[999] flex-col backdrop-blur-[6px] transition-all duration-700 ease-[cubic-bezier(0.87,0,0.13,1)]",
        isOverlayOpen ? "opacity-100 scale-100 visible pointer-events-auto" : "opacity-0 scale-[1.05] invisible pointer-events-none"
      )}
    >
      <div className="w-full max-w-[1100px] px-[30px] flex flex-col items-center pointer-events-none">
        <h2 className="text-[var(--color1)] text-[3.2rem] text-center m-0 mb-[30px] font-bold tracking-tight drop-shadow-[0_2px_5px_rgba(255,255,255,0.8)]">How to Use</h2>

        <div className="flex gap-[25px] w-full items-stretch">

          {/* Left Column */}
          <div className="flex flex-col gap-[25px] flex-1">
            <GlassCard title="COMMON">
              <ActionRow badge="BUTTON" keys={<><Keycap>L ✋</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]"> or </span> <Keycap>R <span className="emoji_flip">✋</span></Keycap></>} desc="HELP / CLOSE 버튼 터치" />
              <ActionRow badge="VIEWER" keys={<><Keycap>L <span className="emoji_flip">🤏</span></Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]"> or</span> <Keycap>R 🤏</Keycap></>} desc="포커스 된 썸네일 핀치 → 뷰어 모드 전환" />
              <ActionRow badge="MENU" keys={<><Keycap>L ✌️</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]"><span className="material-symbols-outlined">add_2</span></span> <Keycap>R <span className="emoji_flip">✌️</span></Keycap></>} desc="언제든 메뉴 모드로 돌아가기" />
            </GlassCard>

            <GlassCard title="MENU" className="flex-1">
              <ActionRow badge="SCROLL ▲" keys={<><Keycap>L ✊</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]">or</span> <Keycap>R <span className="emoji_flip">✊</span></Keycap></>} desc="상/좌 방향으로 주먹 이동" />
              <ActionRow badge="SCROLL ▼" keys={<><Keycap>L ✊</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]">or</span> <Keycap>R <span className="emoji_flip">✊</span></Keycap></>} desc="하/우 방향으로 주먹 이동" />
              <ActionRow badge="FOCUS" keys={<><Keycap>L 🖐️</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]">or</span> <Keycap>R <span className="emoji_flip">🖐️</span></Keycap></>} desc="엄지/검지 끝 <br>썸네일 위에 호버" />
            </GlassCard>
          </div>

          {/* Right Column */}
          <div className="flex-1 flex flex-col">
            <GlassCard title="VIEWER" className="h-full">

              <h4 className="text-[1.1rem] font-bold tracking-wider mb-[12px] text-[#333] border-l-[4px] border-[var(--color1)] pl-[10px]">로봇 전체</h4>
              <div className="mb-[20px]">
                <ActionRow badge="ZOOM" keys={<><Keycap>L ✊</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]"><span className="material-symbols-outlined">add_2</span></span> <Keycap>R <span className="emoji_flip">✊</span></Keycap></>} desc="양 주먹 간격 조절 ↔ 확대/축소" />
                <ActionRow badge="MOVE" keys={<><Keycap>L ✊</Keycap></>} desc="좌 주먹 상하좌우 이동 → 전체 이동" />
                <ActionRow badge="ROTATE" keys={<><Keycap>R <span className="emoji_flip">✊</span></Keycap></>} desc="우 주먹 상하좌우 이동 → 전체 회전" />
              </div>

              <h4 className="text-[1.1rem] font-bold tracking-wider mb-[12px] text-[#333] border-l-[4px] border-[var(--color1)] pl-[10px]">개별 관절</h4>
              <div className="mb-[20px]">
                <ActionRow badge="SELECT" keys={<><Keycap>L <span className="emoji_flip">🤏</span></Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]">or</span> <Keycap>R 🤏</Keycap></>} desc="관절을 핀치하여 선택" />
                <ActionRow badge="ROTATE" keys={<><div className="flex items-center gap-[4px]"><Keycap>L <span className="emoji_flip">👆</span></Keycap> <span className="text-[#666] font-bold text-[0.7rem]">or</span> <Keycap>R 👆</Keycap></div></>} desc={<>상/좌 이동 → 관절 <span className="font-bold text-[var(--color1)]"><span className="material-symbols-outlined fill">do_not_disturb_on</span></span> 회전<br />하/우 이동 → 관절 <span className="font-bold text-[var(--color1)]"><span className="material-symbols-outlined fill">add_circle</span></span> 회전</>} />
              </div>

              <h4 className="text-[1.1rem] font-bold tracking-wider mb-[12px] text-[#333] border-l-[4px] border-[var(--color1)] pl-[10px]">초기화</h4>
              <div>
                <ActionRow badge="RESET" keys={<><Keycap>L 👍</Keycap> <span className="text-[#666] font-bold text-[0.8rem] mx-[2px]"><span className="material-symbols-outlined">add_2</span></span> <Keycap>R <span className="emoji_flip">👍</span></Keycap></>} desc="초기 위치 및 각도로 리셋" />
              </div>

            </GlassCard>
          </div>

        </div>

        <div id="close" className="mt-[30px] px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] border border-[var(--color5)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center justify-center gap-[2px] cursor-pointer pointer-events-auto hover:bg-[var(--color2)] transition-colors">
          <span className="material-symbols-outlined">close</span> <span className="relative top-[1px]">CLOSE</span> <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
        </div>
      </div>
    </div>
  );
}
