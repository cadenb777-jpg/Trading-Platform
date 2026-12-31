/**
 * The "⋯" menu for a card or row (calm design, owner 2026-12-30): a card's main action is the card itself; everything
 * else sits here instead of a stack of outlined buttons. Keyboard: Enter/Space/↓ opens and focuses the first item,
 * ↑/↓ move, Esc closes and returns focus, Tab closes. A click on the menu never reaches the card underneath.
 */
import { h } from './dom';
import { icon } from './icons';

export interface MenuItem {
  label: string;
  title?: string;
  run: () => void;
}

/** Which item gets focus after a key press (pure; tested). */
export function nextIndex(current: number, key: string, count: number): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return current < 0 ? 0 : (current + 1) % count;
  if (key === 'ArrowUp') return current < 0 ? count - 1 : (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return current;
}

export function actionMenu(items: MenuItem[], opts: { label?: string; below?: boolean } = {}): HTMLElement {
  const label = opts.label ?? 'More actions';
  const toggle = h('button', { type: 'button', class: 'icon-btn am-toggle', title: label, 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('more', 16)) as HTMLButtonElement;
  const buttons = items.map((it) => h('button', { type: 'button', class: 'am-item', role: 'menuitem', tabindex: -1, title: it.title ?? '' }, it.label) as HTMLButtonElement);
  const list = h('div', { class: `am-list${opts.below ? ' below' : ''}`, role: 'menu', 'aria-label': label, hidden: true }, ...buttons);
  const root = h('div', { class: 'am' }, toggle, list);

  const onDoc = (e: Event) => {
    // a menu whose card was redrawn away: drop the listener instead of keeping the old card alive
    if (!root.isConnected) return document.removeEventListener('pointerdown', onDoc, true);
    if (!root.contains(e.target as Node)) close(false);
  };
  function open(focus = 0) {
    list.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDoc, true);
    if (focus >= 0) buttons[focus]?.focus();
  }
  function close(returnFocus = true) {
    if (list.hidden) return;
    list.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDoc, true);
    if (returnFocus) toggle.focus();
  }

  // the menu sits inside clickable cards: keep its clicks and keys to itself
  root.addEventListener('click', (e) => e.stopPropagation());
  root.addEventListener('keydown', (e) => e.stopPropagation());
  toggle.addEventListener('click', () => (list.hidden ? open() : close()));
  toggle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open(e.key === 'ArrowUp' ? buttons.length - 1 : 0);
    }
  });
  buttons.forEach((b, i) =>
    b.addEventListener('click', () => {
      close();
      items[i].run();
    }),
  );
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    const i = nextIndex(buttons.indexOf(document.activeElement as HTMLButtonElement), e.key, buttons.length);
    if (i >= 0 && buttons[i] !== document.activeElement) {
      e.preventDefault();
      buttons[i].focus();
    }
  });
  return root;
}
