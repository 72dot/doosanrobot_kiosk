"use client";

import { useEffect, useRef } from 'react';
import { TitleTextScramble } from '../lib/text-scramble';
import { useViewerStore } from '../store/useViewerStore';
import { VIEWER_CONFIG, ASSETS_BASE_URL } from '../lib/config';

export function Header() {
  const { appState, isLoadingVisible } = useViewerStore();
  const titleRef = useRef<HTMLSpanElement>(null);
  const scramblerRef = useRef<TitleTextScramble | null>(null);

  useEffect(() => {
    if (titleRef.current && !scramblerRef.current) {
      scramblerRef.current = new TitleTextScramble(titleRef.current);
    }
  }, []);

  useEffect(() => {
    if (scramblerRef.current && !isLoadingVisible) {
      if (appState === 'MENU') {
        scramblerRef.current.setText('ROBOT GALLERY');
      } else {
        scramblerRef.current.setText(VIEWER_CONFIG.title);
      }
    }
  }, [appState, isLoadingVisible]);

  return (
    <div id="hdrobotics-logo" className="absolute top-0 left-[30px] flex items-center h-[100px] pointer-events-none z-[100]">
      <img src={`${ASSETS_BASE_URL}img/hdrobotics_logo.svg`} alt="Logo" className="h-[40px]" />
      <span ref={titleRef} id="model-title" className="mt-[2px] mb-[-2px] ml-[20px] text-[2.2rem] font-bold text-[var(--color1)]"></span>
    </div>
  );
}
