// Lighting presets (time of day). Plain data, no dependencies, so the terrain bake can use it in node.
// `sunDir` etc. describe the main directional light: the sun by day, the moon at night.
//
// sunDir points towards the sun (or moon), both the light and the disk painted in the sky.
// Golden hour keeps it at 17 degrees: lower, and mesa shadows swallow the whole course.
export const LIGHTING = {
  golden: {
    id: 'golden',
    name: 'Golden hour',
    // the painted sky (see sky.js); its horizon takes the fog colour so far terrain meets it seamlessly
    sky: {
      zenith: [0.09, 0.22, 0.6], falloff: 0.3, ground: [0.5, 0.42, 0.34],
      glow: [1.0, 0.58, 0.26], glowAmt: 1.5, disk: [40, 30, 16], diskSize: 0.022,
      cloudLit: [1.3, 0.98, 0.68], cloudShade: [0.3, 0.3, 0.4], cover: 0.44, edge: 0.06, cirrus: 0.5, cloudScale: 0.85, seed: 3.7,
    },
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
    dustDevils: 2,                // whirlwinds about at once (see dustDevils.js); none at night
    glare: { color: [1.0, 0.78, 0.5], size: 0.55, strength: 0.9 },
    grade: { saturation: 1.03, contrast: 0.2, shadows: [0.94, 0.99, 1.08], highlights: [1.06, 1.0, 0.9] },
  },
  midday: {
    id: 'midday',
    name: 'Midday',
    sky: {
      zenith: [0.06, 0.2, 0.66], falloff: 0.3, ground: [0.5, 0.45, 0.38],
      glow: [1.0, 0.96, 0.86], glowAmt: 0.6, disk: [60, 58, 52], diskSize: 0.02,
      cloudLit: [1.75, 1.75, 1.75], cloudShade: [0.36, 0.42, 0.56], cover: 0.36, edge: 0.05, cirrus: 0.2, cloudScale: 0.8, seed: 11.2,
    },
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
    dustDevils: 3,
    glare: { color: [1.0, 0.95, 0.85], size: 0.4, strength: 0.45 },
    grade: { saturation: 1.06, contrast: 0.14, shadows: [0.98, 1.0, 1.03], highlights: [1.02, 1.0, 0.97] },
  },
  // Moonlit night. The moon
  // plays the sun's part (direct light, real-time and baked shadows), just dim and blue; the truck's
  // headlights and the start-line floodlight do the rest.
  night: {
    id: 'night',
    name: 'Night',
    night: true,
    sky: {
      zenith: [0.005, 0.011, 0.034], falloff: 0.46, ground: [0.01, 0.014, 0.024],
      glow: [0.45, 0.6, 0.95], glowAmt: 0.16, disk: [2.6, 2.8, 3.2], diskSize: 0.013, moon: true, stars: 1,
      cloudLit: [0.085, 0.11, 0.17], cloudShade: [0.012, 0.017, 0.03], cover: 0.3, edge: 0.2, cirrus: 0.45, cloudScale: 0.8, seed: 6.1,
    },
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
    // levels: off, low (dipped, short), high, full (roof bar too: wider and further). `aim` is the point the
    // beam is centred on, as [height relative to the truck's centre, metres ahead].
    headlights: {
      color: [1.0, 0.95, 0.86], penumbra: 1, decay: 1.2,
      levels: [
        null,
        { intensity: 42, distance: 110, angle: 0.5, aim: [-0.8, 18] },
        { intensity: 200, distance: 230, angle: 0.55, aim: [-0.2, 30] },
        { intensity: 340, distance: 320, angle: 0.74, aim: [-0.1, 34] },
      ],
    },
    floodlight: { color: [1.0, 0.92, 0.78], intensity: 32, distance: 85, decay: 1.4 },
  },
  // Dust storm: a gale off the desert lifting the ground into the air. The sun is a pale disk in
  // a brown sky, the light is dim, orange and nearly shadowless, and the dust closes the view to a
  // few hundred metres, more in the lulls and less in the gusts (`fogGust`). `wind` scales the
  // gusts (flags, windsocks, the sound of the wind), `windVolume` how loud the wind is heard (the
  // engine has to stay audible over it), `dustDrift` how fast dust is carried off
  // downwind, `blowing` the sheets of dust streaming past. The truck feels none of it: the
  // physics is the same as on any other day, so lap times stay comparable.
  storm: {
    id: 'storm',
    name: 'Dust storm',
    sky: {
      zenith: [0.3, 0.22, 0.15], falloff: 0.7, ground: [0.42, 0.32, 0.22],
      glow: [1.0, 0.74, 0.46], glowAmt: 0.55, disk: [3.2, 2.7, 2.0], diskSize: 0.017,
      cloudLit: [0.78, 0.6, 0.43], cloudShade: [0.42, 0.32, 0.23], cover: 0.7, edge: 0.3, cirrus: 0.1, cloudScale: 1.3, seed: 21.4,
    },
    sunDir: [0.47, 0.62, 0.63],
    sunColor: [1.0, 0.84, 0.66],
    sunIntensity: 1.4,
    envIntensity: 0.6,
    ambientSky: [0.74, 0.64, 0.52],
    ambientGround: [0.52, 0.44, 0.35],
    fogColor: [0.62, 0.47, 0.32],
    fogDensity: 0.0042,
    fogGust: 0.7,
    exposure: 1.12,
    shadowRange: 46,
    fakeShadow: 0.14,
    dustLit: [0.74, 0.56, 0.39], dustShade: [0.46, 0.37, 0.28],
    wind: 1.7, windVolume: 0.55, dustDrift: 22,
    blowing: { count: 64, alpha: 0.42 },
    birds: false,
    glare: { color: [1.0, 0.8, 0.55], size: 0.7, strength: 0.3 },
    grade: { saturation: 0.78, contrast: 0.06, shadows: [1.0, 0.98, 0.96], highlights: [1.03, 1.0, 0.94] },
  },
};

export function lightingById(id) {
  return LIGHTING[id] || LIGHTING.golden;
}
