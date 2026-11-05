"use client";

import React, { useEffect } from 'react';
import { useViewerStore } from '../store/useViewerStore';
import clsx from 'clsx';

interface KeycapProps {
  hand: 'L' | 'R';
  emoji: string;
}

const Keycap = ({ hand, emoji }: KeycapProps) => (
  <div className="inline-flex items-center gap-1 bg-white border border-gray-200/80 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-xl shadow-[0_2px_6px_rgba(0,0,0,0.04),0_1px_1px_rgba(255,255,255,0.8)_inset]">
    <span className="bg-gray-100 text-[#1e242c] text-[10px] sm:text-[11px] font-black px-1.5 py-0.5 rounded">
      {hand}
    </span>
    <span className="text-sm sm:text-base leading-none select-none">{emoji}</span>
  </div>
);

interface WidgetRowProps {
  badge: string;
  keys: React.ReactNode;
  desc: React.ReactNode;
  isCompact?: boolean;
}

const WidgetRow = ({ badge, keys, desc, isCompact = false }: WidgetRowProps) => (
  <div
    className={clsx(
      "bg-[#f4f6f8] hover:bg-[#edf0f4] transition-colors rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between shadow-xs",
      isCompact ? "px-3.5 py-2.5 gap-2.5" : "px-4 py-3 gap-3"
    )}
  >
    {/* Left: Badge */}
    <div className="flex items-center gap-2.5 sm:w-24 shrink-0">
      <span className="w-2 h-2 rounded-full bg-[#00a141] shrink-0" />
      <span className="text-xs sm:text-sm font-black tracking-wider text-[#1e242c] uppercase">
        {badge}
      </span>
    </div>

    {/* Center: Keycaps */}
    <div className="flex items-center gap-1.5 shrink-0">{keys}</div>

    {/* Right: Description */}
    <div className="text-xs sm:text-sm font-semibold text-[#6b7280] flex items-center sm:justify-end flex-1 break-keep leading-snug sm:text-right">
      {desc}
    </div>
  </div>
);

interface CardHeaderProps {
  num: string;
  title: string;
  subtitle: string;
  icon: string;
}

const CardHeader = ({ num, title, subtitle, icon }: CardHeaderProps) => (
  <div className="flex items-center justify-between pb-4 mb-4 border-b border-gray-100">
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-[#e8f7ee] flex items-center justify-center text-[#00a141] font-black text-sm">
        {num}
      </div>
      <div>
        <h3 className="text-lg font-black tracking-tight text-[#1e242c] flex items-center gap-2">
          {title}
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#f4f6f8] text-[#6b7280]">
            {subtitle}
          </span>
        </h3>
      </div>
    </div>
    <div className="w-8 h-8 rounded-full bg-[#f4f6f8] text-[#6b7280] flex items-center justify-center">
      <span className="material-symbols-outlined text-[17px]">{icon}</span>
    </div>
  </div>
);

const SectionDivider = ({ title }: { title: string }) => (
  <div className="flex items-center gap-3 mb-2.5 px-2">
    <div className="flex-1 h-[1px] bg-gray-200" />
    <span className="text-[11px] font-bold text-[#6b7280] uppercase tracking-wider bg-[#f4f6f8] px-2.5 py-0.5 rounded-md">
      {title}
    </span>
    <div className="flex-1 h-[1px] bg-gray-200" />
  </div>
);

export function Overlay() {
  const { isOverlayOpen, setOverlayOpen } = useViewerStore();

  // Escape 키로 모달 닫기
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOverlayOpen) {
        setOverlayOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOverlayOpen, setOverlayOpen]);

  return (
    <aside
      id="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="How to Use Guide"
      onClick={(e) => {
        // 배경 터치/클릭 시 닫기
        if (e.target === e.currentTarget) {
          setOverlayOpen(false);
        }
      }}
      className={clsx(
        "fixed inset-0 z-[999] flex flex-col justify-center items-center p-3 sm:p-6 lg:p-8 bg-slate-100/60 backdrop-blur-md transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
        isOverlayOpen
          ? "opacity-100 scale-100 visible pointer-events-auto"
          : "opacity-0 scale-[0.98] invisible pointer-events-none"
      )}
    >
      <div className="w-full max-w-[1240px] max-h-[95vh] flex flex-col items-center justify-between overflow-y-auto no-scrollbar pointer-events-auto py-2 sm:py-4">
        {/* Top Widget Style Header Section */}
        <header className="w-full mb-6 sm:mb-8 flex flex-col sm:flex-row items-center justify-between gap-4 px-2 sm:px-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-white shadow-[0_10px_24px_-8px_rgba(18,28,45,0.06)] flex items-center justify-center text-[#00a141] shrink-0 border border-gray-100">
              <span className="material-symbols-outlined !text-[2.6rem] font-semibold leading-none">question_mark</span>
            </div>
            <div className="flex flex-col text-left">
              <div className="flex items-center gap-2">
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-[#1e242c]">
                  How to <span className="text-[#00a141]">Use</span>
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-[#00a141]/10 text-[#00a141]">
                  Kiosk Guide
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#6b7280] font-medium">
                HD Hyundai Robotics · Hand Gesture Interaction System
              </p>
            </div>
          </div>
        </header>

        {/* Main Widget Grid Content */}
        <section
          aria-label="조작 가이드 상세"
          className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch"
        >
          {/* Left Column: COMMON & MENU Widget Cards */}
          <div className="lg:col-span-6 flex flex-col gap-5 sm:gap-6">
            {/* CARD 1: COMMON Widget Card */}
            <article className="bg-white rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white flex flex-col justify-between">
              <div>
                <CardHeader num="01" title="COMMON" subtitle="기본 제어" icon="touch_app" />
                <div className="flex flex-col gap-2.5">
                  <WidgetRow
                    badge="BUTTON"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="👆" />
                        <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                        <Keycap hand="R" emoji="👆" />
                      </div>
                    }
                    desc="HELP / CLOSE 버튼 터치"
                  />
                  <WidgetRow
                    badge="VIEWER"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="🤏" />
                        <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                        <Keycap hand="R" emoji="🤏" />
                      </div>
                    }
                    desc={
                      <div className="flex items-center gap-1 sm:justify-end flex-1">
                        <span>포커스 된 썸네일 핀치</span>
                        <span className="text-[#00a141] font-bold">→</span>
                        <span className="text-[#1e242c] font-bold">뷰어 모드 전환</span>
                      </div>
                    }
                  />
                  <WidgetRow
                    badge="MENU"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="✌️" />
                        <span className="text-[11px] text-[#00a141] font-bold px-0.5">+</span>
                        <Keycap hand="R" emoji="✌️" />
                      </div>
                    }
                    desc="언제든 메뉴 모드로 돌아가기"
                  />
                </div>
              </div>
            </article>

            {/* CARD 2: MENU Widget Card */}
            <article className="bg-white rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white flex flex-col justify-between">
              <div>
                <CardHeader num="02" title="MENU" subtitle="메뉴 제어" icon="swap_vert" />
                <div className="flex flex-col gap-2.5">
                  <WidgetRow
                    badge="SCROLL ↑"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="✊" />
                        <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                        <Keycap hand="R" emoji="✊" />
                      </div>
                    }
                    desc="상/좌 방향으로 주먹 이동"
                  />
                  <WidgetRow
                    badge="SCROLL ↓"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="✊" />
                        <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                        <Keycap hand="R" emoji="✊" />
                      </div>
                    }
                    desc="하/우 방향으로 주먹 이동"
                  />
                  <WidgetRow
                    badge="FOCUS"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" emoji="🖐️" />
                        <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                        <Keycap hand="R" emoji="🖐️" />
                      </div>
                    }
                    desc="썸네일 위에 엄지/검지 끝"
                  />
                </div>
              </div>
            </article>
          </div>

          {/* Right Column: VIEWER Large Widget Card */}
          <article className="lg:col-span-6 bg-white rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white flex flex-col justify-between">
            <div>
              <CardHeader num="03" title="VIEWER" subtitle="3D 모델 뷰어" icon="view_in_ar" />

              <div className="flex flex-col gap-5">
                {/* Section 1: 로봇 전체 */}
                <div>
                  <SectionDivider title="로봇 전체" />
                  <div className="flex flex-col gap-2">
                    <WidgetRow
                      badge="ZOOM"
                      isCompact
                      keys={
                        <div className="inline-flex items-center gap-1">
                          <Keycap hand="L" emoji="✊" />
                          <span className="text-[11px] text-[#00a141] font-bold px-0.5">+</span>
                          <Keycap hand="R" emoji="✊" />
                        </div>
                      }
                      desc="주먹 간격 ⇔ 확대/축소"
                    />
                    <WidgetRow
                      badge="MOVE"
                      isCompact
                      keys={<Keycap hand="L" emoji="✊" />}
                      desc="상하좌우 이동"
                    />
                    <WidgetRow
                      badge="ROTATE"
                      isCompact
                      keys={<Keycap hand="R" emoji="✊" />}
                      desc={
                        <span>
                          상하:X축 좌우:Y축<br className="hidden sm:inline" /> 손목 좌우 회전:Z축 회전
                        </span>
                      }
                    />
                  </div>
                </div>

                {/* Section 2: 관절 제어 */}
                <div>
                  <SectionDivider title="관절 제어" />
                  <div className="flex flex-col gap-2">
                    <WidgetRow
                      badge="SELECT"
                      isCompact
                      keys={
                        <div className="inline-flex items-center gap-1">
                          <Keycap hand="L" emoji="🤏" />
                          <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                          <Keycap hand="R" emoji="🤏" />
                        </div>
                      }
                      desc="관절을 핀치하여 선택"
                    />
                    <WidgetRow
                      badge="ROTATE"
                      isCompact
                      keys={
                        <div className="inline-flex items-center gap-1">
                          <Keycap hand="L" emoji="🤏" />
                          <span className="text-[11px] text-[#6b7280] font-semibold px-0.5">or</span>
                          <Keycap hand="R" emoji="🤏" />
                        </div>
                      }
                      desc={
                        <span>
                          상/좌 이동 → 관절{" "}
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-100 text-[#00a141] font-black text-[11px]">
                            ➖
                          </span>{" "}
                          회전<br />
                          하/우 이동 → 관절{" "}
                          <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-emerald-100 text-[#00a141] font-black text-[11px]">
                            ➕
                          </span>{" "}
                          회전
                        </span>
                      }
                    />
                  </div>
                </div>

                {/* Section 3: 초기화 */}
                <div>
                  <SectionDivider title="초기화" />
                  <div className="flex flex-col gap-2">
                    <WidgetRow
                      badge="RESET"
                      isCompact
                      keys={
                        <div className="inline-flex items-center gap-1">
                          <Keycap hand="L" emoji="👍" />
                          <span className="text-[11px] text-[#00a141] font-bold px-0.5">+</span>
                          <Keycap hand="R" emoji="👍" />
                        </div>
                      }
                      desc="초기 위치 및 각도로 리셋"
                    />
                  </div>
                </div>
              </div>
            </div>
          </article>
        </section>

        {/* Bottom Action Area */}
        <footer className="mt-7 sm:mt-8 flex justify-center">
          <button
            id="close"
            type="button"
            aria-label="안내창 닫기"
            onClick={() => setOverlayOpen(false)}
            className="px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] border border-[var(--color5)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center justify-center gap-[2px] cursor-pointer pointer-events-auto hover:bg-[var(--color2)] transition-colors focus:outline-none"
          >
            <span className="material-symbols-outlined">close</span>
            <span className="relative top-[1px]">CLOSE</span>
            <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
          </button>
        </footer>
      </div>
    </aside>
  );
}
