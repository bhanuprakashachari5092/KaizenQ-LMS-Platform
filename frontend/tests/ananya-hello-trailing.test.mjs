import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const { detectConversationIntent, extractTrailingAnanyaChat, conversationReply } =
  await import('../src/services/ananyaConversation.ts');

// Manoj screenshot Wed 30 Dec 2026: long answer ending "hello Ananya",
// Ananya silent. Root cause: >9-word intent cap + page answer-length guard.
const screenshot = 'I am leaving the team and doing some of the back and works better I am reading around 15 members and I am doing some back and works and shot boards and ragging models hello Ananya';

test('long answer ending hello Ananya splits chat from answer', () => {
  assert.equal(detectConversationIntent(screenshot), null); // old behaviour
  const split = extractTrailingAnanyaChat(screenshot);
  assert.ok(split);
  assert.equal(split.chatText, 'hello ananya');
  assert.equal(split.intent, 'greeting');
  assert.match(split.answerText, /ragging models$/);
  assert.doesNotMatch(split.answerText, /hello Ananya/i);
  const reply = conversationReply(split.intent, { candidateName: 'Manoj', question: 'What was your main work?' });
  assert.match(reply, /Hi Manoj, how are you\? I am Ananya/);
});

test('trailing variants and no false split', () => {
  assert.equal(extractTrailingAnanyaChat('I built the LMS and the tutor bagunnava ananya')?.chatText, 'bagunnava ananya');
  assert.equal(extractTrailingAnanyaChat('I led fifteen members in the team thank you ananya')?.intent, 'thanks');
  assert.equal(extractTrailingAnanyaChat('I built RAG models for students'), null);
  assert.equal(extractTrailingAnanyaChat('hello ananya')?.answerText, '');
  // Answer merely mentioning hello mid-sentence is not stolen.
  assert.equal(extractTrailingAnanyaChat('I said hello ananya is our interviewer name in the demo today'), null);
});

test('page replies after long answer and preserves it, interim trigger present', () => {
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.match(page, /extractTrailingAnanyaChat\(transcript\)/);
  assert.match(page, /extractTrailingAnanyaChat\(interim\.trim\(\)\)/);
  assert.match(page, /appendTranscript\(answerRef\.current, trailing\.answerText\)/);
  assert.doesNotMatch(page, /\(intent \|\| generalChat\) && answerSoFar/);
  assert.match(page, /handleConversation\(trailing\.intent, trailing\.chatText\)/);
});

test('silence after answer auto-acknowledges and asks next question', () => {
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.match(page, /armSilenceTimer\(\)/);
  assert.match(page, /words >= 8/);
  assert.match(page, /submitAnswerRef\.current\(\)/);
  assert.match(page, /Thank you, I heard your answer/);
  assert.match(page, /const ackText =/);
  assert.match(page, /setVoiceNote\(`Ananya: \$\{ackText\}`\)/);
  // Follow-up branch must not leave submitting stuck true.
  assert.match(page, /autoListenRef\.current = voiceOn;\n        setSubmitting\(false\);/);
});

test('spoken deterministic score feedback, no hint leak', () => {
  const page = read('../src/pages/dashboard/AiInterviewerPage.tsx');
  assert.match(page, /Your score for this answer is \$\{result\.score\} out of 10/);
  assert.doesNotMatch(page, /missingPoint\.toLowerCase\(\)/);
});

test('communication evaluation deterministic and honest pace', async () => {
  const { evaluateCommunication, communicationFeedback } = await import('../src/services/ananyaConversation.ts');
  const good = 'First I built the LMS. Then I added the tutor because students needed help. For example, it answers with sources.';
  const a = evaluateCommunication(good, 30); const b = evaluateCommunication(good, 30);
  assert.deepEqual(a, b);
  assert.ok(a.structure >= 7); assert.equal(a.fillerCount, 0); assert.ok(a.paceWpm > 0);
  const filler = evaluateCommunication('um like actually I mean um uh basically like you know stuff', undefined);
  assert.ok(filler.fillerCount >= 5); assert.equal(filler.paceWpm, null);
  assert.match(communicationFeedback(good, 30), /clarity \d+ out of 10, confidence \d+ out of 10, structure \d+ out of 10, filler words 0\. Pace about \d+ words per minute\./);
  assert.doesNotMatch(communicationFeedback(good), /Pace about/);
});
