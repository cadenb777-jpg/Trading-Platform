// The assistant's action layer can never reach an order, a broker sync, an export, a settings write or a delete of
// your accounts (owner, 2026-12-30; docs/research/operator-architecture.md). It may only open pages: the owner presses
// every trading button. These files are everything the assistant's actions run through.
import { describe, expect, it } from 'vitest';
import actions from './actions.ts?raw';
import actionsEnv from './actionsEnv.ts?raw';
import activity from './activity.ts?raw';
import assistant from './assistant.ts?raw';
import hub from './hub.ts?raw';
import tabs from './tabs.ts?raw';

const FILES: Record<string, string> = { 'actions.ts': actions, 'actionsEnv.ts': actionsEnv, 'activity.ts': activity, 'assistant.ts': assistant, 'tabs.ts': tabs, 'hub.ts': hub };
const FORBIDDEN = [/webull\.(place|preview|cancel|sync)/i, /place_?order/i, /preview_?order/i, /cancel_?order/i, /syncAccounts/, /openOrderTicket/, /settings\.save/, /'store\.delete'/];

describe('the assistant cannot trade', () => {
  for (const [file, source] of Object.entries(FILES)) {
    it(`${file} has no path to orders, broker syncs or settings writes`, () => {
      expect(source.length).toBeGreaterThan(100);
      for (const pattern of FORBIDDEN) expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
    });
  }
});
