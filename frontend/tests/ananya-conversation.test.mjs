import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {
  detectConversationIntent, conversationReply, recognitionErrorMessage, appendTranscript,
} = await import('../src/services/ananyaConversation.ts');

const ctx = { question: 'What was your main work there?', explain: 'Tell your daily work.', hint: 'Give one example.' };

test('hello Ananya is conversation, reply returns to question', () => {
  assert.equal(detectConversationIntent('hello Ananya'), 'greeting');
  const r = conversationReply('greeting', ctx);
  assert.ok(r.includes('how are you'));
  assert.ok(r.includes(ctx.question));
});

test('friendly regular conversation intents', () => {
  assert.equal(detectConversationIntent('how are you'), 'how-are-you');
  assert.equal(detectConversationIntent('I am nervous'), 'nervous');
  assert.equal(detectConversationIntent('give me a minute'), 'give-minute');
  assert.equal(detectConversationIntent('can you hear me'), 'can-you-hear');
  assert.equal(detectConversationIntent('your voice is nice'), 'voice-nice');
  assert.equal(detectConversationIntent('where are you from'), 'where-from');
  assert.equal(detectConversationIntent('sorry'), 'sorry');
  assert.equal(detectConversationIntent('okay'), 'okay');
  assert.equal(detectConversationIntent('thank you'), 'thanks');
  assert.equal(detectConversationIntent('bye'), 'bye');
  for (const i of ['nervous', 'give-minute', 'voice-nice', 'where-from', 'sorry']) {
    assert.ok(conversationReply(i, ctx).includes(ctx.question), i);
  }
});

test('repeat explain slower ready dont-understand', () => {
  assert.equal(detectConversationIntent('repeat the question'), 'repeat');
  assert.equal(detectConversationIntent('explain please'), 'explain');
  assert.equal(detectConversationIntent("I don't understand"), 'dont-understand');
  assert.equal(detectConversationIntent('speak slowly'), 'slower');
  assert.equal(detectConversationIntent('I am ready'), 'ready');
  assert.ok(conversationReply('explain', ctx).includes('Tell your daily work'));
  assert.ok(conversationReply('repeat', ctx).includes(ctx.question));
});

test('real answers are not stolen as chat', () => {
  assert.equal(detectConversationIntent(
    'Hello, in my project I built a RAG system using Python and Firebase for students'), null);
  assert.equal(detectConversationIntent(
    'My main work was building KaizenQ LMS with React, Node and AI features for learners'), null);
  assert.equal(detectConversationIntent(''), null);
});

test('recognition errors give exact guidance', () => {
  assert.equal(recognitionErrorMessage('not-allowed').fatal, true);
  assert.ok(recognitionErrorMessage('not-allowed').message.includes('Permissions'));
  assert.equal(recognitionErrorMessage('audio-capture').fatal, true);
  assert.equal(recognitionErrorMessage('no-speech').fatal, false);
  assert.equal(recognitionErrorMessage('network').fatal, false);
});

test('transcript append without duplication', () => {
  assert.equal(appendTranscript('', 'hello world'), 'hello world');
  assert.equal(appendTranscript('I built', 'a RAG app'), 'I built a RAG app');
  assert.equal(appendTranscript('I built a RAG app', 'a RAG app'), 'I built a RAG app');
});

test('page wiring: auto-listen, talk button, mic release, chat not scored', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('Talk to Ananya'));
  assert.ok(s.includes('autoListenRef'));
  assert.ok(s.includes('suspendMicTrack'));
  assert.ok(s.includes('detectConversationIntent(chatText)'));
  assert.ok(s.includes("rec.lang = 'en-IN'"));
  assert.ok(s.includes('rec.interimResults = true'));
  assert.ok(s.includes('Chat is not scored'));
  assert.ok(!s.includes('Answer by Voice'));
});

const { buildAnanyaPrompt, safeAnanyaReply, tryAnanyaLlmReply, isGeneralChat } =
  await import('../src/services/ananyaLlm.ts');

test('LLM prompt guards: no answering, no rubric, return to question', () => {
  const p = buildAnanyaPrompt('I am nervous', ctx.question, [{ role: 'candidate', text: 'hello' }]);
  assert.ok(p.includes('Do NOT answer the interview question'));
  assert.ok(p.includes('Do NOT give hints, key points, scores or rubric'));
  assert.ok(p.includes(ctx.question));
});

test('LLM success reply used and returns to question', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ answer: 'That is okay, take a breath. You are doing fine.' }) });
  const r = await tryAnanyaLlmReply('I am nervous', ctx.question, [], { fetchFn, baseUrl: 'https://x' });
  assert.ok(r.includes('take a breath'));
  assert.ok(r.includes(ctx.question));
});

test('LLM fallback on not-found, unsafe, error and timeout', async () => {
  const notFound = async () => ({ ok: true, json: async () => ({ answer: 'Ee topic mana course data lo clear ga dorakaledu.' }) });
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: notFound, baseUrl: 'https://x' }), null);
  assert.equal(safeAnanyaReply('The correct answer is React and Firebase.', ctx.question), null);
  const boom = async () => { throw new Error('offline'); };
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: boom, baseUrl: 'https://x' }), null);
  const slow = (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  assert.equal(await tryAnanyaLlmReply('hello', ctx.question, [], { fetchFn: slow, baseUrl: 'https://x', timeoutMs: 20 }), null);
});

test('general chat detection does not steal answers', () => {
  assert.equal(isGeneralChat('what is your name'), true);
  assert.equal(isGeneralChat('tell me about yourself'), true);
  assert.equal(isGeneralChat('My main work was building KaizenQ LMS with React and Firebase'), false);
});

const { dailyChatReply } = await import('../src/services/ananyaConversation.ts');
test('daily conversation answered naturally, returns to question', () => {
  for (const said of ['what is your name','bagunnava','em chestunnav','tinnava','I am tired',
    'tell me a joke','you are sweet','english radu','job vastunda','can we talk','who made you']) {
    const r = dailyChatReply(said, ctx, 1);
    assert.ok(r && r.includes(ctx.question), said);
  }
  assert.ok(dailyChatReply('what is your name', ctx, 0).includes('Ananya'));
  assert.equal(dailyChatReply('My main work was building KaizenQ LMS with React and Firebase for students', ctx, 0), null);
  assert.notEqual(dailyChatReply('bagunnava', ctx, 0), dailyChatReply('bagunnava', ctx, 1));
});
test('page: instant local reply, alternatives, barge-in', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('dailyChatReply(transcript'));
  assert.ok(s.includes('maxAlternatives = 3'));
  assert.ok(s.includes('Barge-in'));
  assert.ok(s.includes('timeoutMs: 3500'));
});
test('greeting uses candidate name like a human', () => {
  const r = conversationReply('greeting', { ...ctx, candidateName: 'Sarabu Manoj Kumar' });
  assert.ok(r.startsWith('Hi Manoj, how are you?'));
});

const { spokenFirstName, resolveCandidateName, extractResumeName, extractStatedName } =
  await import('../src/services/ananyaConversation.ts');

test('name is each actual user, never everyone Manoj', () => {
  assert.ok(conversationReply('greeting', { ...ctx, candidateName: 'Priya Sharma' })
    .startsWith('Hi Priya, how are you?'));
  assert.ok(conversationReply('greeting', { ...ctx, candidateName: 'Sarabu Manoj Kumar' })
    .startsWith('Hi Manoj, how are you?'));
  assert.ok(conversationReply('greeting', { ...ctx, candidateName: 'Arjun' })
    .startsWith('Hi Arjun, how are you?'));
  assert.ok(!conversationReply('greeting', { ...ctx, candidateName: 'Priya Sharma' }).includes('Manoj'));
  // Daily chat uses that student's name too.
  assert.ok(dailyChatReply('what is my name', { ...ctx, candidateName: 'Priya Sharma' }, 0).includes('Priya'));
  assert.ok(dailyChatReply('nice to meet you', { ...ctx, candidateName: 'Priya Sharma' }, 0).includes('Priya'));
});

test('no usable name -> Ananya uses no name, never a placeholder/email', () => {
  for (const bad of ['', null, undefined, 'Learner', 'Student', 'priya.sharma@gmail.com', 'priya123']) {
    assert.equal(spokenFirstName(bad), '', String(bad));
  }
  const r = conversationReply('greeting', { ...ctx, candidateName: 'Learner' });
  assert.ok(r.startsWith('Hi, how are you?'));
  assert.ok(dailyChatReply('what is my name', ctx, 0).includes('not told me your name'));
});

test('name resolution: profile first, resume fallback, placeholders skipped', () => {
  assert.equal(resolveCandidateName('Priya Sharma', 'Arjun Verma'), 'Priya');
  assert.equal(resolveCandidateName('', 'Learner', 'x@y.com', 'Kavya Reddy'), 'Kavya');
  assert.equal(resolveCandidateName('', '', ''), '');
  assert.equal(spokenFirstName('SARABU MANOJ KUMAR'), 'Manoj');
  assert.equal(spokenFirstName('Dr. Priya Sharma'), 'Priya');
});

test('resume name extraction is conservative', () => {
  assert.equal(extractResumeName('Priya Sharma\npriya@gmail.com\nSkills\nPython'), 'Priya Sharma');
  assert.equal(extractResumeName('SARABU MANOJ KUMAR\nAI Engineer\nSkills'), 'Sarabu Manoj Kumar');
  assert.equal(extractResumeName('Name: Kavya Reddy\nEducation'), 'Kavya Reddy');
  assert.equal(extractResumeName('Resume\nSkills\nPython React'), '');
  assert.equal(extractResumeName(''), '');
});

test('stated name in chat is learned, feelings are not names', () => {
  assert.equal(extractStatedName('my name is Priya'), 'Priya');
  assert.equal(extractStatedName('call me Arjun'), 'Arjun');
  assert.equal(extractStatedName('I am Priya'), 'Priya');
  assert.equal(extractStatedName('I am nervous'), '');
  assert.equal(extractStatedName('I am from Hyderabad and I built a project'), '');
  assert.ok(dailyChatReply('my name is Priya', ctx, 0).includes('Nice to meet you, Priya'));
});

test('LLM prompt carries actual name; wrong-name reply rejected', () => {
  const p = buildAnanyaPrompt('hello', ctx.question, [], 'Priya');
  assert.ok(p.includes("candidate's name is Priya"));
  assert.ok(p.includes('Never call them by any other name'));
  assert.ok(buildAnanyaPrompt('hello', ctx.question, [], '').includes('Do not invent'));
  assert.equal(safeAnanyaReply('Hi Manoj, how are you? Let us continue.', ctx.question, 'Priya'), null);
  assert.equal(safeAnanyaReply('Hi Manoj, how are you? Let us continue.', ctx.question, ''), null);
  assert.ok(safeAnanyaReply('Hi Priya, how are you? Let us continue.', ctx.question, 'Priya'));
});

test('page wiring: dynamic name sources + editable call-name', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('userProfile?.fullName'));
  assert.ok(s.includes('extractResumeName(resumeText)'));
  assert.ok(s.includes('Ananya will call you'));
  assert.ok(s.includes('callNameEdit'));
  assert.ok(s.includes('extractStatedName(transcript)'));
  assert.ok(!s.includes("candidateName = userProfile?.name || user?.displayName"));
});

test('Manoj exact daily examples: bagunnava, thinnava, eroju nee work emi', () => {
  const priya = { ...ctx, candidateName: 'Priya Sharma' };
  const bagu = dailyChatReply('bagunnava', priya, 0);
  assert.ok(bagu.includes('Nenu bagunnanu, Priya'), bagu);
  assert.ok(!bagu.includes('Manoj'));
  assert.ok(bagu.includes(ctx.question));
  const thin = dailyChatReply('thinnava', priya, 0);
  assert.ok(thin.includes('Priya') && thin.includes('Meeru thinnara'), thin);
  assert.ok(!thin.includes('Manoj'));
  assert.ok(dailyChatReply('tinnava', priya, 0));
  const work = dailyChatReply('eroju nee work emi', priya, 0);
  assert.ok(work.includes('Eeroju naa work meeru, Priya'), work);
  assert.ok(work.includes('interview practice'));
  assert.ok(!work.includes('Manoj'));
  assert.ok(work.includes(ctx.question));
  // Variants students actually say.
  for (const said of ['bagunnava Ananya', 'ela unnavu', 'thinnara', 'tiffin ayyinda',
    'eroju nee work enti', 'nee work emi', 'mee pani enti', 'what is your work today']) {
    const r = dailyChatReply(said, priya, 1);
    assert.ok(r && r.includes(ctx.question), said);
  }
  // Manoj himself, and no-name student: correct name / no name.
  assert.ok(dailyChatReply('bagunnava', { ...ctx, candidateName: 'Sarabu Manoj Kumar' }, 0)
    .includes('Nenu bagunnanu, Manoj'));
  const noName = dailyChatReply('eroju nee work emi', ctx, 0);
  assert.ok(noName.includes('Eeroju naa work meeru —'), noName);
  assert.ok(!noName.includes('Manoj'));
});

const {
  detectLanguageStyle, replyLanguageStyle, learnLanguageStyle, learnFromChat,
  learnFromReaction, pickVariant, looksLikeChat, generalChatReply, emptyMemory,
} = await import('../src/services/ananyaGeneral.ts');

test('language mirroring: Telugish in -> Telugish out, English in -> English out', () => {
  assert.equal(detectLanguageStyle('bagunnava, eroju nee work emi'), 'telugish');
  assert.equal(detectLanguageStyle('my village is beautiful in rainy season'), 'english');
  const te = generalChatReply('naa ooru varsham lo chala baguntundi, neeku varsham istama',
    { ...ctx, candidateName: 'Priya Sharma', memory: emptyMemory(), turn: 0 });
  assert.ok(te && te.style === 'telugish', JSON.stringify(te));
  const en = generalChatReply('my village is very beautiful in rainy season, do you like rain',
    { ...ctx, candidateName: 'Priya Sharma', memory: emptyMemory(), turn: 0 });
  assert.ok(en && en.style === 'english' && en.reply.includes('rain'), JSON.stringify(en));
  assert.ok(en.reply.includes(ctx.question));
  assert.ok(!en.reply.includes('Manoj'));
  // Core greeting mirrors too.
  assert.ok(conversationReply('greeting',
    { ...ctx, candidateName: 'Priya Sharma', languageStyle: 'telugish' }).includes('ela unnaru'));
  // Explicit request wins and is remembered.
  let mem = learnLanguageStyle(emptyMemory(), 'telugu lo matladu');
  assert.equal(mem.languageStyle, 'telugish');
  assert.equal(replyLanguageStyle('hello there friend', mem), 'english');
  assert.equal(replyLanguageStyle('sare andi', mem), 'telugish');
});

test('general chat by meaning, unknown daily questions, answers not stolen', () => {
  for (const said of ['I went to my grandmother house yesterday',
    'cricket match yesterday was super exciting',
    'my mother makes the best biryani in our home',
    'I woke up early today and went for a morning walk']) {
    const r = generalChatReply(said, { ...ctx, candidateName: 'Arjun', memory: emptyMemory(), turn: 1 });
    assert.ok(r && r.reply.includes(ctx.question), said + ' -> ' + JSON.stringify(r));
  }
  assert.equal(looksLikeChat('I built KaizenQ LMS using React and Firebase for students'), false);
  assert.equal(looksLikeChat('My project uses Python API and database for RAG answers'), false);
  assert.equal(generalChatReply('I built a RAG project using Python and Firebase',
    { ...ctx, memory: emptyMemory() }), null);
});

test('local learning: preferences, recall, phrasing selection', () => {
  let mem = emptyMemory();
  mem = learnFromChat(mem, 'I like cricket very much');
  mem = learnFromChat(mem, 'my favourite food is biryani');
  mem = learnFromChat(mem, 'I am from Pulivendula');
  assert.ok(mem.likes.some((x) => x.includes('cricket')));
  assert.equal(mem.favourite.food, 'biryani');
  assert.equal(mem.fromPlace, 'Pulivendula');
  const recall = generalChatReply('what do you remember about me',
    { ...ctx, candidateName: 'Priya Sharma', memory: mem, turn: 0 });
  assert.ok(recall.reply.includes('Priya') && recall.reply.includes('Pulivendula'), recall.reply);
  // Phrasing learning: good reactions make a variant preferred.
  let m2 = emptyMemory();
  m2 = learnFromReaction(m2, 'weather', 1, 'super, thank you');
  m2 = learnFromReaction(m2, 'weather', 1, 'nice, bagundi');
  m2 = learnFromReaction(m2, 'weather', 0, 'artham kaledu, repeat');
  assert.equal(pickVariant(m2, 'weather', 2, 0), 1);
  // Language preference learned from talking, not only explicit request.
  let m3 = emptyMemory();
  m3 = learnFromChat(m3, 'bagunnava andi, eroju em chestunnav');
  m3 = learnFromChat(m3, 'sare, naaku artham ayindi');
  assert.equal(m3.languageStyle, 'telugish');
});

test('LLM configured check + prompt language style', async () => {
  const { checkAnanyaLlmConfigured } = await import('../src/services/ananyaLlm.ts');
  const noGemini = async () => ({ ok: true, json: async () => ({ gemini_configured: false }) });
  assert.equal(await checkAnanyaLlmConfigured({ fetchFn: noGemini, baseUrl: 'https://x' }), false);
  const p = buildAnanyaPrompt('bagunnava', ctx.question, [], 'Priya', 'telugish');
  assert.ok(p.includes('Telugish'));
  assert.ok(p.includes("candidate's name is Priya"));
});

test('page wiring: general brain, memory, language, typed chat', () => {
  const s = fs.readFileSync(new URL('../src/pages/dashboard/AiInterviewerPage.tsx', import.meta.url), 'utf8');
  assert.ok(s.includes('generalChatReply(transcript'));
  assert.ok(s.includes('looksLikeChat(t)'));
  assert.ok(s.includes('loadAnanyaMemory(memoryUserKey)'));
  assert.ok(s.includes('saveAnanyaMemory(memoryUserKey, mem)'));
  assert.ok(s.includes('replyLanguageStyle(transcript, mem)'));
  assert.ok(s.includes('checkAnanyaLlmConfigured()'));
  assert.ok(s.includes('Forget me'));
  assert.ok(s.includes('nothing is uploaded'));
});
