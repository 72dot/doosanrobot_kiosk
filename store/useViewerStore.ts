import { create } from 'zustand';

export type AppStateMode = 'MENU' | 'VIEWER';
export type GestureMode = 'Ready' | 'SELECTED' | 'SELECTING' | 'MENU' | 'RESET' | 'INTRO' | 'SCROLL' | 'ZOOM' | 'MOVE' | 'ROTATE' | 'JOINT CTRL';

interface ViewerState {
  appState: AppStateMode;
  setAppState: (state: AppStateMode) => void;

  targetZoomPercent: number;
  setTargetZoomPercent: (pct: number) => void;

  targetPositionX: number;
  targetPositionY: number;
  setTargetPosition: (x: number, y: number) => void;

  targetRotationX: number;
  targetRotationY: number;
  targetRotationZ: number;
  setTargetRotation: (x: number, y: number, z?: number) => void;

  selectedPart: string;
  setSelectedPart: (partName: string | null) => void;

  gestureLeftStr: string;
  gestureRightStr: string;
  gestureModeStr: string;
  setGestureStrings: (left: string, right: string, mode: string) => void;

  isLoadingVisible: boolean;
  loadingPercent: number;
  loadingLog: { label: string, status: string, isComplete: boolean, finalMessage?: string }[];
  setLoading: (visible: boolean) => void;
  setLoadingPercent: (pct: number) => void;
  addLoadingLog: (label: string) => void;
  updateLoadingLog: (label: string, isComplete: boolean, finalMessage?: string) => void;
  clearLoadingLog: () => void;

  isOverlayOpen: boolean;
  setOverlayOpen: (isOpen: boolean) => void;

  isErasing: boolean;
  setErasing: (erasing: boolean) => void;

  isPerspective: boolean;
  isPerspectiveOverridden: boolean;
  setPerspective: (isPerspective: boolean, isUserOverride?: boolean) => void;
  togglePerspective: () => void;

  isRenderStatusOpen: boolean;
  setRenderStatusOpen: (isOpen: boolean) => void;
  toggleRenderStatus: () => void;
}

export const useViewerStore = create<ViewerState>((set) => ({
  appState: 'MENU',
  setAppState: (state) => set({ appState: state }),

  targetZoomPercent: 100,
  setTargetZoomPercent: (pct) => set({ targetZoomPercent: pct }),

  targetPositionX: 0,
  targetPositionY: 0,
  setTargetPosition: (x, y) => set({ targetPositionX: x, targetPositionY: y }),

  targetRotationX: 0,
  targetRotationY: 0,
  targetRotationZ: 0,
  setTargetRotation: (x, y, z = 0) => set({ targetRotationX: x, targetRotationY: y, targetRotationZ: z }),

  selectedPart: 'Ready',
  setSelectedPart: (partName) => set({ selectedPart: partName || 'Ready' }),

  gestureLeftStr: 'None',
  gestureRightStr: 'None',
  gestureModeStr: 'Ready',
  setGestureStrings: (left, right, mode) => set({ gestureLeftStr: left, gestureRightStr: right, gestureModeStr: mode }),

  isLoadingVisible: true,
  loadingPercent: 0,
  loadingLog: [],
  setLoading: (visible) => set({ isLoadingVisible: visible }),
  setLoadingPercent: (pct) => set({ loadingPercent: pct }),
  addLoadingLog: (label) => set((state) => ({ 
    loadingLog: [...state.loadingLog, { label, status: 'Loading', isComplete: false }] 
  })),
  updateLoadingLog: (label, isComplete, finalMessage) => set((state) => ({
    loadingLog: state.loadingLog.map(log => log.label === label ? { ...log, isComplete, status: finalMessage ? finalMessage : (isComplete ? 'OK' : 'Loading') } : log)
  })),
  clearLoadingLog: () => set({ loadingLog: [] }),

  isOverlayOpen: false,
  setOverlayOpen: (isOpen) => set({ isOverlayOpen: isOpen }),

  isErasing: false,
  setErasing: (erasing) => set({ isErasing: erasing }),

  isPerspective: false,
  isPerspectiveOverridden: false,
  setPerspective: (isPerspective, isUserOverride = false) => set((state) => {
    if (state.isPerspectiveOverridden && !isUserOverride) {
      // 사용자가 수동으로 변경한 상태라면 외부(카탈로그 로드 등)의 기본값 덮어쓰기 무시
      return {};
    }
    return {
      isPerspective,
      isPerspectiveOverridden: state.isPerspectiveOverridden || isUserOverride
    };
  }),
  togglePerspective: () => set((state) => ({
    isPerspective: !state.isPerspective,
    isPerspectiveOverridden: true
  })),

  isRenderStatusOpen: false,
  setRenderStatusOpen: (isOpen) => set({ isRenderStatusOpen: isOpen }),
  toggleRenderStatus: () => set((state) => ({ isRenderStatusOpen: !state.isRenderStatusOpen }))
}));
