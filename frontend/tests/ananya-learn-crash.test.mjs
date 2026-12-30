import { test } from 'node:test';
import assert from 'node:assert/strict';

const { learnFromChat, emptyMemory } = await import('../src/services/ananyaGeneral.ts');

test('learnFromChat does not crash on follow-up phrases (P0 regression)', () => {
  for (const phrase of ['really', 'tell me more', 'inka cheppu', 'avuna', 'should I apply?', 'what do you think']) {
    const next = learnFromChat(emptyMemory(), phrase);
    assert.equal(next.chatCount, 1, phrase);
    assert.equal(typeof next.likes, 'object');
  }
});
