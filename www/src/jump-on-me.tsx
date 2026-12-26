import { render } from 'preact';
import { FossilRoom } from './games/jump-on-me/FossilRoom';
import { CARD as game } from './games/jump-on-me/card';
import { LocaleProvider } from './core/i18n/LocaleContext';
import './core/ui/theme.css';
import './lobby/lobby.css';
import './core/ui/game-chrome.css';
import './games/jump-on-me/jump-on-me.css';

// Its own card, not a lookup in the catalogue: this page needs one game, and
// importing the registry pulled every game's card and art URL into this bundle.

const root = document.getElementById('app');
if (!root) throw new Error('#app missing from index.html');

render(
  <LocaleProvider>
    <FossilRoom game={game} />
  </LocaleProvider>,
  root,
);
