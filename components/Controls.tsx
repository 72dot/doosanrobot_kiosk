"use client";

import { useViewerStore } from '../store/useViewerStore';

export function Controls() {
  const { appState } = useViewerStore();
  
  return (
    <div 
      id="controls-container" 
      className="absolute top-1/2 left-[20px] transform -translate-y-1/2 z-[101] hidden flex-col-reverse gap-[15px] max-h-[50vh] pr-[10px] pointer-events-auto"
      style={{ display: appState === 'VIEWER' ? 'flex' : 'none' }}
    />
  );
}
