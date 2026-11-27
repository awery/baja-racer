// Lighting presets (time of day). Plain data, no dependencies, so the terrain bake can use it in node.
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
};

export function lightingById(id) {
  return LIGHTING[id] || LIGHTING.golden;
}
