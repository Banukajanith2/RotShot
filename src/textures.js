// Every texture in RotShot is drawn here with Phaser Graphics at startup.
// No image files are needed.
//
// Art style: the GROUND is seen from above, but everything standing on it
// (characters, trees, rocks, bushes) is drawn from the side, "storybook"
// style. Each sprite's origin is the point where it touches the ground, so
// sorting by y makes things overlap correctly.
//
// Characters face RIGHT in their textures and are mirrored with flipX to
// face left. The gun is a separate sprite that rotates toward the aim.
import Phaser from 'phaser';

const OUTLINE = 0x2b1a0e;
const SKIN = 0xf1c79a;

// ---------------------------------------------------------------------------
// Shared sizes (used by the scenes to place things correctly)
// ---------------------------------------------------------------------------
// Characters: texture size and the feet point inside it. The drawings below
// use feet at x = 20, then get shifted right by CHAR_SHIFT so the feet sit in
// the exact middle of the texture. That matters because Phaser's flipX
// mirrors around the texture centre; centred feet mean no jump when turning.
const CHAR_SHIFT = 10;
export const CHAR_W = 60;
export const CHAR_H = 54;
export const CHAR_ORIGIN_X = 0.5;
export const CHAR_ORIGIN_Y = 50 / CHAR_H;
export const WALK_FRAMES = 2; // textures are named key_0, key_1

// Gun: origin is the hand holding the grip; the muzzle is GUN_LENGTH away
export const GUN_W = 36;
export const GUN_H = 16;
export const GUN_ORIGIN_X = 7 / GUN_W;
export const GUN_ORIGIN_Y = 9 / GUN_H;
export const GUN_LENGTH = 27;

// Trees: origin at the bottom of the trunk
export const TREE_W = 128;
export const TREE_H = 168;
export const TREE_ORIGIN_Y = 160 / TREE_H;
export const TREE_TRUNK_RADIUS = 11; // solid part at the trunk base
export const TREE_CANOPY_HALF_W = 56; // for "player is behind the canopy" checks
export const TREE_CANOPY_TOP = 150; // canopy top, measured up from the base

// Rocks: origin at the middle of the footprint (a bit above the bottom edge)
export const ROCK_W = 80;
export const ROCK_H = 64;
export const ROCK_ORIGIN_Y = 44 / ROCK_H;
// The solid footprint is a row of three circles (a flat oval, like the base
// of a boulder seen at an angle).
export const ROCK_FOOT_RADIUS = 15;
export const ROCK_FOOT_SPREAD = 20;

// Colour variants for the player. Index 0 is used in single player.
export const PLAYER_COLORS = [
  { key: 'player0', shirt: 0x3d8bd9, hair: 0x6b3a1a, css: '#3d8bd9' }, // blue hoodie, brown hair
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// Build a texture with a temporary Graphics object, then free it.
function makeTexture(scene, key, width, height, draw) {
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g);
  g.generateTexture(key, width, height);
  g.destroy();
}

function darker(color, amount = 25) {
  return Phaser.Display.Color.IntegerToColor(color).darken(amount).color;
}

// Rounded rectangle with a dark outline around it
function outlinedRect(g, x, y, w, h, r, color, outline = 2) {
  g.fillStyle(OUTLINE, 1);
  g.fillRoundedRect(x - outline, y - outline, w + outline * 2, h + outline * 2, r + outline);
  g.fillStyle(color, 1);
  g.fillRoundedRect(x, y, w, h, r);
}

// points(x1, y1, x2, y2, ...) -> array of Vector2 for fillPoints
function points(...xy) {
  const out = [];
  for (let i = 0; i < xy.length; i += 2) out.push(new Phaser.Math.Vector2(xy[i], xy[i + 1]));
  return out;
}

function outlinedCircle(g, x, y, r, color, outline = 2) {
  g.fillStyle(OUTLINE, 1);
  g.fillCircle(x, y, r + outline);
  g.fillStyle(color, 1);
  g.fillCircle(x, y, r);
}

// Two legs with shoes. `frame` 0 = feet together, 1 = mid stride.
function drawLegs(g, frame, pants, shoes) {
  const legs = frame === 0 ? [14, 21] : [10, 25];
  for (const x of legs) {
    outlinedRect(g, x, 41, 6, 8, 2, pants);
    g.fillStyle(OUTLINE, 1);
    g.fillEllipse(x + 4, 49.5, 12, 6.5);
    g.fillStyle(shoes, 1);
    g.fillEllipse(x + 4, 49, 8.5, 4);
  }
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------
// A small kid in a hoodie with messy hair, side view, facing right.
function drawPlayer(g, frame, shirt, hair) {
  drawLegs(g, frame, 0x4a3a5c, 0x5c3a1e);
  // Hoodie
  outlinedRect(g, 11, 28, 18, 14, 6, shirt);
  g.fillStyle(darker(shirt), 1);
  g.fillRoundedRect(11, 37, 18, 5, { tl: 0, tr: 0, bl: 6, br: 6 });
  g.fillStyle(0xffffff, 0.35);
  g.fillRect(19, 30, 2, 8); // zip
  // Head
  outlinedCircle(g, 21, 18, 11, SKIN);
  // Messy hair: a cap over the top and back of the head, three tufts on top
  // and a fringe over the forehead. Outlines first, then the fills on top so
  // only the outer edge of the outline shows.
  const tufts = [
    [10, 11, 14, 3, 18, 9],
    [16, 8, 21, 2, 24, 8],
    [22, 8, 29, 3.5, 29, 11],
  ];
  const fringe = [24, 9, 32, 12, 26, 15];
  g.fillStyle(OUTLINE, 1);
  g.fillEllipse(18, 11.5, 27, 15);
  g.fillCircle(13, 17, 8.8);
  g.lineStyle(3.5, OUTLINE, 1);
  for (const t of tufts) g.strokeTriangle(...t);
  g.strokeTriangle(...fringe);
  g.fillStyle(hair, 1);
  g.fillEllipse(18, 11.5, 24, 12);
  g.fillCircle(13, 17, 7);
  for (const t of tufts) g.fillTriangle(...t);
  g.fillTriangle(...fringe);
  g.fillStyle(0xffffff, 0.22); // shine
  g.fillEllipse(16, 9, 9, 3);
  // Eye and rosy cheek
  g.fillStyle(0xffffff, 1);
  g.fillEllipse(26, 20, 5, 6);
  g.fillStyle(OUTLINE, 1);
  g.fillEllipse(26.8, 20.5, 3, 4);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(27.4, 19.4, 0.9);
  g.fillStyle(0xf28a7a, 0.6);
  g.fillCircle(24, 25, 2.2);
}

// Colour schemes for the zombie family. Each special type has its own look.
const ZOMBIE_LOOKS = {
  zombie: { skin: 0x8fc85a, skinDark: 0x6a9c3a, shirt: 0x6b5a8e, pants: 0x3e4a5e, shoes: 0x2e3644, hair: 0x3d5a22, eye: 0xd4302a },
  sprinter: { skin: 0xc4d65a, skinDark: 0x98ab36, shirt: 0xa83a2a, pants: 0x5a3a2e, shoes: 0x2e2018, hair: 0x2b1a0e, eye: 0xffd23a },
  digger: { skin: 0x9db86a, skinDark: 0x7a8f4a, shirt: 0x7a5a3a, pants: 0x4a3a2a, shoes: 0x2e2018, hair: 0x3d5a22, eye: 0xd4302a, helmet: true },
  golden: { skin: 0xf2c94c, skinDark: 0xc99a1a, shirt: 0xfff0b0, pants: 0xb8861a, shoes: 0x7a5a10, hair: 0xa8741a, eye: 0xffffff },
};

// A hunched zombie with arms reaching forward (right).
function drawZombie(g, frame, look = ZOMBIE_LOOKS.zombie) {
  const skin = look.skin;
  const skinDark = look.skinDark;
  const shirt = look.shirt;
  drawLegs(g, frame, look.pants, look.shoes);
  // Back arm (darker, behind the body)
  outlinedRect(g, 22, 29, 21, 5, 2.5, skinDark);
  outlinedCircle(g, 43, 31.5, 3.2, skinDark);
  // Ragged shirt with a torn hem and a patch
  outlinedRect(g, 10, 28, 18, 14, 6, shirt);
  g.fillStyle(shirt, 1);
  g.fillTriangle(11, 40, 15, 40, 13, 45);
  g.fillTriangle(18, 40, 23, 40, 20, 44);
  g.fillStyle(darker(shirt, 20), 1);
  g.fillRect(13, 31, 5, 4);
  g.fillStyle(skinDark, 1);
  g.fillCircle(23, 36, 1.8); // a hole showing skin
  // Head, tilted forward
  outlinedCircle(g, 23, 19, 11, skin);
  g.fillStyle(skinDark, 1);
  g.fillCircle(17, 22, 3);
  g.fillCircle(20, 13, 2);
  if (look.helmet) {
    // Miner's helmet with a little lamp
    g.fillStyle(OUTLINE, 1);
    g.fillRoundedRect(11, 6, 25, 10, { tl: 11, tr: 11, bl: 1, br: 1 });
    g.fillStyle(0xf2b33d, 1);
    g.fillRoundedRect(13, 8, 21, 7, { tl: 9, tr: 9, bl: 0, br: 0 });
    g.fillStyle(0xfff6b0, 1);
    g.fillCircle(33, 10, 2.6);
  } else {
    // Scraggly hair
    g.fillStyle(look.hair, 1);
    g.fillTriangle(13, 13, 19, 6, 21, 12);
    g.fillTriangle(18, 10, 25, 5, 26, 11);
  }
  // Mismatched eyes: one big, one small
  g.fillStyle(0xffffff, 1);
  g.fillCircle(28.5, 17, 3.6);
  g.fillCircle(22.5, 16, 2.2);
  g.fillStyle(look.eye === 0xffffff ? 0x7a5a10 : look.eye, 1);
  g.fillCircle(29.3, 17.5, 1.7);
  g.fillCircle(23, 16.3, 1);
  // Stitched mouth with two teeth
  g.lineStyle(1.6, OUTLINE, 1);
  g.lineBetween(24, 25, 32, 24);
  g.fillStyle(0xffffff, 1);
  g.fillRect(26, 25, 2, 2);
  g.fillRect(29.5, 24.5, 2, 2);
  // Front arm reaching out
  outlinedRect(g, 20, 32, 24, 5, 2.5, skin);
  outlinedCircle(g, 45, 34.5, 3.6, skin);
}

// A fat, slow zombie with a swollen belly full of goo.
function drawBloater(g, frame) {
  const skin = 0xa6c45a;
  const skinDark = 0x7f9c3a;
  drawLegs(g, frame, 0x4a4a5e, 0x2e3644);
  outlinedRect(g, 24, 27, 16, 5, 2.5, skinDark); // back arm
  // Belly
  outlinedCircle(g, 20, 32, 14, skin);
  g.fillStyle(0xc6e86a, 1);
  g.fillCircle(14, 30, 2.5); // pustules
  g.fillCircle(25, 37, 2);
  g.fillCircle(19, 41, 1.6);
  g.fillStyle(skinDark, 1);
  g.fillCircle(27, 33, 1.5); // belly button
  // Too-small vest
  g.fillStyle(0x8a6a9e, 1);
  g.fillRoundedRect(8, 19, 22, 7, 3);
  g.lineStyle(1.5, OUTLINE, 1);
  g.strokeRoundedRect(8, 19, 22, 7, 3);
  // Small head on top
  outlinedCircle(g, 23, 13, 8.5, skin);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(27, 12, 2.6);
  g.fillStyle(0xd4302a, 1);
  g.fillCircle(27.6, 12.4, 1.3);
  g.lineStyle(1.5, OUTLINE, 1);
  g.lineBetween(24, 18, 30, 17); // mouth
  g.fillStyle(0xc6e86a, 1);
  g.fillCircle(29, 19.5, 1.4); // drool
  outlinedRect(g, 26, 30, 14, 5, 2.5, skin); // front arm
  outlinedCircle(g, 41, 32.5, 3.2, skin);
}

// The Brute boss: hulking, hunched, tiny head, enormous fists.
function drawBrute(g, frame) {
  const skin = 0x8a7fa8;
  const skinDark = 0x655a85;
  const overalls = 0x6b4a2a;
  // Thick legs
  const legs = frame === 0 ? [11, 21] : [7, 25];
  for (const x of legs) {
    outlinedRect(g, x, 39, 9, 9, 2, overalls);
    g.fillStyle(OUTLINE, 1);
    g.fillEllipse(x + 5, 49.5, 15, 7);
  }
  // Back arm and fist
  outlinedRect(g, 24, 22, 8, 16, 4, skinDark);
  outlinedCircle(g, 30, 39, 5.5, skinDark);
  // Hunched torso with overalls
  outlinedRect(g, 5, 18, 28, 24, 10, skin);
  g.fillStyle(overalls, 1);
  g.fillRoundedRect(5, 30, 28, 12, { tl: 2, tr: 2, bl: 10, br: 10 });
  g.fillStyle(0xf2b33d, 1);
  g.fillCircle(12, 32, 1.5); // buttons
  g.fillCircle(26, 32, 1.5);
  g.fillStyle(skinDark, 1);
  g.fillCircle(14, 23, 3); // scars and bumps
  g.fillCircle(9, 27, 2);
  // Small head set low and forward
  outlinedCircle(g, 31, 18, 7.5, skin);
  g.lineStyle(2.5, OUTLINE, 1);
  g.lineBetween(28, 13.5, 37, 15.5); // angry brow
  g.fillStyle(0xff3a2a, 1);
  g.fillCircle(34.5, 17.5, 1.7);
  g.fillStyle(0xffffff, 1);
  g.fillTriangle(33, 22, 35, 22, 34, 25); // tusk
  // Front arm and huge fist
  outlinedRect(g, 30, 24, 8, 14, 4, skin);
  outlinedCircle(g, 38, 40, 6.5, skin);
  g.lineStyle(1.5, OUTLINE, 0.7);
  g.lineBetween(35, 38, 41, 38);
}

// The gun, held by the hand at its grip. Points right.
function drawGun(g) {
  // Barrel and body with outlines
  outlinedRect(g, 17, 5, 16, 4, 1.5, 0x3a3c42);
  outlinedRect(g, 4, 4, 15, 7, 2.5, 0x55575e);
  outlinedRect(g, 10, 10, 4, 4, 1, 0x3a3c42); // magazine
  g.fillStyle(0x8a8d96, 1);
  g.fillRect(6, 5, 11, 1.6); // shine
  g.fillStyle(0xf2b33d, 1);
  g.fillRect(31, 5.5, 2, 3); // brass muzzle tip
  // Hand on the grip
  outlinedCircle(g, 7, 9, 3.6, SKIN);
}

// Special guns (same size and grip point as the normal gun)
function drawPumpkinGun(g) {
  outlinedRect(g, 6, 3, 24, 9, 3, 0x3a5a2a); // launcher tube
  g.fillStyle(0x5a8a3a, 1);
  g.fillRect(8, 4.5, 20, 2);
  outlinedCircle(g, 30, 7.5, 5, 0xe0701e); // pumpkin loaded at the front
  g.fillStyle(0xb8561a, 1);
  g.fillRect(29.5, 3, 1.2, 9);
  g.fillStyle(0x3a5a2a, 1);
  g.fillRect(29, 1, 2, 3);
  outlinedCircle(g, 7, 9, 3.6, SKIN);
}

function drawBlowerGun(g) {
  outlinedRect(g, 2, 2, 14, 11, 3, 0xe0b040); // motor housing
  g.fillStyle(0x2b1a0e, 0.5);
  g.fillRect(5, 5, 7, 1.5);
  g.fillRect(5, 8, 7, 1.5);
  // Flared nozzle (outline, then fill)
  g.fillStyle(OUTLINE, 1);
  g.fillPoints(points(16, 4, 34, 2, 34, 14, 16, 12), true);
  g.fillStyle(0x5a8a3a, 1);
  g.fillPoints(points(17, 5.5, 33, 3.8, 33, 12.2, 17, 10.5), true);
  outlinedCircle(g, 7, 9, 3.6, SKIN);
}

function drawPineconeGun(g) {
  outlinedRect(g, 4, 4, 16, 7, 2.5, 0x8a5a2f); // wooden body
  outlinedRect(g, 18, 5, 11, 4, 1.5, 0x6b4220); // barrel
  outlinedCircle(g, 31, 7, 3.5, 0x7a4a26); // pinecone at the muzzle
  g.lineStyle(1, 0xc99a5a, 1);
  g.lineBetween(29, 5.5, 33, 8.5);
  g.lineBetween(29, 8.5, 33, 5.5);
  outlinedCircle(g, 7, 9, 3.6, SKIN);
}

// Round power-up badge with a coloured ring and a symbol in the middle
function drawPowerupBadge(g, ring, symbol) {
  g.fillStyle(OUTLINE, 1);
  g.fillCircle(15, 15, 15);
  g.fillStyle(ring, 1);
  g.fillCircle(15, 15, 13);
  g.fillStyle(0xfff3dc, 1);
  g.fillCircle(15, 15, 10);
  symbol(g);
}

const POWERUP_BADGES = {
  pu_rotshot: [0xd23a26, (g) => {
    // skull
    g.fillStyle(0x3b2414, 1);
    g.fillCircle(15, 13.5, 6.5);
    g.fillRect(11.5, 16, 7, 5);
    g.fillStyle(0xfff3dc, 1);
    g.fillCircle(12.6, 13.5, 1.9);
    g.fillCircle(17.4, 13.5, 1.9);
    g.fillRect(13.2, 18.5, 1.2, 2.5);
    g.fillRect(15.6, 18.5, 1.2, 2.5);
  }],
  pu_coinrain: [0xf2b33d, (g) => {
    for (const [x, y] of [[11, 18], [19, 18], [15, 11]]) {
      g.fillStyle(0x8a5a10, 1);
      g.fillCircle(x, y, 4.5);
      g.fillStyle(0xf2b33d, 1);
      g.fillCircle(x, y, 3.3);
    }
  }],
  pu_leafstorm: [0x5aa04a, (g) => {
    g.fillStyle(0xe0582a, 1);
    g.fillEllipse(15, 15, 15, 8);
    g.fillTriangle(6, 15, 10, 12, 10, 18);
    g.lineStyle(1.3, 0x8a2a12, 1);
    g.lineBetween(8, 15, 21, 15);
  }],
  pu_overclock: [0x3d8bd9, (g) => {
    g.fillStyle(0xf2b33d, 1);
    g.fillTriangle(17, 6, 9, 16.5, 15, 16.5);
    g.fillTriangle(13, 24, 21, 13.5, 15, 13.5);
    g.lineStyle(1, 0x8a5a10, 1);
    g.strokeTriangle(17, 6, 9, 16.5, 15, 16.5);
    g.strokeTriangle(13, 24, 21, 13.5, 15, 13.5);
  }],
  pu_apple: [0x6cc24a, (g) => {
    g.fillStyle(0xd23a26, 1);
    g.fillCircle(13, 17, 5.5);
    g.fillCircle(17, 17, 5.5);
    g.fillStyle(0xffffff, 0.6);
    g.fillCircle(12, 15, 1.5);
    g.fillStyle(0x5a3416, 1);
    g.fillRect(14.3, 8.5, 1.6, 4);
    g.fillStyle(0x5aa04a, 1);
    g.fillEllipse(18.5, 9.5, 6, 3);
  }],
};

// ---------------------------------------------------------------------------
// Scenery
// ---------------------------------------------------------------------------
// A round autumn tree: trunk at the bottom, layered leafy canopy above.
function drawTree(g, dark, mid, light) {
  // Ground shadow under the canopy
  g.fillStyle(0x000000, 0.2);
  g.fillEllipse(66, 158, 92, 20);
  // Trunk with root flare
  g.fillStyle(OUTLINE, 1);
  g.fillEllipse(64, 159, 36, 10);
  outlinedRect(g, 55, 98, 18, 60, 5, 0x8a5a2f, 3);
  g.fillStyle(0x6b4220, 1);
  g.fillRect(66, 98, 7, 58);
  g.fillStyle(0x8a5a2f, 1);
  g.fillEllipse(64, 157, 30, 7);
  g.lineStyle(2, 0x5a3416, 1);
  g.lineBetween(60, 120, 62, 135);

  // Canopy blobs: [x, y, radius]
  const blobs = [
    [64, 66, 44],
    [34, 80, 27],
    [94, 80, 27],
    [42, 46, 27],
    [86, 46, 27],
    [64, 30, 25],
    [64, 98, 24],
    [44, 100, 19],
    [84, 100, 19],
  ];
  g.fillStyle(OUTLINE, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x, y, r + 3);
  g.fillStyle(dark, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x, y, r);
  g.fillStyle(mid, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x - 3, y - 5, r - 6);
  g.fillStyle(light, 1);
  g.fillCircle(44, 40, 12);
  g.fillCircle(62, 24, 9);
  g.fillCircle(34, 70, 8);
  g.fillCircle(78, 36, 6);
  // Leaf speckles
  const specks = [[30, 88], [96, 70], [54, 60], [80, 92], [70, 50], [40, 104], [90, 100], [58, 84], [100, 84], [48, 76]];
  specks.forEach(([x, y], i) => {
    g.fillStyle(i % 3 === 0 ? light : dark, 0.95);
    g.fillCircle(x, y, 3.2);
  });
}

// A chunky boulder seen from the front, flat on the bottom.
function drawRock(g, dark, mid, light) {
  const P = (pts) => pts.map(([x, y]) => new Phaser.Math.Vector2(x, y));
  const outline = P([[8, 54], [5, 42], [10, 26], [22, 13], [40, 8], [58, 12], [71, 25], [76, 41], [72, 54]]);
  g.fillStyle(0x000000, 0.22);
  g.fillEllipse(42, 55, 80, 14);
  g.fillStyle(dark, 1);
  g.fillPoints(outline, true);
  g.fillStyle(mid, 1);
  g.fillPoints(P([[10, 42], [13, 27], [24, 16], [40, 12], [57, 16], [67, 28], [52, 37], [28, 40]]), true);
  g.fillStyle(light, 1);
  g.fillPoints(P([[19, 27], [28, 18], [40, 14], [50, 18], [40, 26], [26, 29]]), true);
  g.lineStyle(3, OUTLINE, 1);
  g.strokePoints(outline, true);
  // Crack
  g.lineStyle(2, OUTLINE, 0.7);
  g.lineBetween(52, 40, 58, 47);
  g.lineBetween(58, 47, 56, 53);
}

// A small round bush (decoration only)
function drawBush(g, dark, mid, light) {
  g.fillStyle(0x000000, 0.18);
  g.fillEllipse(24, 33, 44, 8);
  const blobs = [[14, 24, 10], [24, 19, 12], [34, 24, 10], [24, 27, 10]];
  g.fillStyle(OUTLINE, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x, y, r + 2.5);
  g.fillStyle(dark, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x, y, r);
  g.fillStyle(mid, 1);
  for (const [x, y, r] of blobs) g.fillCircle(x - 1, y - 3, r - 4);
  g.fillStyle(light, 1);
  g.fillCircle(19, 15, 4);
  g.fillCircle(28, 13, 2.5);
}

// ---------------------------------------------------------------------------
// Forest life: water, leaves, butterflies, flowers and other small details
// ---------------------------------------------------------------------------
// Seamless water tile with wavy light streaks (scrolled to make it flow).
function drawWater(g, w, h) {
  g.fillStyle(0x3f9cc4, 1);
  g.fillRect(0, 0, w, h);
  let seed = 3;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Every mark is drawn 3 times across so the tile wraps horizontally
  const wrapped = (fn) => [-w, 0, w].forEach(fn);
  for (let i = 0; i < 14; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 14 + rand() * 22;
    const color = i % 3 === 0 ? 0x2f86b0 : 0x6fc0e0;
    g.fillStyle(color, 0.9);
    wrapped((ox) => g.fillRoundedRect(x + ox, y, len, 3, 1.5));
  }
  g.fillStyle(0xffffff, 0.7);
  for (let i = 0; i < 6; i++) {
    const x = rand() * w;
    const y = rand() * h;
    wrapped((ox) => g.fillRoundedRect(x + ox, y, 6, 2, 1));
  }
}

// A soft dark blob made of many faint circles (fakes a blur). Drifted over
// the ground to look like shade from the forest canopy.
function drawShade(g) {
  const blobs = [[128, 128, 110], [80, 100, 70], [180, 150, 70], [120, 190, 60], [170, 80, 55]];
  for (const [x, y, r] of blobs) {
    for (let k = r; k > 8; k -= 8) {
      g.fillStyle(0x2b1a0e, 0.018);
      g.fillCircle(x, y, k);
    }
  }
}

function drawFlower(g, petal, center) {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.fillStyle(OUTLINE, 0.5);
    g.fillCircle(7 + Math.cos(a) * 3.6, 7 + Math.sin(a) * 3.6, 3.2);
  }
  g.fillStyle(petal, 1);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.fillCircle(7 + Math.cos(a) * 3.6, 7 + Math.sin(a) * 3.6, 2.5);
  }
  g.fillStyle(center, 1);
  g.fillCircle(7, 7, 2);
}

// Seamless sandy ground tile with darker and lighter patches.
function drawGround(g, size) {
  g.fillStyle(0xdc9a56, 1);
  g.fillRect(0, 0, size, size);
  // Simple deterministic pseudo random so the tile is always the same
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Draw each blob 9 times (with wrap offsets) so the edges tile cleanly.
  const blob = (x, y, r, color, alpha) => {
    g.fillStyle(color, alpha);
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        g.fillCircle(x + ox, y + oy, r);
      }
    }
  };
  for (let i = 0; i < 10; i++) blob(rand() * size, rand() * size, 20 + rand() * 30, 0xe6ac68, 0.7);
  for (let i = 0; i < 8; i++) blob(rand() * size, rand() * size, 14 + rand() * 22, 0xcf8a48, 0.55);
  for (let i = 0; i < 60; i++) blob(rand() * size, rand() * size, 1.5 + rand() * 2, 0xb8743a, 0.6);
  for (let i = 0; i < 30; i++) blob(rand() * size, rand() * size, 1.5 + rand() * 1.5, 0xf5c98a, 0.8);
}

// ---------------------------------------------------------------------------
export function generateTextures(scene) {
  // Characters, each with 2 walk frames
  for (let f = 0; f < WALK_FRAMES; f++) {
    for (const c of PLAYER_COLORS) {
      makeTexture(scene, `${c.key}_${f}`, CHAR_W, CHAR_H, (g) => {
        g.translateCanvas(CHAR_SHIFT, 0);
        drawPlayer(g, f, c.shirt, c.hair);
      });
    }
    // Zombie family: normal, sprinter, digger, golden, bloater and the Brute
    for (const [key, look] of Object.entries(ZOMBIE_LOOKS)) {
      makeTexture(scene, `${key}_${f}`, CHAR_W, CHAR_H, (g) => {
        g.translateCanvas(CHAR_SHIFT, 0);
        drawZombie(g, f, look);
      });
    }
    makeTexture(scene, `bloater_${f}`, CHAR_W, CHAR_H, (g) => {
      g.translateCanvas(CHAR_SHIFT, 0);
      drawBloater(g, f);
    });
    makeTexture(scene, `brute_${f}`, CHAR_W, CHAR_H, (g) => {
      g.translateCanvas(CHAR_SHIFT, 0);
      drawBrute(g, f);
    });
  }
  makeTexture(scene, 'gun', GUN_W, GUN_H, drawGun);
  makeTexture(scene, 'gun_pumpkin', GUN_W, GUN_H, drawPumpkinGun);
  makeTexture(scene, 'gun_blower', GUN_W, GUN_H, drawBlowerGun);
  makeTexture(scene, 'gun_pinecone', GUN_W, GUN_H, drawPineconeGun);

  // Power-up badges
  for (const [key, [ring, symbol]] of Object.entries(POWERUP_BADGES)) {
    makeTexture(scene, key, 30, 30, (g) => drawPowerupBadge(g, ring, symbol));
  }

  // Ring on the ground under elite zombies (white, tinted per elite type)
  makeTexture(scene, 'eliteRing', 64, 26, (g) => {
    g.fillStyle(0xffffff, 0.28);
    g.fillEllipse(32, 13, 58, 20);
    g.lineStyle(3, 0xffffff, 1);
    g.strokeEllipse(32, 13, 56, 19);
  });

  // Projectiles and hazards
  makeTexture(scene, 'pumpkin', 18, 17, (g) => {
    outlinedCircle(g, 9, 10, 6.5, 0xe0701e);
    g.fillStyle(0xb8561a, 1);
    g.fillRect(6, 4, 1.2, 12);
    g.fillRect(11, 4, 1.2, 12);
    g.fillStyle(0x3a5a2a, 1);
    g.fillRect(8, 1, 2.5, 4);
  });
  makeTexture(scene, 'pinecone', 14, 10, (g) => {
    g.fillStyle(OUTLINE, 1);
    g.fillEllipse(7, 5, 14, 10);
    g.fillStyle(0x8a5a2f, 1);
    g.fillEllipse(7, 5, 11, 7);
    g.lineStyle(1, 0xd0a060, 1);
    for (const x of [4, 7, 10]) g.lineBetween(x, 2, x + 1.5, 8);
  });
  makeTexture(scene, 'rockBall', 26, 22, (g) => {
    g.fillStyle(0x6f665c, 1);
    g.fillPoints(points(3, 15, 5, 6, 13, 2, 22, 5, 24, 14, 17, 20, 7, 20), true);
    g.fillStyle(0xb8ae9f, 1);
    g.fillPoints(points(7, 8, 13, 4, 19, 7, 13, 11), true);
    g.lineStyle(2, OUTLINE, 1);
    g.strokePoints(points(3, 15, 5, 6, 13, 2, 22, 5, 24, 14, 17, 20, 7, 20), true);
  });
  makeTexture(scene, 'goo', 100, 62, (g) => {
    const blobs = [[50, 31, 30], [26, 34, 18], [74, 30, 20], [40, 18, 14], [62, 44, 15], [16, 26, 9], [86, 40, 9]];
    g.fillStyle(0x4f7a1e, 0.85);
    for (const [x, y, r] of blobs) g.fillEllipse(x, y, r * 2, r * 1.3);
    g.fillStyle(0x8fd13a, 0.85);
    for (const [x, y, r] of blobs) g.fillEllipse(x - 2, y - 2, r * 1.6, r);
    g.fillStyle(0xd8f58a, 0.9);
    g.fillCircle(44, 26, 3);
    g.fillCircle(70, 28, 2);
    g.fillCircle(30, 32, 2);
  });
  makeTexture(scene, 'flame', 14, 18, (g) => {
    g.fillStyle(0xe0482f, 1);
    g.fillCircle(7, 12, 6);
    g.fillTriangle(1.5, 11, 12.5, 11, 7, 0);
    g.fillStyle(0xffb020, 1);
    g.fillCircle(7, 13, 4);
    g.fillTriangle(3.5, 12, 10.5, 12, 7, 4);
    g.fillStyle(0xfff3a0, 1);
    g.fillCircle(7, 14, 2);
  });

  // Soft shadow under characters and coins
  makeTexture(scene, 'shadow', 32, 12, (g) => {
    g.fillStyle(0x000000, 0.25);
    g.fillEllipse(16, 6, 30, 10);
  });

  // Bullet: a glowing yellow capsule pointing right
  makeTexture(scene, 'bullet', 16, 8, (g) => {
    g.fillStyle(0xff8a1a, 1);
    g.fillRoundedRect(0, 0, 16, 8, 4);
    g.fillStyle(0xfff27a, 1);
    g.fillRoundedRect(3, 2, 12, 4, 2);
  });

  // Coin
  makeTexture(scene, 'coin', 18, 18, (g) => {
    g.fillStyle(0x8a5a10, 1);
    g.fillCircle(9, 9, 9);
    g.fillStyle(0xf2b33d, 1);
    g.fillCircle(9, 9, 7);
    g.fillStyle(0xffd970, 1);
    g.fillCircle(8, 8, 4);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(6, 6, 1.6);
  });

  // Autumn trees
  makeTexture(scene, 'treeRed', TREE_W, TREE_H, (g) => drawTree(g, 0xa8341a, 0xe0582a, 0xff9a4a));
  makeTexture(scene, 'treeGold', TREE_W, TREE_H, (g) => drawTree(g, 0xb87a12, 0xeaa52e, 0xffd970));
  makeTexture(scene, 'treePurple', TREE_W, TREE_H, (g) => drawTree(g, 0x52276e, 0x7d43a6, 0xb07ee0));

  // Solid boulders in purple, orange and grey
  makeTexture(scene, 'rockPurple', ROCK_W, ROCK_H, (g) => drawRock(g, 0x4a2563, 0x7a43a0, 0xa877d0));
  makeTexture(scene, 'rockOrange', ROCK_W, ROCK_H, (g) => drawRock(g, 0x9c4512, 0xd8701f, 0xf6a24a));
  makeTexture(scene, 'rockGrey', ROCK_W, ROCK_H, (g) => drawRock(g, 0x6f665c, 0x8e8478, 0xb8ae9f));

  // Bushes (decoration)
  makeTexture(scene, 'bushOrange', 48, 38, (g) => drawBush(g, 0xb8561a, 0xe07a2a, 0xffa652));
  makeTexture(scene, 'bushPurple', 48, 38, (g) => drawBush(g, 0x6a2f8a, 0x9a52c0, 0xc792e8));

  // Grass tuft
  makeTexture(scene, 'grass', 30, 22, (g) => {
    const blades = [
      [4, 20, 8, 4],
      [10, 21, 13, 1],
      [16, 21, 18, 3],
      [22, 20, 26, 6],
    ];
    g.lineStyle(3, 0x7a8c2a, 1);
    for (const [x1, y1, x2, y2] of blades) g.lineBetween(x1, y1, x2, y2);
    g.lineStyle(2, 0xb0c23e, 1);
    for (const [x1, y1, x2, y2] of blades) g.lineBetween(x1, y1 - 1, x2, y2 + 1);
  });

  // Ground tile
  makeTexture(scene, 'ground', 256, 256, (g) => drawGround(g, 256));

  // Small white dot used for blood, sparks and dust (tinted when used)
  makeTexture(scene, 'dot', 10, 10, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(5, 5, 5);
  });

  // --- Forest life ---
  makeTexture(scene, 'water', 128, 64, (g) => drawWater(g, 128, 64));
  makeTexture(scene, 'shade', 256, 256, drawShade);

  // Falling leaf (white, tinted when used) with a darker vein
  makeTexture(scene, 'leaf', 14, 9, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(7, 4.5, 13, 7);
    g.fillTriangle(0, 4.5, 3, 2.5, 3, 6.5);
    g.lineStyle(1, 0x000000, 0.25);
    g.lineBetween(2, 4.5, 12, 4.5);
  });

  // Butterfly (white, tinted when used). Flapping = squashing it sideways.
  makeTexture(scene, 'butterfly', 16, 12, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(4.5, 4, 8, 7);
    g.fillEllipse(11.5, 4, 8, 7);
    g.fillEllipse(5, 8.5, 6, 5);
    g.fillEllipse(11, 8.5, 6, 5);
    g.fillStyle(OUTLINE, 1);
    g.fillRoundedRect(7, 2, 2, 9, 1);
  });

  // Soft glowing mote (drawn with additive blending)
  makeTexture(scene, 'mote', 12, 12, (g) => {
    for (let r = 6; r > 0; r -= 1) {
      g.fillStyle(0xffffff, 0.16);
      g.fillCircle(6, 6, r);
    }
  });

  // Flowers
  makeTexture(scene, 'flowerWhite', 14, 14, (g) => drawFlower(g, 0xfff8ec, 0xf2b33d));
  makeTexture(scene, 'flowerYellow', 14, 14, (g) => drawFlower(g, 0xffd84a, 0xc8642a));
  makeTexture(scene, 'flowerPink', 14, 14, (g) => drawFlower(g, 0xf7a1c4, 0xfff3dc));

  // Little red toadstool, side view (origin at the bottom of the stem)
  makeTexture(scene, 'mushroom', 18, 18, (g) => {
    g.fillStyle(0x000000, 0.2);
    g.fillEllipse(9, 16.5, 14, 3);
    outlinedRect(g, 7, 8, 4, 8, 1.5, 0xf6ead2, 1.5);
    g.fillStyle(OUTLINE, 1);
    g.fillEllipse(9, 7, 17, 11);
    g.fillStyle(0xd23a26, 1);
    g.fillEllipse(9, 6.5, 14, 8.5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(6, 5, 1.4);
    g.fillCircle(11, 4, 1.2);
    g.fillCircle(12.5, 7.5, 1);
  });

  // Reeds and cattails for the river banks (origin at the bottom)
  makeTexture(scene, 'reeds', 26, 36, (g) => {
    const blades = [[5, 35, 2, 12], [9, 35, 9, 6], [14, 35, 16, 10], [19, 35, 24, 16], [12, 35, 12, 2]];
    g.lineStyle(3.5, OUTLINE, 1);
    for (const [x1, y1, x2, y2] of blades) g.lineBetween(x1, y1, x2, y2);
    g.lineStyle(2, 0x7a9a32, 1);
    for (const [x1, y1, x2, y2] of blades) g.lineBetween(x1, y1, x2, y2);
    for (const [x, y] of [[9, 9], [16, 12]]) {
      g.fillStyle(OUTLINE, 1);
      g.fillRoundedRect(x - 2.5, y - 1, 5, 11, 2.5);
      g.fillStyle(0x7a4a26, 1);
      g.fillRoundedRect(x - 1.5, y, 3, 9, 1.5);
    }
  });

  // Lily pad, sometimes with a flower
  makeTexture(scene, 'lilypad', 24, 16, (g) => {
    g.fillStyle(0x2f6e3a, 1);
    g.fillEllipse(12, 8, 23, 14);
    g.fillStyle(0x5aa04a, 1);
    g.fillEllipse(12, 7.5, 20, 11.5);
    g.fillStyle(0x3f9cc4, 1);
    g.fillTriangle(12, 7.5, 24, 4, 24, 11); // the notch
    g.lineStyle(1, 0x2f6e3a, 0.8);
    g.lineBetween(12, 7.5, 3, 5);
    g.lineBetween(12, 7.5, 5, 12);
  });
  makeTexture(scene, 'lilyflower', 10, 9, (g) => {
    g.fillStyle(0xf7a1c4, 1);
    g.fillEllipse(5, 5, 9, 6);
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(5, 4, 5, 4);
    g.fillStyle(0xf2b33d, 1);
    g.fillCircle(5, 4.5, 1.3);
  });

  // A small pile of fallen leaves on the ground
  makeTexture(scene, 'leafPile', 34, 18, (g) => {
    const leaves = [[8, 10, 0xe0582a], [16, 7, 0xf2b33d], [24, 11, 0xb8561a], [13, 13, 0xd23a26], [21, 13, 0xffa040], [28, 8, 0xe0702a]];
    for (const [x, y, c] of leaves) {
      g.fillStyle(OUTLINE, 0.35);
      g.fillEllipse(x + 0.5, y + 1, 10, 6);
      g.fillStyle(c, 1);
      g.fillEllipse(x, y, 9, 5);
    }
  });

  // Soft round glow for patches of sunlight on the ground (drawn with
  // additive blending). Phaser Graphics cannot draw gradients, so use a
  // canvas texture with a radial gradient.
  if (!scene.textures.exists('sunlight')) {
    const size = 256;
    const tex = scene.textures.createCanvas('sunlight', size, size);
    const ctx = tex.getContext();
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.25)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.refresh();
  }
}
