import { useEffect } from 'preact/hooks';
import type { GameScreen, ScreenOrientation } from './types';

/**
 * What a phone does around a game that a game does not always want.
 * Rules: docs/device-capabilities.md §5, §5b
 *
 * **It dims and locks.** Every game in the catalogue is played with the phone in a hand and
 * the thumbs busy elsewhere — turning on the spot in Ghost Hunt, holding still in Steady
 * Hand, watching a bomb in somebody else's hands. None of that is "user activity" as far as
 * an idle timer is concerned, so the screen goes dark in the middle of a round. `useHeldPhone`
 * fixes this for every game, unconditionally, from `RoomGate`.
 *
 * **It rotates, and most games would rather it did not.** Most boards here are portrait —
 * a full-bleed PASS IT, a radar sized against the screen's width, a track of lanes — and
 * turning the phone sideways mid-round is almost always the phone deciding, not the player.
 * `useHeldPhone` locks portrait for that reason too, best effort.
 *
 * **A few games want the opposite, or want it enforced rather than merely asked for.** Grid
 * Attack's board is sideways by design; a camera overlay or a sensor aim that a stray
 * rotation would visibly break wants the lock to actually hold rather than fall back to a
 * CSS notice. `GameScreen` on a game's card, `requestGameScreen` and `useGameOrientation`
 * below are that: fullscreen makes the orientation lock an enforceable one on the one
 * browser that honours it at all, and both are opt-in per game.
 *
 * Every mechanism here is **best effort by design**: the answer to "this browser will not do
 * it" is to carry on, because a round that refuses to start over a wake lock or a rejected
 * fullscreen prompt would be a far worse bug than a screen that dims or rotates.
 */

/**
 * What we need from `navigator`, and nothing more.
 *
 * Narrowed by hand rather than pulled from the DOM lib so the logic can be exercised
 * against a fake — the interesting behaviour here is *re-acquisition*, which needs a
 * scriptable visibility state and a sentinel that can be made to vanish.
 */
export type WakeLockish = {
  wakeLock?: {
    request: (type: 'screen') => Promise<{ release: () => Promise<void> }>;
  };
};

export type Visibility = {
  visibilityState: DocumentVisibilityState;
  addEventListener: (type: 'visibilitychange', fn: () => void) => void;
  removeEventListener: (type: 'visibilitychange', fn: () => void) => void;
};

/**
 * Hold a screen wake lock for as long as the caller wants it, and return the release.
 *
 * ## Re-acquiring is the whole job
 *
 * A wake lock is **released by the browser whenever the page stops being visible** — every
 * tab switch, every notification shade, every glance at another app. It is not restored on
 * the way back. So a one-shot `request()` keeps the screen alive exactly until the first
 * interruption and then quietly stops working, which is the version of this feature that
 * looks implemented and is not. The `visibilitychange` listener is what makes it real.
 *
 * Failure is silent and total: no `wakeLock` (Safari before 16.4, any browser over plain
 * HTTP), a refused request, a lock dropped by the system — all of them mean the screen
 * behaves exactly as an untouched one does.
 */
export function keepAwake(nav: WakeLockish, doc: Visibility): () => void {
  let live = true;
  let sentinel: { release: () => Promise<void> } | null = null;

  async function acquire(): Promise<void> {
    if (!live || sentinel || doc.visibilityState !== 'visible' || !nav.wakeLock) return;
    try {
      const held = await nav.wakeLock.request('screen');
      // The await gives the caller time to have stopped, or the page to have been hidden;
      // holding a lock nobody asked for any more is exactly the leak this guards.
      if (!live) {
        void held.release();
        return;
      }
      sentinel = held;
    } catch {
      // Refused, unsupported, or the document was not visible after all. Nothing to say.
    }
  }

  function onVisible(): void {
    if (doc.visibilityState === 'visible') void acquire();
    // Going hidden needs no action: the browser has already released it, and calling
    // `release()` on a dead sentinel throws.
    else sentinel = null;
  }

  void acquire();
  doc.addEventListener('visibilitychange', onVisible);

  return () => {
    live = false;
    doc.removeEventListener('visibilitychange', onVisible);
    const held = sentinel;
    sentinel = null;
    if (held) void held.release().catch(() => {});
  };
}

export type Orientationish = {
  orientation?: {
    lock?: (orientation: 'portrait' | 'landscape') => Promise<void>;
    unlock?: () => void;
  };
};

/**
 * Ask for portrait, and shrug if the answer is no.
 *
 * **This works where it works.** Android Chrome honours it for an installed app and for a
 * page in fullscreen, and rejects it otherwise; iOS Safari has no `orientation.lock` at all
 * and never has. So the API is the cheap half of "stay upright" and cannot be the whole of
 * it — the other half is CSS, which asks the player to turn the phone back and is the only
 * thing that works on an iPhone (`.upright` in theme.css).
 *
 * Returns the unlock, so leaving a game hands the orientation back to the player rather
 * than pinning their phone for the rest of the session.
 */
export function lockUpright(scr: Orientationish, way: 'portrait' | 'landscape' = 'portrait'): () => void {
  // `lock()` rejects rather than throwing, and an unhandled rejection in a browser that
  // refuses it would be a console error on every game page.
  void scr.orientation?.lock?.(way).catch(() => {});
  return () => {
    try {
      scr.orientation?.unlock?.();
    } catch {
      // Unlocking something that was never locked is not a problem worth reporting.
    }
  };
}

/** What `goFullscreen` needs from an element, narrowed by hand like `WakeLockish` and
 *  `Orientationish` above so a fake without a real DOM can stand in for it in a test. */
export type Fullscreenish = {
  requestFullscreen?: () => Promise<void>;
};

/**
 * Ask for fullscreen, and say whether it happened.
 *
 * **Must be called straight out of a tap.** Every browser refuses it otherwise, and iPhone
 * Safari has no element fullscreen at all — `requestFullscreen` is simply not there. So
 * this returns a boolean rather than throwing, and the caller's job is to carry on either
 * way: a game that refused to start because it could not go fullscreen would be broken on
 * every iPhone in the room.
 */
export async function goFullscreen(el: Fullscreenish): Promise<boolean> {
  if (typeof el.requestFullscreen !== 'function') return false;
  try {
    await el.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

/**
 * Does this browser have the Fullscreen API at all?
 *
 * iPhone Safari does not — see `goFullscreen`'s own comment — so a button offering
 * to re-enter fullscreen would sit there doing nothing on every iPhone in the room.
 * `StatusBar.tsx`'s own re-entry button checks this once, up front, rather than
 * showing a control whose only feedback on a tap is silence.
 */
export function fullscreenSupported(
  el: Fullscreenish = typeof document === 'undefined' ? {} : document.documentElement,
): boolean {
  return typeof el.requestFullscreen === 'function';
}

/**
 * Fullscreen and an orientation lock, both best effort, from ONE call meant to sit
 * straight inside a Ready/Start tap — the only place either API can fire from
 * (`goFullscreen`'s and `lockUpright`'s own comments above). Spec: docs/device-capabilities.md §5b
 *
 * `wanted` is a game's own `GameScreen`, so a game that asks for nothing (the default)
 * makes this a no-op: nothing happens to a game whose card does not ask for it.
 *
 * **Fullscreen is awaited before the lock is attempted, not fired alongside it.** Android
 * Chrome refuses `orientation.lock()` outside fullscreen, so asking for the lock before
 * fullscreen has actually taken hold would race the one browser that ever honours it.
 *
 * Never gates anything downstream: a refused fullscreen or an unsupported lock is not a
 * reason to stop someone playing, the same shrug every function in this file already
 * gives on its own — callers fire this and move on rather than awaiting a verdict.
 */
export async function requestGameScreen(
  wanted: GameScreen | undefined,
  el: Fullscreenish = typeof document === 'undefined' ? {} : document.documentElement,
  scr: Orientationish = typeof screen === 'undefined' ? {} : screen,
): Promise<void> {
  if (!wanted) return;
  if (wanted.fullscreen) await goFullscreen(el);
  if (wanted.orientation && wanted.orientation !== 'free') {
    lockUpright(scr, wanted.orientation);
  }
}

/**
 * A non-default orientation, for as long as this component is mounted — the round-scoped
 * half of `GameScreen`; `requestGameScreen` above is the tap-scoped half.
 *
 * Only `'landscape'` does anything here. `'portrait'` is already the ambient lock
 * `useHeldPhone` holds for every game page, lobby included, and `'free'` asks for
 * nothing — so a game that wants either needs no round-scoped hook at all, only the
 * `screen` field on its card. Grid Attack, the one game with a sideways board, is the
 * one caller this matters to.
 *
 * Two things, both best effort and both undone on the way out:
 *
 * - **The orientation lock is flipped to landscape.** `RoomGate` locked portrait when the
 *   page opened, which is right for the lobby — a portrait layout like every other — and
 *   wrong the moment a sideways board appears.
 * - **`data-landscape` goes on the root element**, which is what tells the shared "turn
 *   your phone upright" notice to stay out of the way and its mirror image to take over.
 *   An attribute rather than a prop threaded through `RoomGate`, because the notice is
 *   rendered by a component that knows nothing about the game inside it, and CSS is the
 *   only thing that sees both.
 */
export function useGameOrientation(orientation: ScreenOrientation | undefined, on: boolean): void {
  useEffect(() => {
    if (!on || orientation !== 'landscape' || typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset['landscape'] = 'on';
    // A game only one of whose players is sideways has a portrait frame everywhere else.
    const frame = root.dataset['frame'];
    if (frame) root.dataset['frame'] = 'landscape';
    const release = lockUpright(screen as Orientationish, 'landscape');
    return () => {
      delete root.dataset['landscape'];
      if (frame) root.dataset['frame'] = frame;
      release();
      // Back to the lobby's portrait, which is what the page holds outside a round.
      lockUpright(screen as Orientationish, 'portrait');
    };
  }, [on, orientation]);
}

/**
 * Both, for as long as this component is mounted.
 *
 * Called once, from `RoomGate` — the one component every game page passes through, lobby
 * and round alike. Per game it would be nine copies of the same two lines and a tenth game
 * that forgot; per round screen it would drop the lock in the lobby, which is exactly where
 * a phone sits untouched on a table waiting for friends to join.
 */
export function useHeldPhone(): void {
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof document === 'undefined') return;
    const wake = keepAwake(navigator as WakeLockish, document);
    const upright = lockUpright(screen as Orientationish);
    return () => {
      wake();
      upright();
    };
  }, []);
}

/**
 * Mark the page as a game, and which way its board runs, so `game-chrome.css`
 * can frame it on a wide screen: a portrait game in a centred 9:16 column, a
 * landscape one in a centred 16:9 band. Spec: docs/design/game-chrome.md §9
 */
export function useGameFrame(orientation: 'portrait' | 'landscape' | 'free' | undefined): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.frame = orientation === 'landscape' ? 'landscape' : 'portrait';
    return () => {
      delete root.dataset.frame;
    };
  }, [orientation]);
}
