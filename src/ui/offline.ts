/**
 * One calm notice when the helper isn't running (calm design, owner 2026-12-30). Before, every page drew the same long
 * red "isn't running" box (Prospects twice); now the instructions sit once under the top bar and the pages' own
 * messages become a quiet grey line. Pages keep writing HELPER_NOT_RUNNING as before: `quietOffline` finds those
 * messages wherever they appear, so no page needs to change.
 */
import { HELPER_NOT_RUNNING, helper } from '../data/schwab';
import { h } from './dom';

/** The phrase every helper-offline message contains (pages sometimes add a prefix such as "Working orders unavailable: "). */
const KEY = 'isn\u2019t running on this computer';
const KEY_ASCII = "isn't running on this computer";

/** True for the text of an offline message (pure; tested). */
export function isOfflineText(text: string | null | undefined): boolean {
  return !!text && (text.includes(KEY) || text.includes(KEY_ASCII) || text.includes(HELPER_NOT_RUNNING));
}

/** The short line a page shows in place of the long message: its own prefix kept (pure; tested). */
export function quietText(text: string): string {
  const at = Math.max(text.indexOf('The helper'), text.indexOf('the helper'));
  const prefix = at > 0 ? text.slice(0, at).replace(/[:\s]+$/, '') : '';
  return prefix ? `${prefix}: waiting for the helper.` : 'Waiting for the helper on this computer.';
}

const ERROR_BOXES = '.ap-error, .macro-error';

/** A plain text line (no child elements) that is exactly the long message: pages that print it in grey. */
const isPlainLine = (el: Element) => el.childElementCount === 0 && (el.textContent ?? '').trim() === HELPER_NOT_RUNNING;

function quiet(el: Element) {
  if (el.classList.contains('ap-offline') || !isOfflineText(el.textContent)) return;
  // only the message's own text is shortened: buttons inside the box (Retry) stay where they are
  const texts = [...el.childNodes].filter((n): n is Text => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
  const full = texts.map((t) => t.textContent ?? '').join('');
  if (!isOfflineText(full)) return;
  el.classList.add('ap-offline');
  el.setAttribute('title', full.trim());
  texts.forEach((t, i) => (t.textContent = i === 0 ? `${quietText(full.trim())} ` : ''));
}

/** Watches `root` and turns every offline error box in it into a quiet line. Returns a stop function. */
export function quietOffline(root: Element): () => void {
  for (const el of root.querySelectorAll(`${ERROR_BOXES}, p, div, span`)) if (el.matches(ERROR_BOXES) || isPlainLine(el)) quiet(el);
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') {
        const box = r.target.parentElement?.closest(ERROR_BOXES);
        if (box) quiet(box);
        continue;
      }
      for (const n of r.addedNodes) {
        if (!(n instanceof Element)) {
          const box = n.parentElement?.closest(ERROR_BOXES) ?? (n.parentElement && isPlainLine(n.parentElement) ? n.parentElement : null);
          if (box) quiet(box);
          continue;
        }
        // cheap first test: most added nodes don't mention the helper at all
        if (!isOfflineText(n.textContent)) continue;
        if (n.matches(ERROR_BOXES) || isPlainLine(n)) quiet(n);
        for (const el of n.querySelectorAll(`${ERROR_BOXES}, p, div, span`)) if (el.matches(ERROR_BOXES) || isPlainLine(el)) quiet(el);
      }
    }
  });
  mo.observe(root, { childList: true, subtree: true, characterData: true });
  return () => mo.disconnect();
}

/** The one notice under the top bar while the helper is away (after a short grace so a normal start doesn't flash it). */
export const HELPER_GUIDE = 'https://github.com/cadenb777-jpg/Trading-Platform/blob/main/helper/README.md';

export function offlineNotice(guideUrl = HELPER_GUIDE): HTMLElement {
  const el = h(
    'div',
    { class: 'offline-notice', role: 'status', hidden: true },
    h('span', { class: 'status-dot stale', 'aria-hidden': 'true' }),
    h('span', {}, h('b', {}, 'The helper isn\u2019t running on this computer, so live data is paused.'), ' Open the Trading Terminal app (or double-click start-windows.bat / start-mac.command). This page reconnects by itself.'),
    h('a', { href: guideUrl, target: '_blank', rel: 'noopener' }, 'Helper guide'),
  );
  let timer = 0;
  const show = (up: boolean) => {
    clearTimeout(timer);
    if (up) el.hidden = true;
    else timer = window.setTimeout(() => (el.hidden = helper.isConnected), 2500);
  };
  helper.onAvailability(show);
  show(helper.isConnected);
  return el;
}
