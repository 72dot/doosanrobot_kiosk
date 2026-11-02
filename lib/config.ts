export const ASSETS_BASE_URL = 'https://72dot.com/viewer/';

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
    joint_rings: { enabled: true, color: "#00e600", radius: 0.35, tube: 0.02, opacity: 1.0 },
    mediapipe: {
      connectors: { color: "#00a141", lineWidth: 4 },
      landmarks: { color: "#ffffff", lineWidth: 2, radius: 4 }
    },
    menu_glow: { color: "#00a141", intensity: 10.0 },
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
      edgeStrength: 10.0,
      edgeGlow: 1.0,
      edgeThickness: 4.0,
      pulsePeriod: 1.5,
      visibleEdgeColor: "#5cff77",
      hiddenEdgeColor: "#030704"
    }
  }
};
