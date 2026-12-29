import type { JSX } from 'preact';
import { avatarsIn } from '../avatarArt';

/** An avatar, or a text with avatars in it, each as its picture. */
export function Avatars({ text }: { text: string }): JSX.Element {
  const parts = avatarsIn(text);
  if (!parts.some((p) => p.url)) return <>{text}</>;
  const shown = parts.map((p, i) => (p.url ? <img key={i} class="avatar" src={p.url} alt={p.text} draggable={false} /> : p.text));
  // One box, so that a flex row does not space the words out.
  return parts.length === 1 ? <>{shown}</> : <span>{shown}</span>;
}
