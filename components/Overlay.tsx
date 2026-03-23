"use client";

import { useViewerStore } from '../store/useViewerStore';
import clsx from 'clsx';

export function Overlay() {
  const { isOverlayOpen } = useViewerStore();

  return (
    <div
      id="overlay"
      className={clsx(
        "absolute top-0 left-0 w-full h-full bg-white/80 flex justify-center items-center z-[999] flex-col backdrop-blur-[5px] transition-all duration-1000 ease-[cubic-bezier(0.87,0,0.13,1)]",
        isOverlayOpen ? "opacity-100 scale-100 visible pointer-events-auto" : "opacity-0 scale-[1.1] invisible pointer-events-none"
      )}
    >
      <div className="info mb-[30px] text-center px-[20px] leading-[1.6]">
        <h2 className="text-[var(--color1)] text-[3rem] m-0 font-bold">How to Use</h2>
        <div className="grid grid-cols-2 gap-[20px] mb-[20px]">
          <div><h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">ROBOT WHOLE</h4></div>
          <div><h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">ROBOT PARTS</h4></div>
        </div>
        <h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">BUTTON CLICK</h4>
        HELP / CLOSE: L✋ or R<span className="emoji_flip">✋</span>
        
        <h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">ROBOT WHOLE</h4>
        ZOOM: L✊ + R<span className="emoji_flip">✊</span><br/>
        MOVE: L✊<br/>
        ROTATE: R<span className="emoji_flip">✊</span>
        
        <h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">ROBOT PARTS</h4>
        SELECT: L<span className="emoji_flip">🤏</span> or R🤏<br/>
        ROTATE: L<span className="emoji_flip">👆</span> or R👆
        
        <h4 className="text-[var(--color1)] text-[1.5rem] mt-[20px] mb-0 font-bold">ROBOT RESET & BACK TO MENU</h4>
        RESET: L👍 + R<span className="emoji_flip">👍</span><br/>
        MENU: L✌️ + R<span className="emoji_flip">✌️</span>
      </div>
      
      <div id="close" className="px-[17px] py-[11px] pl-[11px] text-[1rem] bg-[var(--color1)] border border-[var(--color5)] rounded-[30px] font-bold text-white shadow-[0_1px_8px_var(--color2)] flex items-center gap-[2px]">
        <span className="material-symbols-outlined">close</span> <span className="relative top-[1px]">CLOSE</span> <span className="material-symbols-outlined pl-[3px]">hand_gesture</span>
      </div>
    </div>
  );
}
