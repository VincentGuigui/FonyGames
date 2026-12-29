import {
  AmbientLight, BoxGeometry, BufferGeometry, Color, ConeGeometry, DoubleSide, Float32BufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, PointLight, Points, PointsMaterial, RepeatWrapping, SRGBColorSpace, Scene, Sprite, SpriteMaterial, TextureLoader, Vector3, WebGLRenderer,
  type Texture,
} from 'three';
import { EXIT, GLOW, LAND_MS, LIGHT, SIDE, WALL, middle, waysFrom, whereIs, type Grid, type Lamp, type Spot, type Thing } from '../../../../shared/mazeDuo';
import coinUrl from './art/coin.svg?url&no-inline';
import crackUrl from './art/crack.svg?url&no-inline';
import exitUrl from './art/exit.svg?url&no-inline';
import eyesUrl from './art/eyes.svg?url&no-inline';
import floorUrl from './art/floor.svg?url&no-inline';
import ghostUrl from './art/ghost.svg?url&no-inline';
import lampUrl from './art/lamp.svg?url&no-inline';
import monsterUrl from './art/monster.svg?url&no-inline';
import wallUrl from './art/wall.svg?url&no-inline';

/**
 * The maze as Lost sees it. Spec: docs/specs/games/maze-duo.md §2.2, §6.1
 *
 * The map's x and y are the scene's x and z; a cell is one unit. The only module
 * that knows of three.js, and loaded on demand.
 */

const EYE = 0.52;
const TALL = 0.95;
/** Up and down, on a phone held sideways. */
const FOV = 64;
const LIT = 4.2;
/** Where the lamp lies, and where its light comes from: higher, or the floor would hardly catch it. */
const LAID = 0.13;
const SHINES = 0.5;
/** Walls go into the ground, for no light to slip under them. */
const DEEP = 0.15;
/** A frame longer than this, on average, and something has to go. */
const SLOW_MS = 30;

export type Look = {
  eye: Spot & { a: number; tilt: number; bob: number };
  lamp: Lamp;
  /** Since the lamp was set down, in ms. */
  landed: number;
  gone: ReadonlySet<number>;
  /** Into the round, in ms. */
  ms: number;
  /** The monster being hit, from 1 to 0 as it recovers. */
  hurt: { id: number; k: number } | null;
  reduced: boolean;
};
export type View = {
  draw(look: Look): void;
  /** Where a thing is on screen, and how large a cell is there; null when it is behind. */
  onScreen(at: Spot): { x: number; y: number; size: number } | null;
  /** Half the width of what is seen, in radians. */
  half(): number;
  stop(): void;
};

export function openView(canvas: HTMLCanvasElement, grid: Grid, things: readonly Thing[]): View {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(1.5, window.devicePixelRatio || 1);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The maze stands still: its shadows change with the lamp only.
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = new Color('#05060f');
  const camera = new PerspectiveCamera(FOV, 2, 0.04, 30);
  camera.rotation.order = 'YXZ';
  scene.add(new AmbientLight('#7f8fd0', 0.07));

  const loader = new TextureLoader();
  const pictures = new Map<string, Texture>();
  const picture = (url: string, across = 1): Texture => {
    const had = pictures.get(url);
    if (had) return had;
    const t = loader.load(url);
    pictures.set(url, t);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(across, across);
    return t;
  };

  const floor = new Mesh(new PlaneGeometry(SIDE, SIDE), new MeshLambertMaterial({ map: picture(floorUrl, SIDE) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(SIDE / 2, 0, SIDE / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  // Every wall once: the top and left ones of each cell, and the far edges.
  const lying: [number, number][] = [];
  const standing: [number, number][] = [];
  const posts = new Set<number>();
  const post = (x: number, y: number): void => void posts.add(y * (SIDE + 1) + x);
  for (let y = 0; y <= SIDE; y++) {
    for (let x = 0; x <= SIDE; x++) {
      const cell = y * SIDE + x;
      const ways = x < SIDE && y < SIDE ? waysFrom(grid, cell) : [];
      if (x < SIDE && !ways.includes(cell - SIDE)) {
        lying.push([x, y]);
        post(x, y);
        post(x + 1, y);
      }
      if (y < SIDE && !(x > 0 && x < SIDE && ways.includes(cell - 1))) {
        standing.push([x, y]);
        post(x, y);
        post(x, y + 1);
      }
    }
  }
  const stone = new MeshLambertMaterial({ map: picture(wallUrl), shadowSide: DoubleSide });
  const place = new Object3D();
  const build = (geometry: BufferGeometry, n: number, put: (i: number) => void, material = stone): void => {
    const mesh = new InstancedMesh(geometry, material, n);
    for (let i = 0; i < n; i++) {
      put(i);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  };
  /** A block of masonry whose stones keep their size, whatever its own. */
  const block = (w: number, h: number, d: number): BufferGeometry => {
    const box = new BoxGeometry(w, h + DEEP, d);
    const uv = box.getAttribute('uv');
    const face = box.getAttribute('normal');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (Math.abs(face.getX(i)) > 0.5 ? d : w), uv.getY(i) * (h + DEEP) - DEEP);
    return box;
  };
  build(block(1, TALL, WALL * 2), lying.length + standing.length, (i) => {
    const across = i < lying.length;
    const [x, y] = across ? lying[i]! : standing[i - lying.length]!;
    place.position.set(across ? x + 0.5 : x, (TALL - DEEP) / 2, across ? y : y + 0.5);
    place.rotation.set(0, across ? 0 : Math.PI / 2, 0);
  });
  place.rotation.set(0, 0, 0);
  const corners = [...posts];
  build(block(0.15, TALL + 0.05, 0.15), corners.length, (i) => place.position.set(corners[i]! % (SIDE + 1), (TALL + 0.05 - DEEP) / 2, Math.floor(corners[i]! / (SIDE + 1))));

  // The way out, against the wall that faces whoever comes.
  const out = middle(EXIT);
  const from = middle(waysFrom(grid, EXIT)[0]!);
  const door = new Mesh(new PlaneGeometry(0.72, 0.84), new MeshBasicMaterial({ map: picture(exitUrl), alphaTest: 0.5 }));
  door.position.set(out.x + (out.x - from.x) * 0.43, 0.42, out.y + (out.y - from.y) * 0.43);
  door.rotation.y = Math.atan2(from.x - out.x, from.y - out.y);
  scene.add(door);

  const flat = (url: string, w: number, h: number, glow: number): Mesh => {
    const map = picture(url);
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: glow }));
    scene.add(mesh);
    return mesh;
  };
  const bodies = new Map<number, Mesh>();
  const spikes: Thing[] = [];
  for (const t of things) {
    if (t.kind === 'coin') bodies.set(t.id, flat(coinUrl, 0.3, 0.3, 0.12));
    if (t.kind === 'ghost') bodies.set(t.id, flat(ghostUrl, 0.62, 0.62, 0.12));
    if (t.kind === 'spikes') spikes.push(t);
    if (t.kind === 'trap') {
      const crack = new Mesh(new PlaneGeometry(0.78, 0.78), new MeshBasicMaterial({ map: picture(crackUrl), transparent: true, depthWrite: false }));
      crack.rotation.x = -Math.PI / 2;
      crack.position.set(t.x, 0.004, t.y);
      scene.add(crack);
    }
    if (t.kind === 'monster') {
      const body = flat(monsterUrl, 0.8, 0.8, 0.03);
      body.castShadow = true;
      // Its eyes shine in the dark.
      const eyes = new Mesh(new PlaneGeometry(0.8, 0.8), new MeshBasicMaterial({ map: picture(eyesUrl), alphaTest: 0.5 }));
      eyes.position.z = 0.01;
      body.add(eyes);
      bodies.set(t.id, body);
    }
  }
  if (spikes.length > 0) {
    build(new ConeGeometry(0.06, 0.24, 6), spikes.length * 9, (i) => {
      const t = spikes[Math.floor(i / 9)]!;
      place.position.set(t.x + ((i % 3) - 1) * 0.24, 0.12, t.y + ((Math.floor(i / 3) % 3) - 1) * 0.24);
    }, new MeshLambertMaterial({ color: '#c4cddd' }));
  }

  const stars = new BufferGeometry();
  stars.setAttribute('position', new Float32BufferAttribute(Array.from({ length: 260 }, (_, i) => {
    const [a, up] = [i * 2.399963, 0.12 + 0.86 * Math.abs((Math.sin(i * 127.1) * 43758.5) % 1)];
    const r = Math.sqrt(1 - up * up);
    return [Math.cos(a) * r * 20 + SIDE / 2, up * 20, Math.sin(a) * r * 20 + SIDE / 2];
  }).flat(), 3));
  scene.add(new Points(stars, new PointsMaterial({ color: '#aab6ff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55 })));

  const lamp = new PointLight('#ffcf8a', LIT, LIGHT * 1.4, 1.5);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
  lamp.shadow.camera.near = 0.05;
  lamp.shadow.camera.far = LIGHT * 1.5;
  lamp.shadow.bias = -0.004;
  lamp.shadow.normalBias = 0.02;
  scene.add(lamp);
  const star = new Sprite(new SpriteMaterial({ map: picture(lampUrl), transparent: true, depthWrite: false }));
  scene.add(star);
  // One's own faint sight.
  const sight = new PointLight('#9fb0ff', 0.3, GLOW * 1.8, 1.2);
  scene.add(sight);

  let [wide, high] = [0, 0];
  const point = new Vector3();
  let lampAt = '';
  let last = 0;
  let mean = 16;
  let since = 0;

  const fit = (): void => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if ((w === wide && h === high) || w === 0 || h === 0) return;
    [wide, high] = [w, h];
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  /** A slow phone loses the shadows first, then some of its sharpness. */
  const lighten = (t: number): void => {
    if (last > 0) mean += (Math.min(200, t - last) - mean) * 0.05;
    last = t;
    if (since === 0) since = t;
    if (t - since < 2500 || mean < SLOW_MS) return;
    since = t;
    if (lamp.castShadow) lamp.castShadow = false;
    else if (ratio > 0.6) renderer.setPixelRatio((ratio *= 0.75));
  };

  return {
    draw({ eye, lamp: at, landed, gone, ms, hurt, reduced }) {
      fit();
      const t = performance.now();
      lighten(t);
      camera.position.set(eye.x, EYE + eye.bob, eye.y);
      camera.rotation.set(eye.tilt, -eye.a, 0);
      sight.position.set(eye.x, EYE, eye.y);

      const far = Math.hypot(at.x - eye.x, at.y - eye.y);
      // In the sky it stands above the walls from wherever it is looked at.
      const sky = EYE + Math.max(1.4, far * 0.55);
      const down = at.up ? 0 : Math.min(1, landed / LAND_MS);
      const tall = sky + (LAID - sky) * down * down;
      star.position.set(at.x, tall, at.y);
      const size = at.up ? 0.16 * Math.max(1.6, far) + 0.12 : 0.34 + 0.16 * (1 - down) * far;
      star.scale.setScalar(size * (reduced ? 1 : 1 + 0.06 * Math.sin(t / 180)));
      lamp.intensity = LIT * Math.max(0, down * 3 - 2);
      const now = `${at.x} ${at.y}`;
      if (lamp.intensity > 0 && now !== lampAt) {
        lampAt = now;
        lamp.position.set(at.x, SHINES, at.y);
        renderer.shadowMap.needsUpdate = true;
      }
      for (const thing of things) {
        const body = bodies.get(thing.id);
        if (!body) continue;
        const was = body.visible;
        body.visible = !gone.has(thing.id);
        if (was && !body.visible && thing.kind === 'monster') lampAt = '';
        if (!body.visible) continue;
        const p = whereIs(thing, ms);
        const to = Math.atan2(eye.x - p.x, eye.y - p.y);
        if (thing.kind === 'coin') {
          body.position.set(p.x, 0.3, p.y);
          body.rotation.y = reduced ? to : t / 500 + thing.id;
        } else {
          const k = hurt?.id === thing.id ? hurt.k : 0;
          const float = thing.kind === 'ghost' ? 0.46 + (reduced ? 0 : 0.04 * Math.sin(t / 300)) : 0.4 * (1 - 0.18 * k);
          body.position.set(p.x, float, p.y);
          body.rotation.y = to;
          body.scale.set(1 + 0.12 * k, 1 - 0.18 * k, 1);
          (body.material as MeshLambertMaterial).emissiveIntensity = (thing.kind === 'ghost' ? 0.12 : 0.03) + 0.7 * k;
        }
      }
      renderer.render(scene, camera);
    },
    onScreen(at) {
      point.set(at.x, 0.4, at.y).project(camera);
      if (point.z > 1 || wide === 0) return null;
      const size = high / (2 * Math.tan((FOV * Math.PI) / 360) * Math.max(0.2, Math.hypot(at.x - camera.position.x, at.y - camera.position.z)));
      return { x: ((point.x + 1) / 2) * wide, y: ((1 - point.y) / 2) * high, size };
    },
    half: () => Math.atan(Math.tan((FOV * Math.PI) / 360) * camera.aspect),
    stop() {
      scene.traverse((o) => {
        const { geometry, material } = o as Partial<Mesh>;
        geometry?.dispose();
        for (const m of [material ?? []].flat()) m.dispose();
      });
      for (const t of pictures.values()) t.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

