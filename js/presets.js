// Lighting presets (time of day). Plain data, no dependencies, so the terrain bake can use it in node.
// `sunDir` etc. describe the main directional light: the sun by day, the moon at night.
//
// sunDir points towards the sun. For the golden-hour sky the photographed sun sits at 13 degrees;
// the light is placed a few degrees higher so mesa shadows do not swallow the whole course.
export const LIGHTING = {
  golden: {
    id: 'golden',
    name: 'Golden hour',
    hdr: 'assets/sky/golden_1k.hdr',
    sky: 'assets/sky/golden_4k.jpg',
    sunDir: [0.621, 0.292, 0.727],
    sunColor: [1.0, 0.85, 0.64],
    sunIntensity: 5.0,
    envIntensity: 0.85,
    ambientSky: [0.56, 0.66, 0.86],
    ambientGround: [0.62, 0.48, 0.34],
    fogColor: [0.74, 0.76, 0.78],
    fogDensity: 0.00025,
    exposure: 1.08,
    shadowRange: 58,              // half-size of the real-time shadow area (m)
    fakeShadow: 0.5,              // darkness of the stand-in shadows beyond that area
    dustLit: [0.92, 0.68, 0.44], dustShade: [0.4, 0.4, 0.45],
    glare: { color: [1.0, 0.78, 0.5], size: 0.55, strength: 0.9 },
    grade: { saturation: 1.03, contrast: 0.2, shadows: [0.94, 0.99, 1.08], highlights: [1.06, 1.0, 0.9] },
  },
  midday: {
    id: 'midday',
    name: 'Midday',
    hdr: 'assets/sky/midday_1k.hdr',
    sky: 'assets/sky/midday_4k.jpg',
    sunDir: [0.536, 0.74, 0.407],
    sunColor: [1.0, 0.945, 0.86],
    sunIntensity: 3.3,
    envIntensity: 0.8,
    ambientSky: [0.74, 0.88, 1.12],
    ambientGround: [0.66, 0.53, 0.4],
    fogColor: [0.66, 0.74, 0.84],
    fogDensity: 0.00021,
    exposure: 1.0,
    shadowRange: 46,
    fakeShadow: 0.42,
    dustLit: [0.74, 0.62, 0.47], dustShade: [0.42, 0.42, 0.44],
    glare: { color: [1.0, 0.95, 0.85], size: 0.4, strength: 0.45 },
    grade: { saturation: 1.06, contrast: 0.14, shadows: [0.98, 1.0, 1.03], highlights: [1.02, 1.0, 0.97] },
  },
  // Moonlit night. The photographed moon sits at 18 degrees; the light is placed at 24. The moon
  // plays the sun's part (direct light, real-time and baked shadows), just dim and blue; the truck's
  // headlights and the start-line floodlight do the rest.
  night: {
    id: 'night',
    name: 'Night',
    night: true,
    hdr: 'assets/sky/night_1k.hdr',
    sky: 'assets/sky/night_4k.jpg',
    sunDir: [0.74, 0.407, 0.535],
    sunColor: [0.56, 0.71, 1.0],
    sunIntensity: 0.85,
    envIntensity: 0.3,
    ambientSky: [0.1, 0.145, 0.25],
    ambientGround: [0.05, 0.056, 0.078],
    fogColor: [0.035, 0.055, 0.1],
    fogDensity: 0.0003,
    exposure: 1.0,
    shadowRange: 58,
    fakeShadow: 0.32,
    dustLit: [0.15, 0.17, 0.23], dustShade: [0.05, 0.06, 0.09], dustPale: [0.22, 0.25, 0.32],
    trackMarks: [0.05, 0.04, 0.035],      // tyre tracks are not lit, so their colour has to follow the scene
    glare: { color: [0.7, 0.82, 1.0], size: 0.22, strength: 0.35 },
    grade: { saturation: 0.92, contrast: 0.22, shadows: [0.88, 0.96, 1.16], highlights: [1.0, 1.0, 1.0] },
    // spot light carried by the truck (candela; falls off as 1 / distance^decay, gone by `distance`)
    headlights: { color: [1.0, 0.95, 0.86], intensity: 200, distance: 230, angle: 0.55, penumbra: 1, decay: 1.2 },
    floodlight: { color: [1.0, 0.92, 0.78], intensity: 32, distance: 85, decay: 1.4 },
  },
};

export function lightingById(id) {
  return LIGHTING[id] || LIGHTING.golden;
}
