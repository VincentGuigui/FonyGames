import { Avatars } from '../core/ui/Avatars';
import { useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { Player, PlayerId, RoomSnapshot } from '../../../shared/protocol';
import type { RoomStatus } from '../core/room/client';
import { AVATARS } from '../../../shared/names';
import { QrCode } from '../core/ui/QrCode';
import { Sheet } from '../core/ui/Sheet';
import { formatRoomCode } from '../core/room/code';
import { useT } from '../core/i18n/strings';

/**
 * The chrome every room screen shares: connection state, the join card, the
 * player list, the avatar picker.
 *
 * Extracted when the second game arrived. Each game's room screen composes
 * these rather than inheriting a lobby, because the *middle* of the screen —
 * the part that is actually the game — differs completely between them while
 * the edges never do.
 *
 * Presentational only. Nothing here opens a socket or knows a rule.
 */

export function ConnectionBanner({ status }: { status: RoomStatus }): JSX.Element | null {
  const t = useT();
  if (status === 'open') return null;
  const text: Record<Exclude<RoomStatus, 'open'>, string> = {
    connecting: t.parts.connecting,
    reconnecting: t.parts.reconnecting,
    closed: t.parts.disconnected,
  };
  return (
    <p class={`banner banner--${status}`} role="status">
      {text[status]}
    </p>
  );
}

export function CodeCard({
  code,
  joinUrl,
  copied,
  showQr,
  onShare,
  onToggleQr,
}: {
  code: string;
  joinUrl: string;
  copied: boolean;
  showQr: boolean;
  onShare: () => void;
  onToggleQr: () => void;
}): JSX.Element {
  const t = useT();
  /*
   * The body of the "Invite a player" panel, not a panel itself.
   *
   * A bordered card of its own, permanently open between How to play and the player
   * list, would be the biggest thing in the lobby — shown to everybody, for a job only
   * the host has and only until everyone has arrived. A `<div>` rather than a
   * `<section>` for the same reason: `Disclosure` is the section.
   */
  return (
    <div class="code-card">
      <p class="code-card__label">{t.parts.roomCode}</p>
      {/*
        Grouped for reading — `FON-GAM`. The dash is presentation only; `code` itself
        stays bare everywhere it matters, and the share link and QR below are built
        from that. A long-press copies the dash too, which is harmless: the join field
        strips anything outside the alphabet, so pasting it back works.
      */}
      <p class="code-card__code">{formatRoomCode(code)}</p>
      <div class="code-card__actions">
        <button class="btn btn--primary" type="button" onClick={onShare}>
          {copied ? t.parts.linkCopied : t.parts.shareLink}
        </button>
        <button class="btn" type="button" aria-expanded={showQr} onClick={onToggleQr}>
          {showQr ? t.parts.hideQr : t.parts.showQr}
        </button>
      </div>
      {showQr && (
        <div class="code-card__qr">
          <QrCode value={joinUrl} size={220} />
        </div>
      )}
    </div>
  );
}

export function PlayerList({
  room,
  me,
  onChange,
  /** Extra tag per player — Spill uses it to print the seat number. */
  tagFor,
}: {
  room: RoomSnapshot | null;
  me: Player | undefined;
  /** Opens the profile sheet. Only your own row offers it. */
  onChange: () => void;
  tagFor?: (id: PlayerId) => string | null;
}): JSX.Element {
  const t = useT();
  return (
    <ul class="players__list">
      {(room?.players ?? []).map((p) => {
        const extra = tagFor?.(p.id) ?? null;
        return (
          <li
            key={p.id}
            class={`player ${p.connected ? '' : 'player--away'} ${
              p.id === me?.id ? 'player--me' : ''
            }`}
          >
            <span class="player__avatar" aria-hidden="true">
              <Avatars text={p.avatar} />
            </span>
            <span class="player__name">{p.name}</span>
            {extra && <span class="player__tag">{extra}</span>}
            {room?.hostId === p.id && <span class="player__tag">{t.parts.host}</span>}
            {!p.connected && <span class="player__tag">{t.parts.away}</span>}
            {room?.hostId !== p.id && p.connected && (
              <span class={`player__tag ${p.ready ? 'player__tag--ready' : ''}`}>
                {p.ready ? t.parts.ready : t.parts.notReady}
              </span>
            )}
            {/*
              One button for both halves of "who am I". It said `rename` and opened a
              native prompt, and the avatar lived in a twelve-button grid sitting open
              under the list — 123px of the lobby, permanently, for a thing each player
              does once. Both are behind this now.
            */}
            {p.id === me?.id && (
              <button class="btn player__change" type="button" onClick={onChange}>
                {t.parts.change}
              </button>
            )}
          </li>
        );
      })}
      {!room && <li class="player player--ghost">{t.parts.connecting}</li>}
    </ul>
  );
}

/**
 * Name and avatar, in a sheet, saved together.
 *
 * Both at once because they are one decision — "who am I in this room" — and because two
 * frames for one Save gives the room a moment to show a half-changed player. The name is
 * held locally until Save so a half-typed one never reaches anybody else's screen; the
 * avatar is too, for the same reason and so Cancel means cancel.
 */
export function ProfileSheet({
  me,
  onSave,
  onClose,
}: {
  me: Player;
  onSave: (next: { name: string; avatar: string }) => void;
  onClose: () => void;
}): JSX.Element {
  const t = useT();
  const [name, setName] = useState(me.name);
  const [avatar, setAvatar] = useState(me.avatar);
  const trimmed = name.trim();

  function save(event: Event): void {
    event.preventDefault();
    // An empty field keeps the name you had rather than clearing it: somebody who opened
    // this to change their avatar should not have to retype their name to get out.
    onSave({ name: trimmed === '' ? me.name : trimmed, avatar });
    onClose();
  }

  return (
    <Sheet label={t.parts.profileSheetLabel} onClose={onClose}>
      <form class="profile" onSubmit={save}>
        <div class="gamemenu__head">
          <h2 class="gamemenu__title">{t.parts.you}</h2>
          <button class="btn gamemenu__close" type="button" onClick={onClose}>
            {t.parts.cancel}
          </button>
        </div>

        <label class="profile__label" for="profile-name">
          {t.parts.yourName}
        </label>
        <input
          id="profile-name"
          class="profile__name"
          type="text"
          value={name}
          maxLength={20}
          autocomplete="nickname"
          spellcheck={false}
          // Not `autofocus`: on a phone it throws the keyboard up over the avatars, which
          // are the other half of what this sheet is for.
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
        <p class="profile__note">{t.parts.nameSeen}</p>

        <AvatarPicker current={avatar} onPick={setAvatar} />

        <button class="btn btn--big profile__save" type="submit">
          {t.parts.save}
        </button>
      </form>
    </Sheet>
  );
}

export function AvatarPicker({
  current,
  onPick,
}: {
  current: string;
  onPick: (avatar: string) => void;
}): JSX.Element {
  const t = useT();
  return (
    <div class="avatar-picker">
      <p class="avatar-picker__label">{t.parts.yourAvatar}</p>
      <div class="avatar-picker__row">
        {AVATARS.map((a) => (
          <button
            key={a}
            type="button"
            class={`avatar-picker__btn ${current === a ? 'avatar-picker__btn--on' : ''}`}
            aria-label={t.parts.useAvatar(a)}
            aria-pressed={current === a}
            onClick={() => onPick(a)}
          >
            <Avatars text={a} />
          </button>
        ))}
      </div>
    </div>
  );
}
