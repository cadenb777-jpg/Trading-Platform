// The assistant's action layer can never reach an order, a broker sync, an export, a settings write or a delete of
// your accounts (owner, 2026-12-30; docs/research/operator-architecture.md). It may only open pages: the owner presses
// every trading button. These files are everything the assistant's actions run through.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const FILES = ['actions.ts', 'actionsEnv.ts', 'activity.ts', 'assistant.ts', 'tabs.ts', 'hub.ts'];
const FORBIDDEN = [/webull\.(place|preview|cancel|sync)/i, /place_?order/i, /preview_?order/i, /cancel_?order/i, /syncAccounts/, /openOrderTicket/, /settings\.save/, /'store\.delete'/];

describe('the assistant cannot trade', () => {
  for (const file of FILES) {
    it(`${file} has no path to orders, broker syncs or settings writes`, () => {
      const source = readFileSync(join(__dirname, file), 'utf8');
      for (const pattern of FORBIDDEN) expect(source, `${file} matches ${pattern}`).not.toMatch(pattern);
    });
  }
});
