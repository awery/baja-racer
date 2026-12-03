// Track definition: closed spline centreline, resampled at 1 m, with authored
// features (jumps, whoops, dips). DOM-free.
import { clamp, smoothstep } from './noise.js';

export const TRACK_HALF_WIDTH = 7.5;
export const PAVED_HALF_WIDTH = 5;       // tarmac: a two-lane road down the middle of the course, dirt shoulders either side

// Course definitions.
//
// points:   control points (x, z) in metres. The loop runs counter-clockwise seen from above
//           (x to the right, z towards the viewer). Point 0 is the start/finish line.
// features: authored bumps, positioned by distance along the lap (metres)
//             jump   - smooth ramp of `len` metres rising to `h`, then a short drop
//             whoops - train of rollers between s0 and s1
//             dip    - smooth depression (wash crossing)
//             crest  - smooth rise (blind crest)
// paved:    stretches of tarmac, [from, to] in metres along the lap. On a loop a stretch that
//           runs through the start line starts at a negative distance.
// spurs:    where the road carries straight on and the course turns off it (a road closed off):
//           { s: lap distance where they part, len: metres of road beyond it, paved: how many of
//           those are tarmac }. The terrain grades and draws it; the course does not use it.
// terrain:  landscape parameters (see terrain.js)
//             mesas  - [x, z, rx, rz, rotation (deg), height, upper tier (0..1)]
//             playa  - dry lake bed [x, z, rx, rz], or null
// A course with `open: true` is a point-to-point stage: the points are a line from one end to the
// other, not a loop, and the race is one run from the start line to the finish line.
// start:    metres from the first point to the start line (room behind it for the paddock)
// finish:   metres from the finish line to the last point (room to stop)
// sectors:  how many parts the checkpoints cut the run into (one per kilometre if absent)
// terrain.cell - size of a height-map cell in metres (0.75 if absent). The map always has the
//                same number of cells, so 1.5 gives a map twice as wide: room for a long stage.
// A course with `playground: true` has no race: it is a free-drive area. Its extras:
// spawn:    where free drive starts [x, z, heading in degrees (90 = towards +x)]
// terrain.freeRoam - the lake bed counts as a driving surface everywhere (no off-track drag)
// terrain.stamps   - obstacles and soft ground pressed into the terrain (see stamps.js): lanes along +x
//                    in world space (x0, z), or laid along a course (s0, len, w);
//                    `label` puts up a name board (at `sign: [x, z]` if given, else at the lane's entry)
export const TRACKS = [
  {
    id: 'mesa',
    name: 'Mesa Loop',
    blurb: 'Fast, across the dry lake',
    points: [
      [-70, 298], [60, 300], [170, 290], [280, 250], [350, 155], [336, 42],
      [252, -14], [168, 42], [84, 112], [-14, 84], [-42, -14], [28, -112],
      [154, -154], [280, -210], [322, -322], [238, -406], [98, -392], [-42, -322],
      [-168, -350], [-300, -308], [-378, -196], [-336, -70], [-238, -14], [-210, 91],
      [-322, 168], [-364, 240], [-290, 300], [-180, 300],
    ],
    features: [
      { type: 'jump', s: 330, len: 16, h: 1.25 },
      { type: 'whoops', s0: 760, s1: 860, amp: 0.34, wl: 9.5 },
      { type: 'crest', s: 1160, len: 60, h: 2.4 },
      { type: 'jump', s: 1420, len: 18, h: 1.5 },
      { type: 'dip', s: 1700, len: 44, h: 1.7 },
      { type: 'jump', s: 2090, len: 20, h: 1.7 },
      { type: 'whoops', s0: 2360, s1: 2440, amp: 0.3, wl: 8.5 },
      { type: 'dip', s: 2700, len: 36, h: 1.3 },
      { type: 'jump', s: 3020, len: 15, h: 1.1 },
    ],
    autopilot: { aLat: 8.5, vMax: 52 },
    terrain: {
      seed: 20261127,
      hillAmp: 24, hillScale: 360, midAmp: 4.5, midScale: 95, badlands: 9,
      profileWindow: 22, trackRough: 1,
      mesas: [
        [150, -30, 52, 78, 35, 36, 0.5], [128, -268, 44, 60, -20, 30, 0], [-140, 185, 70, 44, 15, 34, 0.6],
        [-200, -170, 120, 78, -35, 62, 0.7], [470, -60, 70, 120, 10, 56, 0.4], [78, 196, 30, 36, 0, 20, 0],
        [-545, 60, 100, 150, 20, 76, 0.6], [490, 400, 130, 90, -25, 48, 0.3], [-90, 540, 170, 80, 8, 64, 0.5],
        [330, -600, 150, 85, 15, 70, 0.6], [-500, -530, 150, 120, 40, 86, 0.7], [575, -330, 80, 110, -15, 60, 0.2],
        [-610, 420, 90, 130, -30, 70, 0.5], [215, 520, 60, 48, 50, 30, 0], [-338, 418, 34, 40, 0, 26, 0.8],
        [20, -640, 110, 60, -10, 52, 0.4], [660, 130, 70, 100, 25, 66, 0.5], [-660, -190, 80, 120, 5, 64, 0.3],
        [36, 20, 16, 20, 0, 15, 0], [410, 250, 26, 22, 30, 17, 0], [-455, -330, 30, 40, 60, 24, 0.7],
      ],
      playa: [-70, -352, 255, 92],
    },
  },
  {
    id: 'ridge',
    name: 'Rattlesnake Ridge',
    blurb: 'Steep, rough, lots of jumps',
    points: [
      [-34, 196], [60, 197], [144, 174], [200, 110], [191, 26], [128, -26],
      [51, 8], [-8, 68], [-76, 51], [-94, -26], [-34, -94], [60, -110],
      [144, -153], [162, -230], [94, -280], [-8, -255], [-102, -212], [-196, -196],
      [-255, -119], [-238, -26], [-187, 51], [-212, 128], [-162, 191], [-94, 197],
    ],
    features: [
      { type: 'whoops', s0: 45, s1: 120, amp: 0.36, wl: 9 },
      { type: 'jump', s: 212, len: 16, h: 1.4 },
      { type: 'crest', s: 357, len: 50, h: 2.2 },
      { type: 'jump', s: 510, len: 18, h: 1.7 },
      { type: 'dip', s: 586, len: 36, h: 1.6 },
      { type: 'jump', s: 935, len: 18, h: 1.6 },
      { type: 'jump', s: 996, len: 16, h: 1.3 },
      { type: 'jump', s: 1285, len: 20, h: 1.7 },
      { type: 'whoops', s0: 1340, s1: 1412, amp: 0.38, wl: 10 },
      { type: 'jump', s: 1496, len: 16, h: 1.4 },
      { type: 'whoops', s0: 1904, s1: 1980, amp: 0.34, wl: 9 },
      { type: 'jump', s: 2057, len: 15, h: 1.2 },
    ],
    autopilot: { aLat: 8, vMax: 40 },
    terrain: {
      seed: 20270311,
      hillAmp: 30, hillScale: 250, midAmp: 6, midScale: 80, badlands: 10,
      profileWindow: 13, trackRough: 1.8,
      mesas: [
        [-166, -60, 34, 52, 15, 28, 0.6], [42, -189, 36, 30, 0, 24, 0.8], [81, 106, 48, 34, -20, 30, 0.5],
        [-136, 119, 26, 30, 0, 20, 0], [380, -90, 80, 130, 10, 60, 0.5], [350, 310, 110, 80, -25, 50, 0.4],
        [-480, 80, 90, 140, 15, 70, 0.6], [-420, -420, 120, 90, 35, 66, 0.6], [330, -480, 110, 70, 20, 58, 0.5],
        [-60, 450, 160, 70, 5, 56, 0.5], [-430, 380, 80, 100, -20, 60, 0.3], [600, 180, 80, 110, 20, 64, 0.5],
        [-640, -150, 80, 120, 5, 62, 0.3], [60, -620, 130, 70, -10, 60, 0.4], [620, -420, 90, 110, -15, 62, 0.3],
        [-40, -430, 230, 50, 6, 55, 0.4],
      ],
      playa: null,
    },
  },
  {
    id: 'wash',
    name: 'Coyote Wash',
    blurb: 'Sand, mud and a pond to cross',
    // start line on the north straight, heading west; then south through the hills, east over the
    // dunes with the wind, north across the dry lake (which is not dry everywhere) and back
    points: [
      [60, -250], [-60, -255], [-170, -235], [-260, -170], [-290, -70], [-230, 10],
      [-290, 90], [-300, 180], [-240, 250], [-140, 275], [-20, 280], [100, 270],
      [200, 235], [280, 160], [310, 60], [300, -50], [330, -150], [280, -230], [170, -250],
    ],
    features: [
      { type: 'whoops', s0: 350, s1: 420, amp: 0.32, wl: 9.5 },
      { type: 'jump', s: 1335, len: 16, h: 1.2 },
      { type: 'jump', s: 1900, len: 16, h: 1.3 },
    ],
    autopilot: { aLat: 8, vMax: 44 },
    terrain: {
      seed: 20281203,
      hillAmp: 22, hillScale: 320, midAmp: 4.5, midScale: 90, badlands: 8,
      profileWindow: 20, trackRough: 1.1,
      mesas: [
        [0, 0, 60, 90, 20, 40, 0.5], [-110, 80, 40, 50, -10, 28, 0.6], [120, -110, 50, 40, 10, 30, 0.4],
        [-480, -60, 80, 130, 10, 60, 0.5], [-430, 330, 90, 80, -20, 55, 0.4], [20, -470, 150, 70, 5, 58, 0.5],
        [520, -330, 100, 90, 25, 62, 0.4], [600, 120, 70, 130, -10, 64, 0.6], [330, 470, 120, 70, 15, 56, 0.3],
        [-140, 520, 140, 60, -5, 54, 0.5], [-620, 300, 90, 110, 20, 60, 0.3], [-560, -420, 110, 90, 30, 64, 0.5],
        [640, -560, 100, 90, 0, 60, 0.4],
      ],
      playa: [300, 50, 130, 190],
      // soft ground. Stamps with `s0` are laid along the course (see terrain.js); the dune field
      // lies in world space, its wind blowing towards +x, the way the course crosses it.
      stamps: [
        { type: 'sandpit', s0: 596, len: 100, w: 40, natural: true, seed: 2 },
        { type: 'dunes', x0: -200, x1: 120, z: 280, w: 180, h: 3.5, wl: 40, soft: 0.4, seed: 5, edge: 26, worn: 0.3 },
        { type: 'ford', s0: 1512, len: 86, w: 70, natural: true, shallow: 0.3, deep: 0.55, seed: 4 },
        { type: 'mudbog', s0: 1640, len: 60, w: 44, natural: true, seed: 9 },
      ],
    },
  },
  {
    id: 'highway',
    name: 'Ghost Highway',
    blurb: 'An old highway, half of it gone',
    // An old two-lane highway and the desert between two stretches of it. East on the tarmac
    // across the dry lake and round a long bend to where the road is closed (it carries on
    // behind the barriers as a spur) and the course swerves off it to the left; north through
    // the washes on dirt; west over a pass on the highway again, down to a hairpin;
    // then where the road is washed out, south and east through the hills and back to the lake.
    points: [
      [-150, 395], [0, 395], [150, 392], [290, 372], [410, 315], [490, 215], [520, 95], [516, -10],
      [512, -70], [488, -128], [438, -158], [398, -205], [405, -275], [450, -335], [452, -420], [395, -510],
      [290, -568], [170, -590], [95, -575], [40, -525], [0, -455], [-50, -400], [-110, -385], [-170, -410],
      [-225, -452], [-268, -500], [-312, -530], [-345, -498], [-332, -438], [-340, -380], [-375, -325],
      [-450, -260], [-520, -150], [-510, -20], [-420, 55], [-320, 10], [-240, -70], [-140, -110], [-60, -40], [-90, 70],
      [-190, 130], [-310, 170], [-430, 210], [-530, 290], [-520, 380], [-430, 402], [-290, 396],
    ],
    paved: [[-360, 988], [1850, 2730]],
    spurs: [{ s: 985, len: 230, paved: 150 }],
    features: [
      { type: 'whoops', s0: 1590, s1: 1670, amp: 0.34, wl: 10 },
      { type: 'jump', s: 1755, len: 16, h: 1.3 },
      { type: 'dip', s: 2790, len: 40, h: 1.5 },
      { type: 'jump', s: 2880, len: 16, h: 1.2 },
      { type: 'whoops', s0: 3180, s1: 3260, amp: 0.34, wl: 9.5 },
      { type: 'jump', s: 3310, len: 18, h: 1.4 },
      { type: 'whoops', s0: 3620, s1: 3700, amp: 0.3, wl: 9 },
      { type: 'dip', s: 3780, len: 36, h: 1.3 },
      { type: 'jump', s: 3950, len: 18, h: 1.5 },
    ],
    autopilot: { aLat: 8, aLatPaved: 10, vMax: 54 },
    terrain: {
      seed: 20311201,
      hillAmp: 22, hillScale: 340, midAmp: 4.5, midScale: 95, badlands: 9,
      profileWindow: 24, trackRough: 1.2,
      // the pass: a low range across the north-west, crossed at its saddle
      ranges: [[-60, -760, -200, -260, 240, 40, 0.08]],
      mesas: [
        [345, 150, 60, 85, 20, 38, 0.5], [660, 150, 70, 110, -10, 52, 0.4], [300, -150, 70, 55, 30, 34, 0.6],
        [120, 130, 80, 60, -15, 40, 0.5], [60, -180, 60, 80, 10, 36, 0], [640, -330, 80, 100, 15, 56, 0.5],
        [220, -400, 44, 60, -20, 30, 0.7], [-330, -150, 60, 50, 25, 32, 0.4], [-250, 285, 62, 34, 5, 26, 0],
        [-660, -330, 90, 110, -15, 60, 0.5], [-680, 120, 80, 120, 10, 62, 0.4], [520, -660, 120, 70, 20, 58, 0.5],
        [-440, 640, 120, 70, -10, 56, 0.4], [80, 660, 150, 70, 5, 60, 0.5], [520, 560, 110, 80, 25, 58, 0.3],
        [700, 420, 70, 100, -20, 62, 0.5], [-640, -620, 110, 90, 30, 66, 0.5], [-700, 480, 80, 100, 15, 60, 0.3],
      ],
      playa: [-60, 400, 430, 120],
    },
  },
  {
    id: 'pass',
    name: 'Vulture Pass',
    blurb: 'One long run over a mountain pass',
    open: true, start: 90, finish: 170,
    // south-west to north-east in three long legs: east along the dry lake, back west through the
    // canyon between the mesas, then up over the pass and east again with the wind over the dunes
    points: [
      [-1130, 560], [-1040, 660], [-930, 750], [-800, 810], [-660, 840], [-520, 830], [-380, 860], [-240, 900], [-110, 890],
      [10, 830], [100, 900], [220, 990], [360, 1040], [510, 1010], [640, 920], [730, 790],
      [710, 650], [770, 530], [890, 450], [990, 340], [990, 200], [900, 100], [770, 90],
      [650, 160], [540, 150], [450, 40], [340, 0], [240, 80], [130, 150], [20, 120], [-70, 20], [-180, -10],
      [-280, 70], [-390, 140], [-500, 100], [-580, 10], [-690, 10], [-790, 90], [-900, 100], [-990, 30],
      [-1020, -90], [-980, -190], [-880, -230], [-760, -220], [-690, -260], [-700, -320], [-790, -340], [-890, -330],
      [-960, -380], [-940, -450], [-850, -500], [-740, -520], [-620, -600], [-540, -710], [-440, -810],
      [-310, -880], [-170, -910], [-30, -900], [110, -920],
      [240, -980], [370, -960], [450, -860], [540, -770], [660, -760], [760, -830], [880, -820], [960, -720], [1040, -620], [1120, -520],
    ],
    features: [
      { type: 'jump', s: 1445, len: 16, h: 1.2 },
      { type: 'crest', s: 1780, len: 60, h: 2.2 },
      { type: 'whoops', s0: 1880, s1: 1960, amp: 0.34, wl: 10.5 },
      { type: 'dip', s: 2625, len: 44, h: 1.6 },
      { type: 'whoops', s0: 3705, s1: 3775, amp: 0.32, wl: 10.5 },
      { type: 'jump', s: 3835, len: 16, h: 1.3 },
      { type: 'whoops', s0: 4360, s1: 4440, amp: 0.36, wl: 10.5 },
      { type: 'dip', s: 4475, len: 40, h: 1.4 },
      { type: 'jump', s: 5330, len: 18, h: 1.4 },
      { type: 'jump', s: 6530, len: 18, h: 1.1 },
      { type: 'whoops', s0: 7850, s1: 7930, amp: 0.32, wl: 10.5 },
      { type: 'jump', s: 8440, len: 18, h: 1.5 },
    ],
    autopilot: { aLat: 8, vMax: 50 },
    terrain: {
      cell: 1.5,
      seed: 20291130,
      hillAmp: 34, hillScale: 520, midAmp: 6, midScale: 120, badlands: 11,
      profileWindow: 26, trackRough: 1.1,
      ranges: [[-1500, -400, 250, -360, 290, 62]],
      mesas: [
        [816, 216, 83, 75, -69, 53, 0], [796, -61, 77, 108, 15, 43, 0], [619, 45, 48, 58, 1, 57, 0.4], 
        [686, 282, 59, 59, -89, 52, 0.5], [383, 168, 74, 63, 38, 41, 0], [406, -135, 54, 85, -67, 55, 0.7], 
        [156, -32, 78, 68, 47, 39, 0.5], [43, 301, 93, 93, -26, 42, 0], [-153, 131, 58, 59, -84, 40, 0.5], 
        [34, -65, 72, 54, -9, 52, 0], [-319, -91, 95, 84, 88, 37, 0.7], [-287, 243, 58, 47, 29, 39, 0.4], 
        [-419, 20, 71, 71, -62, 43, 0], [-624, 174, 61, 70, -55, 42, 0], [-854, -43, 62, 97, -49, 39, 0], 
        [-780, 233, 75, 72, -21, 36, 0], [-1115, 97, 91, 70, -19, 56, 0.6], [1391, 1447, 113, 123, -2, 89, 0], 
        [590, -1017, 66, 96, 55, 57, 0.5], [-853, 1333, 79, 75, -51, 82, 0.5], [1243, -961, 52, 66, -86, 93, 0.3], 
        [1286, 252, 113, 80, 59, 78, 0], [482, 1459, 60, 76, 26, 85, 0.6], [-766, -919, 59, 45, 24, 60, 0], 
        [225, -742, 103, 80, 45, 53, 0.2], [1304, 1202, 81, 74, 21, 98, 0.4], [714, -1371, 155, 157, 52, 86, 0.5], 
        [251, 413, 74, 74, 58, 61, 0.6], [224, 1326, 182, 177, 49, 81, 0.3], [1455, 700, 143, 130, 50, 102, 0], 
        [-562, -1274, 66, 48, -68, 67, 0.2], [1017, -973, 84, 89, -61, 73, 0], [1268, -52, 133, 89, 22, 81, 0.4], 
        [-410, 407, 81, 54, 22, 53, 0.2], [-1297, -1133, 98, 65, 28, 85, 0], [1197, 1444, 79, 71, 81, 77, 0], 
        [559, -199, 61, 44, -74, 56, 0.4], [1189, -1436, 92, 80, -34, 96, 0.7], [825, 1053, 51, 67, -7, 75, 0], 
        [1055, 657, 68, 77, 65, 68, 0], [-1412, 42, 124, 125, -76, 105, 0], [-1475, -1397, 65, 90, -67, 82, 0.4], 
        [-891, -1310, 93, 99, -20, 100, 0], [-185, 1386, 87, 98, 7, 100, 0.4], [-1248, 782, 156, 167, -85, 88, 0.6], 
        [531, -398, 102, 134, 62, 60, 0.3], [1002, -1368, 55, 57, -37, 93, 0.7], [-112, 1121, 85, 87, -52, 72, 0], 
        [293, -1282, 178, 173, -66, 94, 0.6], [490, 647, 92, 70, 22, 48, 0], [-1299, 260, 88, 62, -44, 78, 0], 
        [-1169, -701, 205, 165, -25, 77, 0.6], [-544, 561, 60, 70, 78, 60, 0.3], [45, -1182, 101, 92, -44, 54, 0.2], 
        [63, 612, 120, 116, -77, 67, 0], [987, 1234, 130, 117, -17, 96, 0.3], [-988, 1400, 57, 54, 89, 93, 0], 
        [743, -524, 103, 102, 57, 42, 0.5], [-1452, 1396, 98, 77, -31, 65, 0.6], [1324, -734, 116, 103, 68, 77, 0.3], 
        [1059, -1191, 72, 80, -89, 80, 0.7], [-1455, 626, 51, 53, -48, 81, 0], [1379, 974, 138, 131, 79, 96, 0.5], 
        [-522, 1478, 152, 133, 52, 104, 0.7],
      ],
      playa: [-560, 850, 520, 170],
      // a pond and mud at the east end of the lake, dunes beyond the pass (crossed with the wind)
      // and a sandy wash after them
      stamps: [
        { type: 'ford', s0: 870, len: 90, w: 70, natural: true, shallow: 0.3, deep: 0.55, seed: 4 },
        { type: 'mudbog', s0: 1010, len: 60, w: 44, natural: true, seed: 9 },
        { type: 'dunes', x0: -400, x1: 160, z: -890, w: 240, h: 4, wl: 44, soft: 0.4, seed: 5, edge: 30, worn: 0.3 },
        { type: 'sandpit', s0: 7470, len: 100, w: 40, natural: true, seed: 2 },
      ],
    },
  },
  {
    id: 'peak',
    name: 'Picacho Climb',
    blurb: 'Hill climb, 180 m up',
    open: true, start: 90, finish: 130, sectors: 4,
    // from the flat south-west of the mountain: a traverse of its south face, a hairpin and a
    // steep step onto its western shoulder, a second hairpin, then east along the skyline: over
    // the west top, down into the saddle and up the wall to the summit
    points: [
      [-560, 500], [-450, 465], [-340, 440], [-240, 425], [-205, 362], [-148, 315], [-76, 294], [-6, 278], [58, 238],
      [100, 174], [150, 170], [188, 138], [165, 100], [115, 112],
      [60, 128], [0, 132], [-60, 120], [-120, 100], [-165, 75],
      [-200, 50], [-205, 15], [-175, -8],
      [-120, -30], [-60, -45], [0, -62], [40, -85],
      [90, -100], [135, -115], [170, -130], [205, -144], [240, -158], [270, -178], [300, -190], [330, -195], [360, -200],
    ],
    features: [
      { type: 'jump', s: 545, len: 14, h: 0.9 },
      { type: 'whoops', s0: 1105, s1: 1175, amp: 0.3, wl: 9 },
    ],
    autopilot: { aLat: 8, vMax: 44 },
    terrain: {
      seed: 20301201,
      hillAmp: 12, hillScale: 330, midAmp: 3, midScale: 90, badlands: 7,
      profileWindow: 34, trackRough: 1.3,
      // the mountain: a ridge with a lower west top, a saddle and the summit at its east end
      ranges: [[-100, -60, 330, -175, 520, 200, 0.1]],
      mesas: [
        [-420, 180, 60, 80, 20, 40, 0.5], [-150, 620, 90, 60, -15, 44, 0.4], [250, 520, 80, 60, 10, 46, 0.5],
        [560, 300, 70, 100, -20, 52, 0.4], [620, -150, 80, 110, 15, 56, 0.5], [-520, -200, 90, 120, 10, 58, 0.5],
        [-300, -560, 120, 80, -25, 60, 0.4], [150, -620, 140, 70, 5, 62, 0.5], [520, -520, 100, 90, 30, 58, 0.4],
        [-700, 300, 70, 100, -10, 60, 0.3], [-380, 700, 100, 70, 15, 56, 0.5], [650, 620, 110, 90, -20, 62, 0.4],
        [-700, -560, 110, 100, 25, 64, 0.5], [0, 780, 150, 70, 0, 60, 0.5], [760, 100, 80, 120, 10, 64, 0.5],
        [-780, 0, 80, 130, 5, 66, 0.4],
      ],
      playa: null,
    },
  },
  {
    id: 'proving',
    name: 'Proving Ground',
    blurb: 'Obstacles to try the truck on',
    playground: true,
    spawn: [-205, 30, 90],
    // a perimeter road round the lake (the autopilot laps it in the menu); the obstacles are inside
    points: [
      // (three corners are banked, see the stamps: those are even arcs of 70 m, a point every 27 m)
      [-60, 170], [60, 170], [190, 170], [332.5, 170], [360, 170], [386.8, 164.7], [409.5, 149.5], [424.7, 126.8], [430, 100], [430, 72.5],
      [430, 0], [430, -75], [430, -150], [409.5, -199.5], [360, -220], [190, -220], [60, -220], [-60, -220],
      [-162.5, -220], [-190, -220], [-216.8, -214.7], [-239.5, -199.5], [-254.7, -176.8], [-260, -150], [-260, -122.5],
      [-260, -75], [-260, 0], [-260, 72.5], [-260, 100], [-254.7, 126.8], [-239.5, 149.5], [-216.8, 164.7], [-190, 170], [-162.5, 170],
    ],
    features: [],
    autopilot: { aLat: 7.5, vMax: 34 },
    terrain: {
      seed: 20271127,
      hillAmp: 22, hillScale: 330, midAmp: 4, midScale: 90, badlands: 8,
      profileWindow: 22, trackRough: 0.6,
      mesas: [
        [-470, -120, 70, 110, 10, 58, 0.5], [-430, 250, 90, 70, -20, 52, 0.4], [-120, 420, 130, 60, 5, 50, 0.5],
        [250, 400, 100, 70, 20, 56, 0.3], [620, 110, 70, 120, -10, 62, 0.6], [600, -300, 90, 80, 30, 54, 0.4],
        [120, -430, 140, 60, -5, 58, 0.5], [-250, -420, 100, 70, 15, 50, 0.3], [640, -480, 110, 90, 0, 66, 0.4],
        [-640, 460, 100, 100, 25, 64, 0.5], [-650, -420, 90, 110, -15, 60, 0.3], [620, 500, 100, 90, 10, 60, 0.4],
      ],
      playa: [85, -25, 470, 300],
      freeRoam: true,
      stamps: [
        // a lane of its own north of the whoops: crawled, not raced, so it needs no run-up.
        // `gap` is the truck's wheelbase, which puts diagonally opposite wheels over holes together
        { type: 'articulation', label: 'ARTICULATION', x0: -60, n: 8, gap: 3.2, hole: 3, lead: 2, depth: 1, z: 134, w: 7 },
        { type: 'whoops', label: 'WHOOPS', x0: -170, x1: -62, z: 100, w: 12, h: 0.7, wl: 9 },
        { type: 'whoops', label: 'BIG WHOOPS', x0: -20, x1: 120, z: 100, w: 12, h: 1.1, wl: 14 },
        { type: 'whoops', label: 'OFFSET BUMPS', stagger: true, x0: -170, x1: -74, z: 70, w: 10, h: 0.55, wl: 8 },
        { type: 'whoops', label: 'WASHBOARD', x0: -40, x1: 41, z: 70, w: 10, h: 0.12, wl: 3 },
        { type: 'humps', label: 'SPEED BUMPS', x0: 75, n: 6, gap: 14, len: 3.2, z: 70, w: 10, h: 0.35 },
        { type: 'kicker', label: 'JUMP 1.0 m', x0: -150, len: 12, z: 30, w: 14, h: 1.0 },
        { type: 'kicker', label: 'JUMP 1.7 m', x0: -80, len: 16, z: 30, w: 14, h: 1.7 },
        { type: 'table', label: 'TABLETOP 2.6 m', x0: 10, up: 22, top: 16, down: 26, z: 30, w: 16, h: 2.6 },
        { type: 'steps', label: 'STEPS 0.8 m', x0: -170, ramp: 46, flat: 12, n: 3, drop: 0.8, tread: 12, z: -10, w: 12 },
        { type: 'ditches', label: 'DITCHES', x0: -50, x1: 60, z: -10, w: 12, depth: 0.6, width: 5, gap: 13, skew: 0.7 },
        { type: 'camber', label: 'SIDE SLOPE 20°', x0: -170, x1: -60, z: -48, w: 13, angle: 20, back: 8 },
        { type: 'camber', label: 'SIDE SLOPE 30°', x0: -20, x1: 100, z: -48, w: 12, angle: 30, back: 9 },
        { type: 'hill', label: 'CLIMB 25%', x0: -170, up: 32, top: 10, down: 20, z: -100, w: 14, h: 8 },
        { type: 'hill', label: 'CLIMB 40%', x0: -85, up: 20, top: 10, down: 20, z: -100, w: 14, h: 8 },
        { type: 'hill', label: 'CLIMB 70%', x0: -10, up: 11.5, top: 10, down: 22, z: -100, w: 14, h: 8 },
        {
          // in a lane of its own, so the hill climbs keep a clear run-up from both ends
          type: 'rockclimb', label: 'ROCK CLIMB', x0: -60, up: 84, top: 12, down: 26, z: -160, w: 18, h: 12, seed: 7,
          // boulders to thread between: [metres up the lane, metres across from its centre line, size]
          boulders: [
            [10, -6.5, 1.3], [10, 6.8, 1.2], [19, 1.5, 1.4], [27, -5.0, 1.5], [29, 7.2, 1.1], [36, 3.5, 1.3], [37, -8, 1.0],
            [45, -2.0, 1.6], [52, 6.0, 1.4], [54, -7.2, 1.2], [61, 0.8, 1.2], [68, -5.5, 1.5], [70, 6.5, 1.3],
            [78, 2.5, 1.4], [80, -7.5, 1.1], [88, -1.0, 1.2], [90, 7.5, 1.3],
          ],
        },
        { type: 'sandpit', label: 'SOFT SAND', x0: -198, x1: -98, z: -160, w: 14 },
        { type: 'mudbog', label: 'MUD BOG', x0: 82, x1: 138, z: -160, w: 13 },
        { type: 'ford', label: 'WATER SPLASH', x0: 152, x1: 214, z: -160, w: 13, ramp: 11, shallow: 0.35, deep: 0.8 },
        // east end: a dune field, firmer than the sand pit (`soft`), the wind blowing towards +x
        { type: 'dunes', label: 'DUNES', x0: 236, x1: 394, z: -25, w: 290, h: 7.5, wl: 40, soft: 0.65, seed: 11, sign: [229, 52] },
        // three corners of the perimeter road; the fourth (430, -220) stays flat, to compare
        { type: 'bank', label: 'BANKED TURN 20°', s0: 380, len: 190, w: 15, angle: 20, ease: 50 },
        { type: 'bank', label: 'BANKED TURN 30°', s0: 1400, len: 190, w: 15, angle: 30, ease: 50 },
        { type: 'bank', label: 'BANKED TURN 15°', s0: 1760, len: 190, w: 15, angle: 15, ease: 50 },
        { type: 'ring', label: 'SKID PAD', cx: 165, cz: 0, r: 38, t: 1.6 },
        { type: 'ring', cx: 165, cz: 0, r: 15, t: 1.6 },
      ],
    },
  },
];

export function trackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export class Track {
  constructor(def = TRACKS[0]) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.halfWidth = TRACK_HALF_WIDTH;
    this.open = !!def.open;
    this._build();
    this._pave();
    // spurs, as a point and a direction each (the course's, where they part)
    this.spurs = (def.spurs || []).map((sp) => { const p = this.sample(sp.s, {}); return { ...sp, x: p.x, z: p.z, tx: p.tx, tz: p.tz }; });
    // where the race starts and ends, as distances along the centreline, and where the truck
    // waits for the start. On a loop the line is at 0 and the lap is the whole length.
    this.startS = this.open ? def.start : 0;
    this.finishS = this.open ? this.length - def.finish : 0;
    this.gridS = this.open ? this.startS - 14 : this.length - 14;
    this.raceLength = this.open ? this.finishS - this.startS : this.length;
  }

  _build() {
    if (this.open) return this._buildOpen();
    const cps = this.def.points, n = cps.length;
    // dense sampling
    const dense = [];
    const SUB = 64;
    for (let i = 0; i < n; i++) {
      const p0 = cps[(i - 1 + n) % n], p1 = cps[i], p2 = cps[(i + 1) % n], p3 = cps[(i + 2) % n];
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    // cumulative length
    const m = dense.length;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) {
      const a = dense[i], b = dense[(i + 1) % m];
      cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    const total = cum[m];
    const count = Math.round(total);       // ~1 m spacing
    const step = total / count;
    this.length = total;
    this.count = count;
    this.step = step;
    this.px = new Float32Array(count);
    this.pz = new Float32Array(count);
    this.tx = new Float32Array(count);
    this.tz = new Float32Array(count);
    this.curv = new Float32Array(count);
    this.py = new Float32Array(count);     // filled by terrain (final surface height)
    this.feat = new Float32Array(count);   // feature height offset along centreline
    let k = 0;
    for (let i = 0; i < count; i++) {
      const s = i * step;
      while (k < m - 1 && cum[k + 1] < s) k++;
      const a = dense[k], b = dense[(k + 1) % m];
      const f = (s - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]);
      this.px[i] = a[0] + (b[0] - a[0]) * f;
      this.pz[i] = a[1] + (b[1] - a[1]) * f;
    }
    for (let i = 0; i < count; i++) {
      const a = (i - 1 + count) % count, b = (i + 1) % count;
      const dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    // signed curvature (positive = left turn), smoothed
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = (i - 3 + count) % count, b = (i + 3) % count;
      const cross = this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b]; // sin of heading change (left positive)
      raw[i] = Math.asin(clamp(cross, -1, 1)) / (6 * step);
    }
    const W = 6;
    for (let i = 0; i < count; i++) {
      let s = 0;
      for (let j = -W; j <= W; j++) s += raw[(i + j + count) % count];
      this.curv[i] = s / (2 * W + 1);
    }
    for (let i = 0; i < count; i++) this.feat[i] = this.featureOffset(i * step);
    this._buildGrid();
  }

  // The same for a line with two ends: samples run from the first point to the last one
  // inclusive, and nothing wraps (neighbours beyond an end are the end itself).
  _buildOpen() {
    const cps = this.def.points, n = cps.length;
    // the spline needs a point before the first and after the last: mirror their neighbours
    const cp = (i) => (i < 0 ? [2 * cps[0][0] - cps[1][0], 2 * cps[0][1] - cps[1][1]]
      : i >= n ? [2 * cps[n - 1][0] - cps[n - 2][0], 2 * cps[n - 1][1] - cps[n - 2][1]] : cps[i]);
    const dense = [], SUB = 64;
    for (let i = 0; i < n - 1; i++) {
      const p0 = cp(i - 1), p1 = cp(i), p2 = cp(i + 1), p3 = cp(i + 2);
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        dense.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
      }
    }
    dense.push(cps[n - 1]);
    const m = dense.length - 1;
    const cum = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) cum[i + 1] = cum[i] + Math.hypot(dense[i + 1][0] - dense[i][0], dense[i + 1][1] - dense[i][1]);
    const total = cum[m];
    const count = Math.round(total) + 1;   // ~1 m spacing, a sample at each end
    const step = total / (count - 1);
    this.length = total; this.count = count; this.step = step;
    for (const k of ['px', 'pz', 'tx', 'tz', 'curv', 'py', 'feat']) this[k] = new Float32Array(count);
    let k = 0;
    for (let i = 0; i < count; i++) {
      const s = Math.min(total, i * step);
      while (k < m - 1 && cum[k + 1] < s) k++;
      const a = dense[k], b = dense[k + 1];
      const f = (s - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]);
      this.px[i] = a[0] + (b[0] - a[0]) * f;
      this.pz[i] = a[1] + (b[1] - a[1]) * f;
    }
    const at = (i) => (i < 0 ? 0 : i >= count ? count - 1 : i);
    for (let i = 0; i < count; i++) {
      const a = at(i - 1), b = at(i + 1);
      const dx = this.px[b] - this.px[a], dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = at(i - 3), b = at(i + 3);
      const cross = this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b];
      raw[i] = Math.asin(clamp(cross, -1, 1)) / Math.max(1, b - a) / step;
    }
    const W = 6;
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let j = -W; j <= W; j++) sum += raw[at(i + j)];
      this.curv[i] = sum / (2 * W + 1);
    }
    for (let i = 0; i < count; i++) this.feat[i] = this.featureOffset(i * step);
    this._buildGrid();
  }

  // Tarmac (def.paved): how paved the road is at each sample, 0 or 1, the pavement ending over a
  // few metres. null on a course that has none.
  _pave() {
    this.paved = null;
    const runs = this.def.paved;
    if (!runs) return;
    const n = this.count, L = this.length, E = 3;
    this.paved = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let p = 0;
      for (const [a, b] of runs) for (const turn of this.open ? [0] : [0, L]) {
        const s = i * this.step - turn;
        p = Math.max(p, smoothstep(a - E, a + E, s) * (1 - smoothstep(b - E, b + E, s)));
      }
      this.paved[i] = p;
    }
  }

  // how paved the road is at lap distance s (0 or 1, in between where the pavement ends)
  pavedAt(s) {
    if (!this.paved) return 0;
    const f = this.wrapS(s) / this.step, n = this.count, i = Math.min(n - 1, Math.floor(f)), j = this.open ? Math.min(n - 1, i + 1) : (i + 1) % n;
    return this.paved[i] + (this.paved[j] - this.paved[i]) * (f - Math.floor(f));
  }

  // coarse lookup grid for global nearest queries
  _buildGrid() {
    const count = this.count;
    this._gridCell = 40;
    this._grid = new Map();
    for (let i = 0; i < count; i += 4) {
      const key = this._key(this.px[i], this.pz[i]);
      let arr = this._grid.get(key);
      if (!arr) this._grid.set(key, (arr = []));
      arr.push(i);
    }
  }

  _key(x, z) {
    return (Math.floor(x / this._gridCell) + 512) * 1024 + (Math.floor(z / this._gridCell) + 512);
  }

  // a distance along the course brought into range: wrapped round a loop, held at the ends of a stage
  wrapS(s) {
    const L = this.length;
    if (this.open) return s < 0 ? 0 : s > L ? L : s;
    return ((s % L) + L) % L;
  }

  // Height offset contributed by authored features at lap distance s
  featureOffset(s) {
    let h = 0;
    const L = this.length;
    for (const f of this.def.features) {
      if (f.type === 'whoops') {
        if (s > f.s0 && s < f.s1) {
          const env = smoothstep(f.s0, f.s0 + 10, s) * (1 - smoothstep(f.s1 - 10, f.s1, s));
          h += f.amp * env * (0.5 - 0.5 * Math.cos((2 * Math.PI * (s - f.s0)) / f.wl)) * 2 - f.amp * env * 0.6;
        }
        continue;
      }
      let d = s - f.s;
      if (!this.open) { if (d > L / 2) d -= L; else if (d < -L / 2) d += L; }
      if (f.type === 'jump') {
        // ramp up over len (ending at d=0), rounded lip, then drop over ~len*0.3
        if (d > -f.len && d <= 0) {
          const t = (d + f.len) / f.len;
          h += f.h * t * t * (3 - 2 * t) * (0.55 + 0.45 * t);
        } else if (d > 0 && d < f.len * 0.3) {
          const t = d / (f.len * 0.3);
          h += f.h * (1 - t * t * (3 - 2 * t));
        }
      } else if (f.type === 'dip' || f.type === 'crest') {
        const t = Math.abs(d) / (f.len * 0.5);
        if (t < 1) {
          const c = 0.5 + 0.5 * Math.cos(Math.PI * t);
          h += (f.type === 'dip' ? -1 : 1) * f.h * c;
        }
      }
    }
    return h;
  }

  // Nearest centreline point. `hint` is a previous sample index (or -1 for a global search).
  // Returns { i, s, d, dist } where d is the signed lateral offset (positive = left of travel).
  nearest(x, z, hint = -1, out = {}) {
    const n = this.count;
    let best = -1, bestD = Infinity;
    if (hint >= 0) {
      for (let j = -30; j <= 30; j++) {
        let i = hint + j;
        if (this.open) { if (i < 0 || i >= n) continue; } else i = (i + n) % n;
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
      if (bestD > 60 * 60) best = -1;       // lost: fall back to global search
    }
    if (best < 0) {
      bestD = Infinity;
      const gc = this._gridCell;
      const cx = Math.floor(x / gc), cz = Math.floor(z / gc);
      for (let r = 1; r <= 40 && best < 0; r++) {
        for (let ix = cx - r; ix <= cx + r; ix++) {
          for (let iz = cz - r; iz <= cz + r; iz++) {
            const arr = this._grid.get((ix + 512) * 1024 + (iz + 512));
            if (!arr) continue;
            for (const i of arr) {
              const dx = x - this.px[i], dz = z - this.pz[i];
              const d2 = dx * dx + dz * dz;
              if (d2 < bestD) { bestD = d2; best = i; }
            }
          }
        }
      }
      if (best < 0) best = 0;
      // refine around the coarse hit
      const c = best;
      for (let j = -4; j <= 4; j++) {
        let i = c + j;
        if (this.open) { if (i < 0 || i >= n) continue; } else i = (i + n) % n;
        const dx = x - this.px[i], dz = z - this.pz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD) { bestD = d2; best = i; }
      }
    }
    // project on the tangent for a fractional position
    const dx = x - this.px[best], dz = z - this.pz[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const lat = dx * this.tz[best] - dz * this.tx[best];
    out.i = best;
    out.s = this.wrapS(best * this.step + along);
    out.d = lat;
    out.dist = Math.abs(lat);
    return out;
  }

  // Interpolated centreline sample at lap distance s
  sample(s, out = {}) {
    const n = this.count;
    const f = this.wrapS(s) / this.step;
    let i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    if (this.open && f >= n - 1) { i = n - 2; j = n - 1; t = 1; }
    out.x = this.px[i] + (this.px[j] - this.px[i]) * t;
    out.z = this.pz[i] + (this.pz[j] - this.pz[i]) * t;
    out.y = this.py[i] + (this.py[j] - this.py[i]) * t;
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t;
    const tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l; out.tz = tz / l;
    out.curv = this.curv[i] + (this.curv[j] - this.curv[i]) * t;
    out.i = i;
    return out;
  }

  // Largest |curvature| between s and s + ahead
  maxCurvature(s, ahead) {
    const n = this.count;
    const i0 = Math.floor(this.wrapS(s) / this.step);
    const cnt = Math.ceil(ahead / this.step);
    let m = 0;
    for (let k = 0; k <= cnt; k += 2) {
      if (this.open && i0 + k >= n) break;
      const c = Math.abs(this.curv[(i0 + k) % n]);
      if (c > m) m = c;
    }
    return m;
  }
}
