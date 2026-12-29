import { Avatars } from '../../core/ui/Avatars';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { GameCard } from '../../core/types';
import { BEACH_HOLD_MS, BEACH_MAX_PLAYERS, BEACH_MIN_PLAYERS, type BeachObject, type BeachState, type ClientMessage, type ServerMessage } from '../../../../shared/protocol';
import { enoughToStart } from '../../../../shared/players';
import { ASPECT, HAMMER_TAPS, HAND_COINS, SCREW_TURNS, SHOVEL_COINS, applyDig, buildSand, detect, uncovered, type Tool } from '../../../../shared/beachHunt';
import { useGameRoom } from '../../core/room/useRoom';
import { useSoloTesting } from '../../core/useSolo';
import { RoomGate } from '../../lobby/RoomGate';
import { GameLobby } from '../../lobby/GameLobby';
import { StatusBar } from '../../core/ui/StatusBar';
import { GameOverScreen } from '../../core/ui/GameOver';
import { useT } from '../../core/i18n/strings';
import { useGameText } from '../../core/i18n/gameText';
import { boardRect, draw, mapRect, type Particle } from './render';
import { SOUNDS, beep, prepareSounds } from './sfx';
import './beach-hunt.css';

/**
 * Beach Hunt's room screen. Spec: docs/specs/games/beach-hunt.md §4
 *
 * One canvas for the beach; the toolbar and the scores are the only DOM. The
 * phone turns gestures into digs and tool actions and sends them; the sand it
 * draws is the referee's digs replayed in order, so it is every phone's sand.
 */

const TOOLS: { id: Tool; icon: string; name: { en: string; fr: string } }[] = [
  { id: 'detector', icon: '🔍', name: { en: 'Metal detector', fr: 'Détecteur de métaux' } },
  { id: 'shovel', icon: '🪣', name: { en: 'Shovel', fr: 'Pelle' } },
  { id: 'screwdriver', icon: '🪛', name: { en: 'Screwdriver', fr: 'Tournevis' } },
  { id: 'hammer', icon: '🔨', name: { en: 'Hammer', fr: 'Marteau' } },
  { id: 'hand', icon: '✋', name: { en: 'Hand', fr: 'Main' } },
];
/** A dig segment every this far along a swipe, in the beach's square units. */
const DIG_STEP = 0.025;
/** Digs go to the referee in batches this often, and scattered coins are swept at most this often: together they stay well inside the room's 20 messages a second per player. */
const SEND_MS = 150;
/** The hint on anything that can go in the bag. */
const INTO_BAG = { en: 'Put in the bag', fr: 'Mettre dans le sac' };
/** A press that moves less than this, in px, is a tap. */
const TAP_PX = 12;

export function BeachRoom(props: { game: GameCard }): JSX.Element {
  return <RoomGate game={props.game}>{(code, card) => <BeachRoomInner game={card} code={code} />}</RoomGate>;
}

type Sand = { roundId: number; applied: number; sand: number[] };
type Fx = { id: number; event: string; by: string; gain: number };
type Digger = { by: string; x: number; y: number; at: number };
/** Another player's dig marker fades over this. */
const DIGGER_MS = 1200;
/** Right on top of metal: the detector's long tone. */
const ON_TOP = 0.92;

function BeachRoomInner({ game: card, code }: { game: GameCard; code: string }): JSX.Element {
  const t = useT();
  const text = useGameText();
  const solo = useSoloTesting();
  const [state, setState] = useState<BeachState | null>(null);
  const sandRef = useRef<Sand | null>(null);
  const events = useRef<Fx[]>([]);
  const diggers = useRef<Map<string, Digger>>(new Map());

  const onGame = useCallback((msg: ServerMessage) => {
    if (msg.t === 'beach-hunt') {
      setState(msg.d);
      if (sandRef.current?.roundId !== msg.d.roundId) sandRef.current = { roundId: msg.d.roundId, applied: 0, sand: buildSand(msg.d.seed) };
    } else if (msg.t === 'beach-dug') {
      const s = sandRef.current;
      if (!s || s.roundId !== msg.d.roundId) return;
      // Replay what this phone has not applied yet, in the referee's order.
      const skip = s.applied - msg.d.from;
      if (skip < 0) return;
      for (const d of msg.d.digs.slice(skip)) applyDig(s.sand, { x: d[0] ?? 0, y: d[1] ?? 0, dx: d[2] ?? 0, dy: d[3] ?? 0, shovel: d[4] === 1 });
      s.applied = Math.max(s.applied, msg.d.from + msg.d.digs.length);
      const lastDig = msg.d.digs[msg.d.digs.length - 1];
      if (lastDig) diggers.current.set(msg.d.by, { by: msg.d.by, x: lastDig[0] ?? 0, y: lastDig[1] ?? 0, at: performance.now() });
    } else if (msg.t === 'beach-sand') {
      sandRef.current = { roundId: msg.d.roundId, applied: msg.d.seq, sand: [...msg.d.sand] };
    } else if (msg.t === 'beach-event') {
      events.current.push({ id: msg.d.id, event: msg.d.event, by: msg.d.by, gain: msg.d.gain });
    }
  }, []);

  const { room, joinUrl, copied, showQr, share, toggleQr } = useGameRoom(code, card, onGame);
  useEffect(() => prepareSounds(), []);
  const clientRef = useRef(room.client);
  clientRef.current = room.client;
  const myId = room.me?.id;
  const players = room.room?.players ?? [];
  const nameOf = (id: string): string => players.find((p) => p.id === id)?.name ?? text({ en: 'Someone', fr: 'Quelqu’un' });
  const avatarOf = (id: string): string => players.find((p) => p.id === id)?.avatar ?? '🙂';

  const start = useCallback(() => {
    clientRef.current?.send({ t: 'start', d: { mode: 'beach', solo } });
  }, [solo]);
  const canStart = room.isHost && enoughToStart(room.connected, [BEACH_MIN_PLAYERS, BEACH_MAX_PLAYERS], solo);

  if (state && state.phase === 'done') {
    const rows = Object.entries(state.bags)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => ({ id, avatar: avatarOf(id), name: nameOf(id), value: text({ en: `${n} pts`, fr: `${n} pts` }), out: false }));
    return (
      <GameOverScreen
        room={room}
        screen={card.screen}
        slug={card.slug}
        accent={card.accent}
        title={card.title}
        concept={card.concept}
        rules={card.rules}
        rows={rows}
        me={myId}
        winner={state.winner}
        headline={state.winner === null && state.winners.length > 1 ? text({ en: 'A shared win!', fr: 'Victoire partagée !' }) : undefined}
        onAgain={start}
        canAct={canStart}
      />
    );
  }

  if (state && myId !== undefined) {
    return (
      <Beach
        card={card}
        state={state}
        me={myId}
        sandRef={sandRef}
        events={events}
        diggers={diggers}
        nameOf={nameOf}
        avatarOf={avatarOf}
        now={() => clientRef.current?.now() ?? Date.now()}
        send={(msg) => clientRef.current?.send(msg)}
      />
    );
  }

  return (
    <GameLobby
      card={card}
      code={code}
      joinUrl={joinUrl}
      room={room}
      copied={copied}
      showQr={showQr}
      onShare={share}
      onToggleQr={toggleQr}
      canStart={canStart}
      startLabel={t.common.startRound}
      onStart={start}
    />
  );
}

type BeachProps = {
  card: GameCard;
  state: BeachState;
  me: string;
  sandRef: { current: Sand | null };
  events: { current: Fx[] };
  diggers: { current: Map<string, Digger> };
  nameOf: (id: string) => string;
  avatarOf: (id: string) => string;
  now: () => number;
  send: (msg: ClientMessage) => void;
};

/** One press on the beach, from down to up. */
type Press = {
  /** Where it started and where it is, as fractions of the canvas, and in px. */
  x0: number;
  y0: number;
  px0: number;
  py0: number;
  x: number;
  y: number;
  moved: boolean;
  /** The object it started on, if any. */
  on: BeachObject | null;
  /** The last point a dig was cut from. */
  lastDig: { x: number; y: number } | null;
  /** Screwdriver: the angle so far round the object. */
  angle: number;
  lastAngle: number | null;
  /** Shovel or hand: objects already touched by this swipe. */
  touched: Set<number>;
  lastSweep: number;
};

function Beach({ card, state, me, sandRef, events, diggers, nameOf, avatarOf, now, send }: BeachProps): JSX.Element {
  const text = useGameText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const bagEl = useRef<HTMLButtonElement>(null);
  const [tool, setTool] = useState<Tool>('detector');
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const [clock, setClock] = useState(now());
  const stateRef = useRef(state);
  stateRef.current = state;
  const nowRef = useRef(now);
  nowRef.current = now;
  const sendRef = useRef(send);
  sendRef.current = send;
  const press = useRef<Press | null>(null);
  const outbox = useRef<number[][]>([]);
  const particles = useRef<Particle[]>([]);
  /** The map stays open until its close button. */
  const [mapOpen, setMapOpen] = useState(false);
  const mapRef = useRef(false);
  mapRef.current = mapOpen;
  const lastBeep = useRef(0);
  const onTop = useRef(false);
  /** Where the finger last was on the beach, as fractions of the canvas: the detector stays there. */
  const finger = useRef<{ x: number; y: number } | null>(null);
  const [toast, setToast] = useState<{ key: number; text: string } | null>(null);
  const toastSeq = useRef(0);
  const reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  /** What a chest asks of the tool in hand, and how many times (spec §4). */
  const hintFor = (o: BeachObject): string | null => {
    const t = toolRef.current;
    const taps = HAMMER_TAPS - o.hits;
    const turns = SCREW_TURNS - o.turns;
    if (o.state === 'closed' && (o.kind === 'metalChest' || o.kind === 'jewelChest')) {
      if (t === 'hammer') return text({ en: `Tap ×${taps}`, fr: `Tapez ×${taps}` });
      if (t === 'screwdriver') return text({ en: `Turn ×${turns}`, fr: `Tournez ×${turns}` });
      return `🔨 ×${taps} · 🪛 ×${turns}`;
    }
    if (o.state === 'closed' && o.kind === 'goldChest') {
      if (t === 'screwdriver') return text({ en: `Turn ×${turns}`, fr: `Tournez ×${turns}` });
      if (t === 'hammer') return text({ en: 'Smash it!', fr: 'Fracassez-le !' });
      return `🪛 ×${turns} · 🔨 ×1`;
    }
    if (o.kind === 'metalChest' && o.state === 'open') return t === 'hand' ? text({ en: 'Read the map', fr: 'Lisez la carte' }) : '✋';
    if (o.kind === 'jewelChest' && o.state === 'open') {
      if (t === 'hammer' || t === 'screwdriver') return text({ en: 'Careful: it breaks!', fr: 'Attention, ça casse !' });
      return text(INTO_BAG);
    }
    // Anything small, as soon as it can be picked up.
    if (o.kind === 'jewel' || o.kind === 'screw' || o.kind === 'shell' || o.kind === 'coin' || o.kind === 'ball') return text(INTO_BAG);
    if (o.kind === 'goldChest' && o.state === 'open') {
      if (t === 'hand') return text({ en: `Tap: ${HAND_COINS} coins`, fr: `Touchez : ${HAND_COINS} pièces` });
      if (t === 'shovel') return text({ en: `Shovel: ${SHOVEL_COINS} coins`, fr: `Pelletez : ${SHOVEL_COINS} pièces` });
      return '✋ · 🪣';
    }
    return null;
  };

  /** A point on the canvas as a fraction of the beach. */
  const toBeach = (fx: number, fy: number): { x: number; y: number } | null => {
    const el = canvas.current;
    if (!el) return null;
    const b = boardRect(el.clientWidth, el.clientHeight);
    const x = (fx * el.clientWidth - b.x) / b.w;
    const y = (fy * el.clientHeight - b.y) / b.h;
    return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
  };
  const sand = (): number[] => sandRef.current?.sand ?? [];
  const objectAt = (x: number, y: number): BeachObject | null => {
    let best: BeachObject | null = null;
    let bestD = Infinity;
    for (const o of stateRef.current.objects) {
      if (!uncovered(sand(), o) || (o.heldBy !== null && o.heldBy !== me)) continue;
      const d = Math.hypot(o.x - x, (o.y - y) * ASPECT);
      // A chest is a big target: a finger on what lies in it, or on its edge, still counts.
      const reach = o.kind.endsWith('Chest') ? o.r * 1.8 : o.r * 1.3;
      if (d < reach && d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  };
  const actOn = (o: BeachObject, action: string, at?: { x: number; y: number }): void => {
    sendRef.current({ t: 'beach-act', d: { roundId: stateRef.current.roundId, id: o.id, action, tool: toolRef.current, ...(at ?? {}) } });
  };
  const playing = (): boolean => {
    const ms = nowRef.current();
    return ms >= stateRef.current.startsAt && ms < stateRef.current.endsAt;
  };

  // Digs go out in batches.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (outbox.current.length === 0) return;
      sendRef.current({ t: 'beach-dig', d: { roundId: stateRef.current.roundId, digs: outbox.current } });
      outbox.current = [];
    }, SEND_MS);
    return () => window.clearInterval(id);
  }, []);

  const onDown = (e: PointerEvent): void => {
    e.preventDefault();
    const el = canvas.current;
    // The open map covers the beach: nothing is dug under it.
    if (!el || !playing() || mapRef.current) return;
    el.setPointerCapture?.(e.pointerId);
    const r = el.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const at = toBeach(fx, fy);
    const on = at ? objectAt(at.x, at.y) : null;
    finger.current = { x: fx, y: fy };
    // The hand closes on what it touches: from now it is this player's alone.
    if (on && toolRef.current === 'hand' && on.kind !== 'metalChest' && on.kind !== 'goldChest') actOn(on, 'grab');
    press.current = { x0: fx, y0: fy, px0: e.clientX, py0: e.clientY, x: fx, y: fy, moved: false, on, lastDig: at, angle: 0, lastAngle: null, touched: new Set(), lastSweep: 0 };
  };

  const onMove = (e: PointerEvent): void => {
    const p = press.current;
    const el = canvas.current;
    if (!p || !el) return;
    const r = el.getBoundingClientRect();
    p.x = (e.clientX - r.left) / r.width;
    p.y = (e.clientY - r.top) / r.height;
    finger.current = { x: p.x, y: p.y };
    if (Math.hypot(e.clientX - p.px0, e.clientY - p.py0) > TAP_PX) p.moved = true;
    const at = toBeach(p.x, p.y);
    if (!at) return;
    const t = toolRef.current;

    if (t === 'screwdriver' && p.on) {
      // Circles round the object: every full turn is one turn of the screw.
      const a = Math.atan2((at.y - p.on.y) * ASPECT, at.x - p.on.x);
      if (p.lastAngle !== null) {
        let d = a - p.lastAngle;
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        p.angle += d;
        if (Math.abs(p.angle) >= Math.PI * 2) {
          p.angle -= Math.sign(p.angle) * Math.PI * 2;
          actOn(p.on, 'turn');
          SOUNDS.creak();
        }
      }
      p.lastAngle = a;
      return;
    }

    if (t === 'hand' && p.on) return; // dragging an object: drawn, dropped on release

    if (t === 'shovel' || t === 'hand') {
      // The swipe touches what is out under it, once each.
      const hit = objectAt(at.x, at.y);
      if (hit && !p.touched.has(hit.id) && t === 'shovel') {
        p.touched.add(hit.id);
        actOn(hit, 'touch');
      }
      // Scattered coins are swept up wherever the tool passes over them.
      const ms = performance.now();
      if (ms - p.lastSweep > SEND_MS) {
        for (const o of stateRef.current.objects) {
          if (o.kind === 'goldChest' && o.state === 'broken' && o.scattered.some(([cx, cy]) => Math.hypot(cx - at.x, (cy - at.y) * ASPECT) < 0.07)) {
            p.lastSweep = ms;
            actOn(o, 'touch', at);
          }
        }
      }
      if (hit) return;
      // Dig: a segment every step along the swipe, thrown the way the finger goes.
      const last = p.lastDig ?? at;
      const dx = at.x - last.x;
      const dy = (at.y - last.y) * ASPECT;
      const len = Math.hypot(dx, dy);
      if (len >= DIG_STEP) {
        outbox.current.push([at.x, at.y, dx / len, dy / len, t === 'shovel' ? 1 : 0]);
        p.lastDig = at;
        if (!reduced) for (let i = 0; i < 6; i++) particles.current.push({ x: at.x, y: at.y, vx: (dx / len) * (0.25 + Math.random() * 0.25) + (Math.random() - 0.5) * 0.1, vy: ((dy / len) * (0.25 + Math.random() * 0.25)) / ASPECT + (Math.random() - 0.5) * 0.1, life: 0.4 });
        if (Math.random() < 0.3) SOUNDS.dig();
      }
    }
  };

  const onUp = (e: PointerEvent): void => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    const t = toolRef.current;
    if (!p.on) return;
    if (t === 'hammer' && !p.moved) {
      actOn(p.on, 'hit');
      SOUNDS.clang();
      if ('vibrate' in navigator) navigator.vibrate?.(20);
      return;
    }
    if (t !== 'hand') return;
    const bag = bagEl.current?.getBoundingClientRect();
    const overBag = bag && e.clientX >= bag.left - 20 && e.clientX <= bag.right + 20 && e.clientY >= bag.top - 20 && e.clientY <= bag.bottom + 20;
    const o = p.on;
    if (o.kind === 'metalChest' && o.state === 'open') {
      if (!p.moved || overBag) actOn(o, 'read');
      return;
    }
    // Into the bag; a tap on an open gold chest also takes a handful; anywhere else, it goes back on the sand.
    if (overBag || (!p.moved && o.kind === 'goldChest' && o.state === 'open')) actOn(o, 'bag');
    else if (o.kind !== 'goldChest') actOn(o, 'drop');
  };

  // Every frame: particles, the detector, events, the draw.
  useEffect(() => {
    let raf = 0;
    let lastT = performance.now();
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const tNow = performance.now();
      const dt = Math.min(0.05, (tNow - lastT) / 1000);
      lastT = tNow;
      const ms = nowRef.current();
      setClock(ms);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const st = stateRef.current;

      for (const p of particles.current) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.9;
        p.vy *= 0.9;
        p.life -= dt;
      }
      particles.current = particles.current.filter((p) => p.life > 0);

      for (const ev of events.current.splice(0)) {
        const kind = st.objects.find((o) => o.id === ev.id)?.kind;
        const who = `${avatarOf(ev.by)} ${nameOf(ev.by)}`;
        const news =
          ev.event === 'open' && kind === 'metalChest' ? text({ en: `${who} opened the metal chest!`, fr: `${who} a ouvert le coffre en métal !` })
          : ev.event === 'open' && kind === 'goldChest' ? text({ en: `${who} opened the gold chest!`, fr: `${who} a ouvert le coffre d’or !` })
          : ev.event === 'open' && kind === 'jewelChest' ? text({ en: `${who} opened the jewel chest!`, fr: `${who} a ouvert le coffre à bijou !` })
          : ev.event === 'break' ? text({ en: `${who} smashed the gold chest! Coins everywhere!`, fr: `${who} a fracassé le coffre d’or ! Des pièces partout !` })
          // The reader has the map in front of them; the banner would cover its cross.
          : ev.event === 'map' && ev.by !== me ? text({ en: `${who} read the map! The gold chest is out there…`, fr: `${who} a lu la carte ! Le coffre d’or est quelque part…` })
          // The finder sees their own bag go up; the banner is for the others.
          : ev.event === 'bag' && ev.gain >= 15 && ev.by !== me ? text({ en: `${who} bagged ${ev.gain}!`, fr: `${who} empoche ${ev.gain} !` })
          : null;
        if (news) setToast({ key: ++toastSeq.current, text: news });
        const sound = SOUNDS[ev.event as keyof typeof SOUNDS];
        if (ev.event === 'map') {
          if (ev.by === me) {
            setMapOpen(true);
            SOUNDS.map();
          }
        } else if (ev.event !== 'progress' && sound && (ev.by === me || ev.event === 'bag')) sound();
        else if (ev.event === 'break' || ev.event === 'crack') SOUNDS.crack();
      }

      const p = press.current;
      let pulse = null;
      // The detector keeps listening where the finger last was, for as long as it is the tool.
      const head = toolRef.current === 'detector' ? finger.current : null;
      if (head && nowRef.current() >= st.startsAt) {
        const at = toBeach(head.x, head.y);
        const level = at ? detect(sand(), st.objects, at.x, at.y) : 0;
        pulse = { x: head.x, y: head.y, level };
        if (level >= ON_TOP) {
          // Right on top: bip-bip-biiip, once, until the head moves off.
          if (!onTop.current) {
            onTop.current = true;
            beep(1, 0, 0.11);
            beep(1, 0.12, 0.11);
            beep(1, 0.24, 0.5);
            if ('vibrate' in navigator) navigator.vibrate?.([30, 60, 30, 60, 120]);
          }
        } else {
          onTop.current = false;
          const period = 600 - 540 * level;
          if (level > 0 && tNow - lastBeep.current > period) {
            lastBeep.current = tNow;
            // A ping rings out as long as the gap to the next allows.
            beep(level, 0, Math.min(0.22, period / 1000));
            if ('vibrate' in navigator) navigator.vibrate?.(8);
          }
        }
      }
      const holders = new Map<number, string>();
      for (const o of st.objects) if (o.heldBy && o.heldBy !== me && ms - o.heldAt < BEACH_HOLD_MS) holders.set(o.id, avatarOf(o.heldBy));
      const digs = [...diggers.current.values()].filter((d) => d.by !== me && tNow - d.at < DIGGER_MS).map((d) => ({ x: d.x, y: d.y, avatar: avatarOf(d.by), fade: 1 - (tNow - d.at) / DIGGER_MS }));
      const gold = st.objects.find((o) => o.kind === 'goldChest');
      draw(ctx, w, h, {
        sand: sand(),
        objects: st.objects,
        particles: particles.current,
        dragging: p && p.on && toolRef.current === 'hand' && p.moved && p.on.kind !== 'metalChest' && p.on.kind !== 'goldChest' ? { id: p.on.id, x: p.x, y: p.y } : null,
        pulse,
        map: mapRef.current && gold ? { x: gold.x, y: gold.y } : null,
        holders,
        diggers: digs,
        detector: head,
        hint: hintFor,
        ms: tNow,
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [me]);

  const mine = state.bags[me] ?? 0;
  const countdown = Math.ceil((state.startsAt - clock) / 1000);
  const left = Math.max(0, Math.ceil((state.endsAt - clock) / 1000));
  const others = Object.entries(state.bags).filter(([id]) => id !== me);

  return (
    <div class="beach" style={{ '--game-accent': card.accent } as JSX.CSSProperties}>
      <StatusBar status={text({ en: `⏱ ${left} s`, fr: `⏱ ${left} s` })} title={card.title} concept={card.concept} rules={card.rules} screen={card.screen} />
      <div class="beach__tools" role="toolbar" aria-label={text({ en: 'Tools', fr: 'Outils' })}>
        {TOOLS.map((tl) => (
          <button key={tl.id} type="button" class={`beach__tool${tool === tl.id ? ' beach__tool--on' : ''}`} aria-pressed={tool === tl.id} aria-label={text(tl.name)} onClick={() => setTool(tl.id)}>
            {tl.icon}
          </button>
        ))}
        <button ref={bagEl} type="button" class="beach__bag" aria-label={text({ en: `Bag: ${mine} points`, fr: `Sac : ${mine} points` })}>
          👜 <b>{mine}</b>
        </button>
      </div>
      <canvas
        ref={canvas}
        class="beach__sand"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (press.current = null)}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={text({ en: 'The beach', fr: 'La plage' })}
      />
      {mapOpen && canvas.current && (() => {
        const el = canvas.current;
        const m = mapRect(el.clientWidth, el.clientHeight);
        return (
          <button
            type="button"
            class="beach__map-close"
            style={{ left: `${el.offsetLeft + m.x + m.w}px`, top: `${el.offsetTop + m.y}px` }}
            aria-label={text({ en: 'Close the map', fr: 'Fermer la carte' })}
            onClick={() => setMapOpen(false)}
          >
            ✕
          </button>
        );
      })()}
      {countdown > 0 && <p class="beach__countdown" aria-live="assertive">{countdown}</p>}
      {toast && (
        <p key={toast.key} class="beach__toast" aria-live="polite" onAnimationEnd={() => setToast(null)}>
          <Avatars text={toast.text} />
        </p>
      )}
      <ul class="beach__scores" aria-label={text({ en: 'Players', fr: 'Joueurs' })}>
        {others.map(([id, n]) => (
          <li key={id}>
            <Avatars text={`${avatarOf(id)} ${n}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}
