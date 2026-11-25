"use client";

import React, { useEffect } from 'react';
import { useViewerStore } from '../store/useViewerStore';
import clsx from 'clsx';

interface KeycapProps {
  hand: 'L' | 'R';
  icon: string;
}

const Keycap = ({ hand, icon }: KeycapProps) => (
  <div className="inline-flex items-center gap-0 py-0 my-[-2px]">
    <span className="w-[18px] h-[18px] flex items-center justify-center bg-[#00a141] text-[#ffffff] text-[10px] sm:text-[11px] font-black rounded-[0.3rem] shrink-0">
      {hand}
    </span>
    <img
      src={`https://72dot.com/viewer/img/${icon}.svg`}
      alt={`${hand} hand ${icon}`}
      style={{
        filter: 'invert(35%) sepia(94%) saturate(329%) hue-rotate(74deg) brightness(96%) contrast(83%)'
      }}
      className={clsx(
        "w-8 h-8 sm:w-9 sm:h-9 object-contain select-none pointer-events-none shrink-0",
        hand === 'R' && "scale-x-[-1]"
      )}
    />
  </div>
);

interface WidgetRowProps {
  badge: React.ReactNode;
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
    <div className="flex items-center gap-2.5 sm:w-28 shrink-0">
      <span className="w-2 h-2 rounded-full bg-[#00a141] shrink-0" />
      <span className="text-xs sm:text-sm font-black tracking-wider text-[#1e242c] uppercase inline-flex items-center gap-1">
        {badge}
      </span>
    </div>

    {/* Center: Keycaps */}
    <div className="flex items-center gap-1.5 shrink-0">{keys}</div>

    {/* Right: Description */}
    <div className="text-xs sm:text-sm font-normal text-[#6b7280] flex items-center sm:justify-end flex-1 break-keep leading-snug sm:text-right">
      {desc}
    </div>
  </div>
);

interface CardHeaderProps {
  num: string;
  title: string;
  subtitle?: string;
}

const CardHeader = ({ num, title, subtitle }: CardHeaderProps) => (
  <div className="flex items-center justify-between mb-4">
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-[#00a141] flex items-center justify-center text-white font-black text-sm">
        {num}
      </div>
      <div>
        <h3 className="text-lg font-black tracking-tight text-[#0f2f82] flex items-center gap-2">
          {title}
          {subtitle && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#f4f6f8] text-[#6b7280]">
              {subtitle}
            </span>
          )}
        </h3>
      </div>
    </div>
  </div>
);

const SectionDivider = ({ title }: { title: string }) => (
  <div className="flex items-center gap-3 mb-2.5 px-2">
    <div className="flex-1 h-[1px] bg-gray-200" />
    <span className="text-[11px] font-bold text-[#6b7280] uppercase tracking-wider px-1">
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
        "fixed inset-0 z-[999] flex flex-col justify-center items-center p-3 sm:p-6 lg:p-8 bg-slate-100/60 backdrop-blur-md backdrop-contrast-200 backdrop-saturate-0 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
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
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-[#0f2f82]">
                  How to <span className="text-[#00a141]">Use</span>
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase bg-[#00a141]/10 text-[#00a141]">
                  Kiosk Guide
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#6b7280] font-medium">
                HD Hyundai Robotics : Hand Gesture Interaction System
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
            <article className="bg-white/90 rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white/90 flex flex-col justify-between">
              <div>
                <CardHeader num="01" title="COMMON" />
                <div className="flex flex-col gap-2.5">
                  <WidgetRow
                    badge="BUTTON"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" icon="hands_open" />
                        <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                        <Keycap hand="R" icon="hands_open" />
                      </div>
                    }
                    desc="HELP / CLOSE 버튼 터치"
                  />
                  <WidgetRow
                    badge="VIEWER"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" icon="hands_pinch" />
                        <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                        <Keycap hand="R" icon="hands_pinch" />
                      </div>
                    }
                    desc={
                        <span className="inline-flex items-center gap-1">
                          <span>메뉴 모드</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                          <span>뷰어 모드 전환</span>
                        </span>
                      }
                  />
                  <WidgetRow
                    badge="MENU"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" icon="hands_vsign" />
                        <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">&amp;</span>
                        <Keycap hand="R" icon="hands_vsign" />
                      </div>
                    }
                    desc={
                        <span className="inline-flex items-center gap-1">
                          <span>뷰어 모드</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                          <span>메뉴 모드 전환</span>
                        </span>
                      }
                  />
                </div>
              </div>
            </article>

            {/* CARD 2: MENU Widget Card */}
            <article className="bg-white/90 rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white/90 flex flex-col justify-between">
              <div>
                <CardHeader num="02" title="MENU MODE" />
                <div className="flex flex-col gap-2.5">
                  <WidgetRow
                    badge={
                      <span className="inline-flex items-center gap-0.5">
                        <span>SCROLL</span>
                      </span>
                    }
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" icon="hands_fist" />
                        <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                        <Keycap hand="R" icon="hands_fist" />
                      </div>
                    }
                    desc={
                      <div className="flex flex-col sm:items-end leading-tight gap-0.5">
                          <span className="inline-flex items-center gap-1">
                            <span>상향 스크롤 : </span>
                            <span className="material-symbols-outlined text-[15px]">arrow_upward</span>
                            <span>or</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                            <span>이동</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span>하향 스크롤 : </span>
                            <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
                            <span>or</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                            <span>이동</span>
                          </span>
                        </div>
                    }
                  />
                  <WidgetRow
                    badge="FOCUS"
                    keys={
                      <div className="inline-flex items-center gap-1">
                        <Keycap hand="L" icon="hands_open" />
                        <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                        <Keycap hand="R" icon="hands_open" />
                      </div>
                    }
                    desc="썸네일 위 엄지 or 검지 끝 터치"
                  />
                </div>
              </div>
            </article>
          </div>

          {/* Right Column: VIEWER Large Widget Card */}
          <article className="lg:col-span-6 bg-white/90 rounded-[32px] p-6 sm:p-7 shadow-[0_20px_40px_-12px_rgba(18,28,45,0.08),0_2px_8px_-2px_rgba(18,28,45,0.04)] border border-white/90 flex flex-col justify-between">
            <div>
              <CardHeader num="03" title="VIEWER MODE" />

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
                          <Keycap hand="L" icon="hands_fist" />
                          <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">&amp;</span>
                          <Keycap hand="R" icon="hands_fist" />
                        </div>
                      }
                      desc={
                        <span className="inline-flex items-center gap-1">
                          <span>확대 / 축소 : 양주먹 간격</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_range</span>
                        </span>
                      }
                    />
                    <WidgetRow
                      badge="MOVE"
                      isCompact
                      keys={<Keycap hand="L" icon="hands_fist" />}
                      desc={
                        <span className="inline-flex items-center gap-1">
                          <span>이동 : </span>
                          <span className="material-symbols-outlined text-[15px]">arrow_upward</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                          <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                          <span>이동</span>
                        </span>
                      }
                    />
                    <WidgetRow
                      badge="ROTATE"
                      isCompact
                      keys={<Keycap hand="R" icon="hands_fist" />}
                      desc={
                        <div className="flex flex-col sm:items-end leading-tight gap-0.5">
                          <span className="inline-flex items-center gap-1">
                            <span>X축 회전 :</span>
                            <span className="material-symbols-outlined text-[15px]">height</span>
                            <span>이동 / Y축 회전 :</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_range</span>
                            <span>이동</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span>Z축 회전 : 손목</span>
                            <span className="material-symbols-outlined text-[15px]">rotate_left</span>
                            <span className="material-symbols-outlined text-[15px]">rotate_right</span>
                            <span>회전</span>
                          </span>
                        </div>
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
                          <Keycap hand="L" icon="hands_pinch" />
                          <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                          <Keycap hand="R" icon="hands_pinch" />
                        </div>
                      }
                      desc="선택 : 관절 핀치 / 해제 : 외부 핀치"
                    />
                    <WidgetRow
                      badge="ROTATE"
                      isCompact
                      keys={
                        <div className="inline-flex items-center gap-1">
                          <Keycap hand="L" icon="hands_point" />
                          <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">or</span>
                          <Keycap hand="R" icon="hands_point" />
                        </div>
                      }
                      desc={
                        <div className="flex flex-col sm:items-end leading-tight gap-0.5">
                          <span className="inline-flex items-center gap-1">
                            <span>관절</span>
                            <span className="material-symbols-outlined text-[15px]">rotate_left</span>
                            <span>회전 :</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_upward</span>
                            <span>or</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                            <span>이동</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span>관절</span>
                            <span className="material-symbols-outlined text-[15px]">rotate_right</span>
                            <span>회전 :</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_downward</span>
                            <span>or</span>
                            <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                            <span>이동</span>
                          </span>
                        </div>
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
                          <Keycap hand="L" icon="hands_thumb" />
                          <span className="text-[11px] text-[#6b7280] font-semibold pl-0.5 pr-[10px]">&amp;</span>
                          <Keycap hand="R" icon="hands_thumb" />
                        </div>
                      }
                      desc="위치/회전/관절 모두 초기화"
                    />
                  </div>
                </div>
              </div>
            </div>
          </article>
        </section>

        {/* Bottom Action Area */}
        <footer className="mt-7 sm:mt-8 flex justify-center">
          <div className="rotating-border-btn">
            <button
              id="close"
              type="button"
              aria-label="안내창 닫기"
              onClick={() => setOverlayOpen(false)}
              className="relative z-10 px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center justify-center gap-[2px] cursor-pointer pointer-events-auto hover:bg-[var(--color2)] transition-colors focus:outline-none"
            >
              <span className="material-symbols-outlined">close</span>
              <span className="relative top-[1px]">CLOSE</span>
              <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
            </button>
          </div>
        </footer>
      </div>
    </aside>
  );
}
