export const ASSETS_BASE_URL = 'https://72dot.com/viewer/';

export interface CableItemConfig {
  id?: string;
  start?: string;
  end?: string;
  radius?: number;
  tension?: number;
  tubularSegments?: number;
  radialSegments?: number;
  axis?: string;
  startAxis?: string;
  endAxis?: string;
}

export interface CablesConfig {
  enabled: boolean;
  count: number;
  prefix: string;
  material: string;
  radius: number;
  tubularSegments: number;
  radialSegments: number;
  tension: number;
  axis: string;
  items?: CableItemConfig[];
}

export const DEFAULT_CABLES_CONFIG: CablesConfig = {
  enabled: false,
  count: 0,
  prefix: 'hose',
  material: 'HD.cable',
  radius: 0.04,
  tubularSegments: 32,
  radialSegments: 16,
  tension: 0.45,
  axis: 'y',
  items: []
};

export const VIEWER_CONFIG = {
  modelPath: `${ASSETS_BASE_URL}models/`,
  modelFile: null as string | null,
  configFile: null as string | null,
  envPath: `${ASSETS_BASE_URL}textures/`,
  envFile: 'envmap.hdr',
  title: 'ROBOT GALLERY',
  visuals: {
    debug: false,
    base_plate: { enabled: true, target: "base_joint", radius: 1.0, color_inner: [0, 0, 0, 0.5], color_outer:[0, 0, 0, 0] },
    joint_rings: { enabled: true, color: "#00ad1d", radius: 0.35, tube: 0.02, opacity: 1.0 },
    cables: { ...DEFAULT_CABLES_CONFIG },
    mediapipe: {
      connectors: { color: "#00ad1d", lineWidth: 4 },
      landmarks: { color: "#ffffff", lineWidth: 2, radius: 4 }
    },
    menu_glow: { color: "#00ad1d", intensity: 2.0 },
    holo_hand: {
      coreColor: "#37c400",
      rimColor: "#7bff47",
      fresnelPower: 0.8,
      coreAlpha: 0.0,
      rimAlpha: 1.0,
      contactTightness: 0.75,
      pinchSnapRadiusRatio: 0.20,
      perspective: false
    },
    selection: {
      tint_color: "#00ad1d",
      tint_alpha: 0.3
    },
    outline: {
      edgeStrength: 5.0,
      pulsePeriod: 2.0,
      visibleEdgeColor: "#00a141",
      hiddenEdgeColor: "#006529"
    }
  }
};
