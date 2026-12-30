import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions, CaptionsOff, MapPin, Mic, MicOff, MonitorUp, PhoneOff, Play, Repeat,
  Square, Upload, Video, VideoOff, Volume2, VolumeX,
} from 'lucide-react';
import {
  AdaptiveEngine, ROLES, buildInterview, extractPdfText, extractResumeProfile,
  courseForTopic, isResumeQuestionsCommand, questionDifficulty, resumeFollowUp, scoreAnswer, summarise,
  type AnswerScore, type InterviewLevel, type InterviewQuestion, type InterviewRole,
} from '@/services/aiInterviewer';
import { stopAzureSpeak, tryAzureSpeak } from '@/services/azureVoice';
import { requestMediaWithFallback } from '@/services/mediaPermissions';
import {
  appendTranscript, conversationReply, dailyChatReply, detectConversationIntent,
  communicationFeedback, extractTrailingAnanyaChat,
  extractResumeName, extractStatedName, recognitionErrorMessage, resolveCandidateName,
  spokenFirstName,
} from '@/services/ananyaConversation';
import {
  checkAnanyaLlmConfigured, isGeneralChat, tryAnanyaLlmReply, type ChatTurn,
} from '@/services/ananyaLlm';
import {
  clearAnanyaMemory, emptyMemory, generalChatReply, learnFromChat,
  learnFromReaction, loadAnanyaMemory, looksLikeChat, replyLanguageStyle,
  saveAnanyaMemory, type AnanyaMemory,
} from '@/services/ananyaGeneral';
import { useAuth } from '@/contexts/AuthContext';

// KaizenQ AI Interviewer — meeting-room structure (dark stage, participant
// tiles, bottom control bar, captions, side panel), original KaizenQ
// branding. Camera/mic/location are local-only: nothing is recorded,
// uploaded or stored. Camera starts OFF; user turns it on in the lobby.

// ── Browser voice helpers (free, no API key, no audio leaves the device) ────
// Android Chrome loads voices ASYNC: getVoices() is often [] on first call
// and the default en-IN voice can be male. So we wait for voiceschanged,
// score every device voice, and let the user pick + test in the lobby.
const FEMALE_HINT = /female|woman|heera|veena|priya|ananya|kavya|isha|neha|pooja|divya|shreya|aisha|zira|samantha|karen|moira|fiona|serena|aria|jenny|sonia|natasha|google.*hindi|हिन्दी/i;
// NOTE: /male/ alone also matches "female" — require word-ish male markers.
const MALE_HINT = /(^|[^e])male\b|\bman\b|ravi|arjun|rohit|david|daniel|george|ryan|christopher|eric|guy|prabhat|madhur/i;
export function voiceScore(v: SpeechSynthesisVoice): number {
  const name = `${v.name} ${v.voiceURI || ''}`.toLowerCase();
  const lang = (v.lang || '').toLowerCase().replace('_', '-');
  let score = 0;
  if (lang.startsWith('en-in')) score += 50;
  else if (lang.startsWith('hi-in') || lang.startsWith('hi')) score += 30;
  else if (lang.startsWith('en')) score += 20;
  if (/india|indian/.test(name)) score += 15;
  if (FEMALE_HINT.test(name)) score += 60;
  if (MALE_HINT.test(name)) score -= 80;
  if (/female_1|#female|-f-|_f_|\bfemale\b/.test(name)) score += 25;
  if (v.default) score += 2;
  return score;
}
export function pickAnanyaVoice(
  voices: SpeechSynthesisVoice[], preferredURI?: string,
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const preferred = preferredURI
    ? voices.find((v) => v.voiceURI === preferredURI || v.name === preferredURI)
    : undefined;
  if (preferred) return preferred;
  return [...voices].sort((a, b) => voiceScore(b) - voiceScore(a))[0];
}
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const now = synth.getVoices();
    if (now.length) { resolve(now); return; }
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      synth.removeEventListener?.('voiceschanged', finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener?.('voiceschanged', finish);
    // Retry polling too: some Android builds never fire voiceschanged.
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (synth.getVoices().length || tries >= 10) {
        window.clearInterval(timer); finish();
      }
    }, 200);
    window.setTimeout(finish, 2500);
  });
}
// Ananya voice tuning: smooth, sweet, professional Indian English.
// Slightly slow rate + natural female pitch + a gentle pause between
// sentences so questions are easy to follow, never rushed or robotic.
export const ANANYA_RATE = 0.92;
export const ANANYA_PITCH_FEMALE = 1.08;
export const ANANYA_PITCH_FALLBACK = 1.2;
export const ANANYA_SENTENCE_PAUSE_MS = 320;
export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
  return parts.map((p) => p.trim()).filter(Boolean);
}
let speakGeneration = 0;
function speakBrowser(text: string, onDone?: () => void, preferredURI?: string, rateScale = 1) {
  const generation = ++speakGeneration;
  if (!('speechSynthesis' in window)) { onDone?.(); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  synth.resume?.();
  loadVoices().then((voices) => {
    const chosen = pickAnanyaVoice(voices, preferredURI);
    const isFemale = !!chosen && FEMALE_HINT.test(`${chosen.name} ${chosen.voiceURI || ''}`);
    const sentences = splitSentences(text);
    let index = 0;
    const speakNext = () => {
      if (generation !== speakGeneration) return; // cancelled / replaced
      if (index >= sentences.length) { onDone?.(); return; }
      const utter = new SpeechSynthesisUtterance(sentences[index]);
      index += 1;
      if (chosen) {
        utter.voice = chosen;
        // Lang must match the chosen voice or Chrome may ignore the voice
        // and fall back to the (male) device default.
        utter.lang = chosen.lang || 'en-IN';
      } else {
        utter.lang = 'en-IN';
      }
      utter.rate = Math.max(0.6, ANANYA_RATE * rateScale);
      utter.pitch = isFemale ? ANANYA_PITCH_FEMALE : ANANYA_PITCH_FALLBACK;
      utter.volume = 1;
      const advance = () => {
        if (generation !== speakGeneration) return;
        if (index < sentences.length) {
          window.setTimeout(speakNext, ANANYA_SENTENCE_PAUSE_MS);
        } else {
          onDone?.();
        }
      };
      utter.onend = advance;
      utter.onerror = advance;
      synth.resume?.();
      synth.speak(utter);
    };
    speakNext();
  }).catch(() => onDone?.());
}
// Ananya voice order: Azure Neural Indian female (human-like, via Render
// proxy, key never in frontend) first; free browser female voice fallback
// when Azure is not configured / quota over / offline.
function speak(text: string, onDone?: () => void, preferredURI?: string, rateScale = 1) {
  const generation = ++speakGeneration;
  stopAzureSpeak();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  tryAzureSpeak(rateScale < 0.9 ? '' : text).then((played) => { // slower request uses browser voice so rate can change
    if (generation !== speakGeneration) return;
    if (played) { onDone?.(); return; }
    speakBrowser(text, onDone, preferredURI, rateScale);
  }).catch(() => {
    if (generation === speakGeneration) speakBrowser(text, onDone, preferredURI, rateScale);
  });
}
function stopSpeaking() {
  speakGeneration += 1; // stop queued sentences too
  stopAzureSpeak();
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void;
};
function getRecognition(): Recognition | null {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

// Lobby confirm-box text for structured resume items (editable by user).
const formatExperience = (e?: { role: string; company: string; years: string }) =>
  e ? `${e.role}${e.role && e.company ? ' — ' : ''}${e.company}${e.years ? ` (${e.years})` : ''}` : '';
const parseExperience = (text: string) => {
  const years = text.match(/\((\d+(?:\.\d+)?\s*years?)\)/i)?.[1] || '';
  const clean = text.replace(/\([^)]*\)/, '').trim();
  const [role, company] = clean.split(/\s[-–—]\s/);
  return clean ? [{ role: company ? role.trim() : '', company: (company || role).trim(), years }] : [];
};
const formatEducation = (e?: { degree: string; institution: string; year: string; expected: boolean }) =>
  e ? `${e.degree}${e.institution ? ` — ${e.institution}` : ''}${e.year ? ` (${e.expected ? 'Expected ' : ''}${e.year})` : ''}` : '';
const parseEducation = (text: string) => {
  const year = text.match(/\b(20[2-9]\d)\b/)?.[1] || '';
  const expected = /expected|graduating|final/i.test(text);
  const clean = text.replace(/\([^)]*\)/, '').trim();
  const [degree, institution] = clean.split(/\s[-–—]\s/);
  return clean ? [{ degree: degree.trim(), institution: (institution || '').trim(), year, expected }] : [];
};

// The interviewer has a name and a human face so the meeting feels like a
// real interview, not a robot. Speaking = gentle pulse + voice bars,
// listening = calm ring, thinking = soft dots.
export const INTERVIEWER_NAME = 'Ananya';
export const INTERVIEWER_TITLE = 'KaizenQ Interviewer';
const InterviewerAvatar: React.FC<{ speaking: boolean; listening: boolean; thinking: boolean }> =
  ({ speaking, listening, thinking }) => (
    <div className="relative mx-auto h-28 w-28">
      <div className={`absolute inset-0 rounded-full transition-all duration-500 ${
        speaking ? 'animate-ping bg-emerald-400/25'
          : listening ? 'bg-sky-400/20 ring-4 ring-sky-400/40'
            : 'bg-indigo-400/15'}`} />
      <svg viewBox="0 0 120 120" className={`relative h-28 w-28 rounded-full bg-gradient-to-b from-indigo-100 to-sky-200 ring-4 ${speaking ? 'ring-emerald-400' : 'ring-white/70'}`} role="img" aria-label={`${INTERVIEWER_NAME}, ${INTERVIEWER_TITLE}`}>
        {/* hair */}
        <path d="M28 62c-3-26 12-42 32-42s35 16 32 42c-1 10-4 18-8 24H36c-4-6-7-14-8-24z" fill="#2b2118" />
        {/* face */}
        <ellipse cx="60" cy="56" rx="19" ry="22" fill="#f2c49b" />
        <path d="M41 50c2-14 10-22 19-22s17 8 19 22c-5-7-11-10-19-10s-14 3-19 10z" fill="#2b2118" />
        {/* eyes / brows / smile */}
        <circle cx="53" cy="56" r="2" fill="#241a12" />
        <circle cx="67" cy="56" r="2" fill="#241a12" />
        <path d="M49 51q4-2 8 0M63 51q4-2 8 0" stroke="#241a12" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        {speaking
          ? <ellipse cx="60" cy="68" rx="4.5" ry="3" fill="#9a4a3a" />
          : <path d="M54 67q6 5 12 0" stroke="#9a4a3a" strokeWidth="2.2" fill="none" strokeLinecap="round" />}
        {/* shoulders / blazer */}
        <path d="M24 120c3-20 18-30 36-30s33 10 36 30z" fill="#3730a3" />
        <path d="M52 92l8 12 8-12-8-3z" fill="#e0e7ff" />
        {/* headset with mic */}
        <path d="M40 54a20 20 0 0 1 40 0" stroke="#1e293b" strokeWidth="3.5" fill="none" strokeLinecap="round" />
        <rect x="36" y="52" width="7" height="12" rx="3" fill="#1e293b" />
        <path d="M40 64q2 10 13 11" stroke="#1e293b" strokeWidth="3" fill="none" strokeLinecap="round" />
        <circle cx="55" cy="75" r="3" fill="#1e293b" />
      </svg>
      {thinking && (
        <span className="absolute -right-1 top-1 flex gap-1 rounded-full bg-white px-2 py-1 shadow" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500" style={{ animationDelay: `${i * 150}ms` }} />
          ))}
        </span>
      )}
    </div>
  );

type Stage = 'lobby' | 'interview' | 'result';
type PermState = 'idle' | 'prompt' | 'requesting' | 'granted' | 'denied' | 'unsupported';

export const AiInterviewerPage: React.FC = () => {
  const { user, userProfile } = useAuth() as any;
  // Logged-in interview route must never be indexed; the public,
  // indexable page is /ai-interviewer.
  React.useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    const previousTitle = document.title;
    document.title = 'AI Interviewer | KaizenQ';
    return () => { meta.remove(); document.title = previousTitle; };
  }, []);
  const [stage, setStage] = useState<Stage>('lobby');
  const [resumeText, setResumeText] = useState('');
  // What Ananya calls this student. Null = suggestion from logged-in profile
  // or resume; the student can correct it in the lobby and that always wins.
  const [callNameEdit, setCallNameEdit] = useState<string | null>(null);
  const [skillsEdit, setSkillsEdit] = useState<string | null>(null);
  const [projectsEdit, setProjectsEdit] = useState<string | null>(null);
  const [achievementsEdit, setAchievementsEdit] = useState<string | null>(null);
  const [experienceEdit, setExperienceEdit] = useState<string | null>(null);
  const [educationEdit, setEducationEdit] = useState<string | null>(null);
  const [strengthsEdit, setStrengthsEdit] = useState<string | null>(null);
  const resetProfileEdits = () => {
    setSkillsEdit(null); setProjectsEdit(null); setAchievementsEdit(null);
    setExperienceEdit(null); setEducationEdit(null); setStrengthsEdit(null);
  };
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [role, setRole] = useState<InterviewRole>('ai-engineer');
  const [level, setLevel] = useState<InterviewLevel>('beginner');
  const [questions, setQuestions] = useState<InterviewQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [scores, setScores] = useState<AnswerScore[]>([]);
  const [showExplain, setShowExplain] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [listening, setListening] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [aiState, setAiState] = useState<'idle' | 'greeting' | 'asking' | 'listening' | 'thinking' | 'feedback' | 'closing'>('idle');
  const followUpsDoneRef = useRef<Set<string>>(new Set());
  const engineRef = useRef<AdaptiveEngine | null>(null);
  const [adaptiveNote, setAdaptiveNote] = useState('');
  const [voiceNote, setVoiceNote] = useState('');
  const [heardText, setHeardText] = useState('');
  const [speechRateScale, setSpeechRateScale] = useState(1);
  const [deviceVoices, setDeviceVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState<string>(() => {
    try { return localStorage.getItem('kaizenq-ananya-voice') || ''; } catch { return ''; }
  });
  const selectedVoiceRef = useRef(selectedVoiceURI);
  selectedVoiceRef.current = selectedVoiceURI;
  const [submitting, setSubmitting] = useState(false);
  // Camera / mic / location (local only)
  const [cameraOn, setCameraOn] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [camStuck, setCamStuck] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [camPerm, setCamPerm] = useState<PermState>('idle');
  const [micPerm, setMicPerm] = useState<PermState>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [locationText, setLocationText] = useState('');
  const [locPerm, setLocPerm] = useState<PermState>('idle');
  const [camNote, setCamNote] = useState('');
  const [micNote, setMicNote] = useState('');
  // Anti-cheat: tab switch / camera off -> warning + 4:00 countdown.
  const [violations, setViolations] = useState(0);
  const [warning, setWarning] = useState<{ reason: string; secondsLeft: number } | null>(null);
  const [incomplete, setIncomplete] = useState('');
  const [sharing, setSharing] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const recognitionRef = useRef<Recognition | null>(null);
  const autoListenRef = useRef(false);
  const listeningRef = useRef(false);
  const speakingRef = useRef(false);
  const fatalVoiceRef = useRef(false);
  const restartCountRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const micSuspendedRef = useRef(false);
  const startListeningRef = useRef<() => void>(() => undefined);
  const answerRef = useRef('');
  const voiceOnRef = useRef(true);
  const rateScaleRef = useRef(1);
  const chatHistoryRef = useRef<ChatTurn[]>([]);
  // Safe local learning/memory: this browser only, per logged-in user.
  // Name/language/likes/topics + phrasing preference. Nothing uploaded.
  const memoryUserKey = user?.uid || 'guest';
  const [ananyaMemory, setAnanyaMemory] = useState<AnanyaMemory>(() => emptyMemory());
  const memoryRef = useRef<AnanyaMemory>(emptyMemory());
  const llmConfiguredRef = useRef(false);
  const lastReplyRef = useRef<{ category: string; variant: number }>({ category: '', variant: 0 });
  const trailingChatTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const answerStartRef = useRef<number | null>(null);
  const submitAnswerRef = useRef<() => void>(() => undefined);
  const lastChatHandledRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const handleConversationRef = useRef<(intent: any, transcript: string) => Promise<void>>(
    async () => undefined);
  React.useEffect(() => {
    const loaded = loadAnanyaMemory(memoryUserKey);
    memoryRef.current = loaded;
    setAnanyaMemory(loaded);
  }, [memoryUserKey]);
  React.useEffect(() => {
    // Know once whether a real LLM is configured on the free backend, so
    // unknown chat never waits on a not-found reply. Local brain is instant.
    void checkAnanyaLlmConfigured().then((ok) => { llmConfiguredRef.current = ok; });
  }, []);
  const answerBaseRef = useRef('');
  const streamRef = useRef<MediaStream | null>(null);
  const requestOneRef = useRef<(kind: 'video' | 'audio') => Promise<boolean>>(async () => false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelTimerRef = useRef<number | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const pickerOpenRef = useRef(false);
  const warningRef = useRef<{ reason: string; secondsLeft: number } | null>(null);
  const stageRef = useRef<Stage>('lobby');
  stageRef.current = stage;
  answerRef.current = answer;
  voiceOnRef.current = voiceOn;
  rateScaleRef.current = speechRateScale;
  warningRef.current = warning;

  const parsedProfile = useMemo(() => extractResumeProfile(resumeText), [resumeText]);
  // User confirms/edits extracted resume items before joining.
  const profile = useMemo(() => ({
    skills: skillsEdit === null ? parsedProfile.skills
      : skillsEdit.split(',').map((s) => s.trim()).filter(Boolean),
    projects: projectsEdit === null ? parsedProfile.projects
      : projectsEdit.split(',').map((s) => s.trim()).filter(Boolean),
    achievements: achievementsEdit === null ? parsedProfile.achievements
      : achievementsEdit.split(';').map((s) => s.trim()).filter(Boolean),
    experience: experienceEdit === null ? parsedProfile.experience
      : parseExperience(experienceEdit),
    education: educationEdit === null ? parsedProfile.education
      : parseEducation(educationEdit),
    strengths: strengthsEdit === null ? parsedProfile.strengths
      : strengthsEdit.split(',').map((s) => s.trim()).filter(Boolean),
  }), [parsedProfile, skillsEdit, projectsEdit, achievementsEdit, experienceEdit, educationEdit, strengthsEdit]);
  // Actual user's name only: logged-in profile (fullName/name/displayName),
  // else the uploaded resume's name, else no name. Never a default name.
  const suggestedCallName = resolveCandidateName(
    userProfile?.fullName, userProfile?.name, user?.displayName,
    extractResumeName(resumeText), ananyaMemory.callName,
  );
  const candidateName = callNameEdit === null
    ? suggestedCallName
    : spokenFirstName(callNameEdit);
  const current = questions[index];
  const summary = useMemo(
    () => (stage === 'result' ? summarise(questions, scores) : null),
    [stage, questions, scores],
  );
  const micOnlyMode = !cameraOn && camPerm === 'unsupported';
  const sttSupported = typeof window !== 'undefined'
    && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const say = useCallback((text: string, state: typeof aiState = 'asking') => {
    // Never listen while Ananya speaks (avoids hearing her own voice).
    try { recognitionRef.current?.stop(); } catch { /* already stopped */ }
    listeningRef.current = false;
    setListening(false);
    setAiState(state);
    setAiSpeaking(true);
    speakingRef.current = true;
    speak(text, () => {
      speakingRef.current = false;
      setAiSpeaking(false);
      setAiState('listening');
      // Normal conversation: after Ananya finishes, listen again so the
      // candidate can just speak (hello / repeat / answer) without hunting
      // for a button. First tap on Join/Talk gives the browser gesture.
      if (stageRef.current === 'interview' && voiceOnRef.current && autoListenRef.current && !fatalVoiceRef.current) {
        window.setTimeout(() => startListeningRef.current(), 350);
      }
    }, selectedVoiceRef.current || undefined, rateScaleRef.current);
  }, []);
  const askCurrent = useCallback((qs: InterviewQuestion[], i: number, voice: boolean) => {
    if (voice && qs[i]) say(`Question ${i + 1}. ${qs[i].question}`);
  }, [say]);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (levelTimerRef.current) window.clearInterval(levelTimerRef.current);
    levelTimerRef.current = null;
    audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    setMicLevel(0);
  }, []);

  useEffect(() => () => {
    stopSpeaking();
    recognitionRef.current?.stop();
    stopStream();
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
  }, [stopStream]);

  // Load device voices (async on Android) and keep list fresh.
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const refresh = () => setDeviceVoices(synth.getVoices());
    refresh();
    synth.addEventListener?.('voiceschanged', refresh);
    loadVoices().then(setDeviceVoices).catch(() => undefined);
    return () => synth.removeEventListener?.('voiceschanged', refresh);
  }, []);

  // Live permission state: if user fixes a blocked permission in Chrome
  // site settings, status updates automatically and we retry once.
  useEffect(() => {
    if (!navigator.permissions?.query) return;
    let alive = true;
    const watch = (name: string, apply: (st: PermState) => void, retry?: () => void) => {
      navigator.permissions.query({ name: name as PermissionName })
        .then((status) => {
          if (!alive) return;
          const sync = () => {
            // Query is only a hint (Permissions-Policy/header or stale
            // state can report denied). Never stick UI at Blocked from
            // query alone; a user tap always tries getUserMedia.
            if (status.state === 'granted') { apply('granted'); retry?.(); }
            else apply('prompt');
          };
          status.onchange = sync;
          if (status.state === 'prompt' || status.state === 'denied') apply('prompt');
        })
        .catch(() => undefined);
    };
    watch('camera', setCamPerm, () => { if (!streamRef.current?.getVideoTracks().length) void requestOneRef.current('video'); });
    watch('microphone', setMicPerm, () => { if (!streamRef.current?.getAudioTracks().length) void requestOneRef.current('audio'); });
    watch('geolocation', setLocPerm);
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Returning from Chrome site settings: clear stale Blocked so Retry
  // is a fresh getUserMedia attempt, and auto-retry granted devices.
  useEffect(() => {
    const recheck = () => {
      if (document.hidden) return;
      setCamPerm((v) => (v === 'denied' ? 'prompt' : v));
      setMicPerm((v) => (v === 'denied' ? 'prompt' : v));
      setLocPerm((v) => (v === 'denied' ? 'prompt' : v));
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => { window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, []);

  // Attach self-view: VIDEO TRACK ONLY. The combined stream also carries
  // the mic audio track, and React's muted attribute does not reliably
  // set the muted property — Android Chrome then blocks play() as
  // autoplay-with-sound and the PiP stays black even though camera
  // permission was granted. Force muted/playsInline as properties and
  // retry play on loadedmetadata/canplay.
  const attachSelfView = useCallback((el?: HTMLVideoElement | null) => {
    const video = el || videoRef.current;
    const track = streamRef.current?.getVideoTracks()[0];
    if (!video || !track) return;
    track.enabled = true;
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    const currentStream = video.srcObject as MediaStream | null;
    if (!currentStream || currentStream.getVideoTracks()[0] !== track
      || currentStream.getAudioTracks().length) {
      video.srcObject = new MediaStream([track]);
    }
    const tryPlay = () => { void video.play().catch(() => undefined); };
    video.onloadedmetadata = tryPlay;
    video.oncanplay = tryPlay;
    video.onplaying = () => { setVideoReady(true); setCamStuck(false); };
    tryPlay();
  }, []);
  const selfVideoRef = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el) attachSelfView(el);
  }, [attachSelfView]);
  useEffect(() => { attachSelfView(); }, [cameraOn, stage, sharing, attachSelfView]);
  // Frame check: granted camera but no frames in 3s = stuck black PiP.
  // Show a clear retry instead of silent black (site bug, not the phone).
  useEffect(() => {
    if (!cameraOn) { setVideoReady(false); setCamStuck(false); return; }
    const t = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.videoWidth === 0 || v.readyState < 2) {
        attachSelfView();
        window.setTimeout(() => {
          const v2 = videoRef.current;
          if (!v2 || v2.videoWidth === 0) setCamStuck(true);
        }, 1500);
      }
    }, 3000);
    return () => window.clearTimeout(t);
  }, [cameraOn, stage, attachSelfView]);
  const retryCamera = async () => {
    setCamStuck(false); setVideoReady(false);
    streamRef.current?.getVideoTracks().forEach((t) => { t.stop(); streamRef.current?.removeTrack(t); });
    if (videoRef.current) videoRef.current.srcObject = null;
    const ok = await requestOneRef.current('video');
    if (ok) window.setTimeout(() => attachSelfView(), 100);
  };
  useEffect(() => {
    if (sharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
      void screenVideoRef.current.play().catch(() => undefined);
    }
  }, [sharing]);

  const startMicLevel = (stream: MediaStream) => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      audioCtxRef.current = ctx;
      void ctx.resume().catch(() => undefined);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      levelTimerRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((s, v) => s + v, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 1.6)));
      }, 120);
    } catch { /* level meter is best-effort */ }
  };

  const startWarning = useCallback((reason: string) => {
    if (stageRef.current !== 'interview' || warningRef.current) return;
    setViolations((v) => v + 1);
    setWarning({ reason, secondsLeft: 240 });
    stopSpeaking();
    setAiSpeaking(false);
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const clearWarning = useCallback(() => setWarning(null), []);

  // Countdown: auto-quit at 0 with incomplete note.
  useEffect(() => {
    if (!warning) return;
    if (warning.secondsLeft <= 0) {
      setWarning(null);
      setIncomplete(
        `Interview auto-quit: ${warning.reason} was not fixed within 4 minutes.`,
      );
      setStage('result');
      return;
    }
    const t = window.setTimeout(
      () => setWarning((w) => (w ? { ...w, secondsLeft: w.secondsLeft - 1 } : w)),
      1000,
    );
    return () => window.clearTimeout(t);
  }, [warning]);

  // Tab switch detection (screenshare picker must not false-trigger).
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        if (!pickerOpenRef.current) startWarning('Tab switched / interview tab hidden');
      } else if (warningRef.current?.reason.startsWith('Tab switched')) {
        clearWarning(); // back within 4 minutes: auto-continue
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [startWarning, clearWarning]);

  // Camera track muted/ended during interview.
  const watchCameraTrack = useCallback((stream: MediaStream) => {
    stream.getVideoTracks().forEach((track) => {
      track.onmute = () => startWarning('Camera turned off / blocked');
      track.onended = () => startWarning('Camera turned off / blocked');
      track.onunmute = () => {
        if (warningRef.current?.reason.startsWith('Camera')) clearWarning();
      };
    });
  }, [startWarning, clearWarning]);

  // Request camera and mic SEPARATELY: a camera-less laptop must still
  // get mic (mic-only mode), and a blocked mic must not kill the camera.
  // Combined getUserMedia({video,audio}) fails as a whole if either fails.
  const requestOne = async (kind: 'video' | 'audio'): Promise<boolean> => {
    if (!window.isSecureContext) {
      const msg = 'Camera/mic need HTTPS. Open https://www.kaizenq.in/dashboard/ai-interviewer';
      if (kind === 'video') { setCamPerm('denied'); setCamNote(msg); } else { setMicPerm('denied'); setMicNote(msg); }
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      if (kind === 'video') { setCamPerm('unsupported'); setCamNote('Camera not supported in this browser. Use Chrome.'); }
      else { setMicPerm('unsupported'); setMicNote('Microphone not supported in this browser. Use Chrome or type answers.'); }
      return false;
    }
    if (kind === 'video') { setCamPerm('requesting'); setCamNote(''); } else { setMicPerm('requesting'); setMicNote(''); }
    const { stream, failure } = await requestMediaWithFallback(
      kind,
      (c) => navigator.mediaDevices.getUserMedia(c),
      window.isSecureContext,
    );
    if (!stream) {
      const state: PermState = failure?.kind === 'no-device' || failure?.kind === 'unsupported' ? 'unsupported' : 'denied';
      const note = failure?.kind === 'denied'
        ? 'Chrome blocked this site. Tap tune/lock icon beside address bar → Permissions → Camera/Microphone → Allow, then tap Retry.'
        : failure?.message || 'Could not start device. Tap Retry.';
      if (kind === 'video') { setCamPerm(state); setCameraOn(false); setCamNote(note); }
      else { setMicPerm(state); setMicOn(false); setMicNote(note); }
      return false;
    }
    if (!streamRef.current) streamRef.current = new MediaStream();
    stream.getTracks().forEach((track) => {
      streamRef.current!.getTracks().filter((x) => x.kind === track.kind)
        .forEach((x) => { x.stop(); streamRef.current!.removeTrack(x); });
      streamRef.current!.addTrack(track);
      track.onended = () => {
        if (track.kind === 'video') { setCameraOn(false); setCamPerm('prompt'); }
        else { setMicOn(false); setMicPerm('prompt'); }
      };
    });
    if (kind === 'video') { setCamPerm('granted'); setCameraOn(true); setCamNote(''); }
    else { setMicPerm('granted'); setMicOn(true); setMicNote(''); startMicLevel(streamRef.current); }
    window.setTimeout(() => attachSelfView(), 50);
    watchCameraTrack(streamRef.current);
    return true;
  };
  requestOneRef.current = requestOne;
  const requestMedia = async (wantVideo: boolean, wantAudio: boolean) => {
    if (wantVideo) await requestOne('video');
    if (wantAudio) await requestOne('audio');
  };

  const toggleCamera = () => {
    if (cameraOn) {
      streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = false; });
      setCameraOn(false);
      if (stage === 'interview') startWarning('Camera turned off / blocked');
    } else if (streamRef.current?.getVideoTracks().length) {
      streamRef.current.getVideoTracks().forEach((t) => { t.enabled = true; });
      setCameraOn(true);
      if (warning?.reason.startsWith('Camera')) clearWarning();
    } else {
      void requestOne('video').then((ok) => {
        if (ok && warningRef.current?.reason.startsWith('Camera')) clearWarning();
      });
    }
  };

  const stopSharing = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setSharing(false);
  }, []);

  const toggleSharing = async () => {
    if (sharing) { stopSharing(); return; }
    const md = navigator.mediaDevices as any;
    if (!md?.getDisplayMedia) {
      setShareNote('Screen share is not supported on this phone/browser. Use a laptop Chrome for screen share. Interview continues normally.');
      return;
    }
    pickerOpenRef.current = true;
    try {
      const stream: MediaStream = await md.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = stream;
      setSharing(true);
      setShareNote('');
      stream.getVideoTracks().forEach((t) => { t.onended = () => stopSharing(); });
      window.setTimeout(() => {
        if (screenVideoRef.current) screenVideoRef.current.srcObject = stream;
      }, 50);
    } catch {
      setShareNote('Screen share cancelled or blocked. Interview continues normally.');
    } finally {
      // Keep picker guard briefly so visibilitychange from the picker
      // does not count as a tab-switch violation.
      window.setTimeout(() => { pickerOpenRef.current = false; }, 1500);
    }
  };
  const toggleMic = () => {
    if (micOn) {
      streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
      setMicOn(false);
    } else if (streamRef.current?.getAudioTracks().length) {
      streamRef.current.getAudioTracks().forEach((t) => { t.enabled = true; });
      setMicOn(true);
    } else {
      void requestMedia(false, true);
    }
  };

  const requestLocation = () => {
    if (!('geolocation' in navigator)) { setLocPerm('unsupported'); return; }
    setLocPerm('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocPerm('granted');
        // Shown only to the user on this screen. Never uploaded/stored.
        setLocationText(
          `${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)}`,
        );
      },
      (err) => setLocPerm(err.code === err.PERMISSION_DENIED ? 'denied' : 'prompt'),
      { timeout: 10000 },
    );
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setFileError('');
    if (file.size > 5 * 1024 * 1024) {
      setFileError('Resume file is too large (max 5 MB). Please upload a smaller PDF or paste the text below.');
      return;
    }
    if (/\.(docx?|odt|rtf)$/i.test(file.name)) {
      setFileError('Word files are not supported here. Please save/export your resume as PDF, or paste the text below.');
      return;
    }
    if (!/\.(pdf|txt|md)$/i.test(file.name)) {
      setFileError('Please upload a PDF or text (.txt/.md) resume, or paste the text below.');
      return;
    }
    try {
      const text = file.name.toLowerCase().endsWith('.pdf')
        ? await extractPdfText(file)
        : await file.text();
      if (text.trim().length < 40) {
        setFileError('Could not read text from this file. Please paste your resume text below.');
      } else {
        setResumeText(text);
        resetProfileEdits();
      }
    } catch {
      setFileError('Could not read this file. Please paste your resume text below.');
    }
  };

  const joinInterview = () => {
    const qs = buildInterview(role, level, profile);
    setQuestions(qs);
    setScores([]);
    setIndex(0);
    setAnswer('');
    setShowExplain(false);
    setViolations(0);
    setWarning(null);
    setIncomplete('');
    setStage('interview');
    stageRef.current = 'interview';
    autoListenRef.current = voiceOn;
    fatalVoiceRef.current = false;
    followUpsDoneRef.current = new Set();
    // ML + RL adaptive engine (contextual bandit). Q-values persist locally.
    let savedQ = {};
    const qKey = `kaizenq_interviewer_qtable_${memoryUserKey}`;
    try { savedQ = JSON.parse(localStorage.getItem(qKey) || '{}'); } catch { savedQ = {}; }
    // Deterministic per-user seed: same user + same answers = same path.
    let seed = 42;
    for (const ch of memoryUserKey) seed = (seed * 31 + ch.charCodeAt(0)) % 100000;
    engineRef.current = new AdaptiveEngine({ seed, qTable: savedQ });
    setAdaptiveNote(profile.skills.length ? `Resume skills found: ${profile.skills.join(', ')}. Adaptive engine on: ML scoring + RL question selection.` : 'No resume skills found — role questions only. Adaptive engine on: ML scoring + RL question selection.');
    if (voiceOn && qs[0]) {
      say(
        `Hello${candidateName ? ` ${candidateName}` : ''}, and a very warm welcome. I am ${INTERVIEWER_NAME}, your KaizenQ interviewer. ` +
        `Please relax and be comfortable. I have gone through your resume, and I will ask you ${qs.length} questions for the ${ROLES.find((r) => r.id === role)?.label || 'selected'} role, one by one. ` +
        `Please answer in your own simple words, just like a real interview. Shall we begin? ${qs[0].question}`,
        'greeting',
      );
    }
  };

  const endInterview = () => {
    autoListenRef.current = false;
    stopSpeaking();
    speakingRef.current = false;
    setAiSpeaking(false);
    recognitionRef.current?.stop();
    setListening(false);
    setWarning(null);
    setStage(scores.length ? 'result' : 'lobby');
  };

  // "Ask questions based on my resume" is a command, never a scored
  // answer: skip the current (generic/follow-up) question and move to the
  // next resume-cited question, rebuilding from the resume if needed.
  const switchToResumeQuestion = () => {
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    setAnswer(''); answerRef.current = '';
    setHeardText(''); setShowExplain(false);
    let qs = questions;
    let next = qs.findIndex((item, i) => i > index && item.source !== 'role'
      && !item.id.endsWith('-followup'));
    if (next === -1) {
      const rebuilt = buildInterview(role, level, profile)
        .filter((item) => !questions.slice(0, index + 1).some((done) => done.id === item.id));
      if (rebuilt.length) {
        qs = [...questions.slice(0, index + 1), ...rebuilt];
        setQuestions(qs);
        next = index + 1;
      }
    }
    autoListenRef.current = voiceOn;
    if (next === -1 || !qs[next]) {
      const text = 'I have covered the questions from your resume. Let us continue with this one.';
      setVoiceNote(`Ananya: ${text} ${current?.question || ''}`);
      if (voiceOn) say(`${text} ${current?.question || ''}`, 'feedback');
      return;
    }
    setIndex(next);
    const text = `Sure${candidateName ? `, ${candidateName}` : ''}. I will ask from your resume only. ${qs[next].question}`;
    setVoiceNote(`Ananya: ${text}`);
    if (voiceOn) say(text, 'feedback');
  };

  const submitAnswer = () => {
    if (!current || submitting) return;
    if (isResumeQuestionsCommand(answer.trim())) { switchToResumeQuestion(); return; }
    // Typed normal conversation ("bagunnava", "my village...") is chat with
    // Ananya, never a scored answer.
    const typed = answer.trim();
    const trailingTyped = extractTrailingAnanyaChat(typed);
    if (trailingTyped) {
      setAnswer(trailingTyped.answerText); answerRef.current = trailingTyped.answerText;
      void handleConversationRef.current(trailingTyped.intent, trailingTyped.chatText);
      return;
    }
    if (typed.split(/\s+/).filter(Boolean).length <= 18
      && scoreAnswer(current, typed).matched.length === 0
      && (detectConversationIntent(typed) || dailyChatReply(typed, {}, 0)
        || isGeneralChat(typed) || looksLikeChat(typed))) {
      setAnswer(''); answerRef.current = '';
      void handleConversationRef.current(detectConversationIntent(typed), typed);
      return;
    }
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    setSubmitting(true);
    autoListenRef.current = false;
    stopSpeaking();
    speakingRef.current = false;
    try { recognitionRef.current?.stop(); } catch { /* noop */ }
    listeningRef.current = false;
    setListening(false);
    setHeardText('');
    setAiState('thinking');
    const submittedAnswer = answerRef.current || answer;
    const answerDurationSec = answerStartRef.current ? (Date.now() - answerStartRef.current) / 1000 : undefined;
    answerStartRef.current = null;
    const commText = communicationFeedback(submittedAnswer, answerDurationSec);
    const result = scoreAnswer(current, submittedAnswer);
    // Realistic follow-up: one gentle follow-up when a key point is missing.
    const missingPoint = result.missing[0];
    const canFollowUp = missingPoint
      && result.score >= 2 && result.score < 7
      && !current.id.endsWith('-followup')
      && !followUpsDoneRef.current.has(current.id);
    window.setTimeout(() => {
      const nextScores = [...scores, result];
      setScores(nextScores);
      if (canFollowUp) {
        followUpsDoneRef.current.add(current.id);
        const followUp = resumeFollowUp(current, result.missing);
        const nextQuestions = [
          ...questions.slice(0, index + 1), followUp, ...questions.slice(index + 1),
        ];
        setQuestions(nextQuestions);
        setIndex(index + 1);
        setAnswer(''); answerRef.current = '';
        setShowExplain(false);
        autoListenRef.current = voiceOn;
        setSubmitting(false);
        const followUpText = `${commText} Thank you${candidateName ? `, ${candidateName}` : ''}. Your score for this answer is ${result.score} out of 10. ${followUp.question}`;
        setVoiceNote(`Ananya: ${followUpText}`);
        if (voiceOn) say(followUpText, 'feedback');
        return;
      }
      if (index + 1 >= questions.length) {
        autoListenRef.current = false;
        if (voiceOn) {
          say('Thank you, that was my last question. You did well to complete the interview. Please take a look at your result and the topics to improve. All the best for your preparation.', 'closing');
        }
        setStage('result');
      } else {
        // RL: reward from score, choose easier/same/harder, reorder rest.
        const engine = engineRef.current;
        let ordered = questions;
        if (engine) {
          const avg = nextScores.reduce((sum, x) => sum + x.score, 0) / nextScores.length;
          const state = engine.stateFor(current.topic, avg);
          const action = engine.chooseAction(state);
          engine.update(state, action, engine.rewardFor(result.score, submittedAnswer.length));
          try {
            localStorage.setItem(`kaizenq_interviewer_qtable_${memoryUserKey}`, JSON.stringify(engine.qTable));
          } catch { /* storage optional */ }
          const remaining = engine.orderRemaining(
            questions.slice(index + 1), questionDifficulty(current), action,
          );
          ordered = [...questions.slice(0, index + 1), ...remaining];
          setQuestions(ordered);
          setAdaptiveNote(
            `Adaptive engine (ML + RL): your score ${result.score}/10, next question level: ${action}.`,
          );
        }
        const next = index + 1;
        setIndex(next);
        setAnswer(''); answerRef.current = '';
        setShowExplain(false);
        autoListenRef.current = voiceOn;
        const ackText = `${commText} Your score for this answer is ${result.score} out of 10. ${result.score >= 7 ? `That is a clear answer, thank you${candidateName ? `, ${candidateName}` : ''}.` : result.score >= 4 ? `Thank you${candidateName ? `, ${candidateName}` : ''}, that gives me a good picture.` : `Thank you${candidateName ? `, ${candidateName}` : ''}. Let us move to the next one.`} ${ordered[next].question}`;
        setVoiceNote(`Ananya: ${ackText}`);
        if (voiceOn) say(ackText, 'feedback');
      }
      setSubmitting(false);
    }, 900); // brief thinking pause, like a real interviewer
  };

  submitAnswerRef.current = submitAnswer;
  const switchToResumeQuestionRef = useRef(switchToResumeQuestion);
  switchToResumeQuestionRef.current = switchToResumeQuestion;
  // Silence detection: after a real spoken answer, if the candidate stops
  // talking for 5 seconds Ananya acknowledges out loud and asks the next
  // question herself — she must never sit calm/silent waiting for a tap.
  const armSilenceTimer = () => {
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = window.setTimeout(() => {
      const words = answerRef.current.trim().split(/\s+/).filter(Boolean).length;
      if (stageRef.current === 'interview' && listeningRef.current
        && !speakingRef.current && words >= 8) {
        setVoiceNote('Ananya: Thank you, I heard your answer.');
        submitAnswerRef.current();
      }
    }, 5000);
  };

  // Android Chrome: holding a getUserMedia audio track can make
  // SpeechRecognition fail with audio-capture. Release the mic track while
  // listening; restore it when listening fully stops.
  const suspendMicTrack = () => {
    const tracks = streamRef.current?.getAudioTracks() || [];
    if (tracks.length) {
      tracks.forEach((t) => { t.stop(); streamRef.current?.removeTrack(t); });
      micSuspendedRef.current = true;
    }
  };
  const restoreMicTrack = () => {
    if (!micSuspendedRef.current) return;
    micSuspendedRef.current = false;
    void requestMedia(false, true);
  };

  const handleConversation = async (
    intent: ReturnType<typeof detectConversationIntent>, transcript: string,
  ) => {
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    setHeardText('');
    if (intent === 'explain' || intent === 'dont-understand') setShowExplain(true);
    if (intent === 'slower') { setSpeechRateScale(0.78); rateScaleRef.current = 0.78; }
    const turn = chatHistoryRef.current.length;
    const statedName = extractStatedName(transcript);
    if (statedName) setCallNameEdit(statedName);
    const effectiveName = statedName || candidateName;
    // Learn locally from this turn: language style, stated likes/from-place,
    // topic, and reaction to Ananya's last phrasing. Browser-only memory.
    let mem = learnFromChat(memoryRef.current, transcript);
    if (lastReplyRef.current.category) {
      mem = learnFromReaction(mem, lastReplyRef.current.category,
        lastReplyRef.current.variant, transcript);
    }
    if (effectiveName) mem = { ...mem, callName: effectiveName };
    memoryRef.current = mem;
    setAnanyaMemory(mem);
    saveAnanyaMemory(memoryUserKey, mem);
    // Mirror the user's language: Telugish words -> Telugish reply, English
    // -> English reply; otherwise the remembered preference.
    const style = replyLanguageStyle(transcript, mem);
    const localReply = intent
      ? conversationReply(intent, {
        question: current?.question, explain: current?.explain, hint: current?.hint,
        questionNumber: index + 1, totalQuestions: questions.length,
        candidateName: effectiveName, languageStyle: style,
      })
      : dailyChatReply(transcript, {
        question: current?.question, candidateName: effectiveName,
      }, turn);
    autoListenRef.current = voiceOnRef.current;
    // Known daily chat / intents: instant local reply. Unknown common
    // conversation: general brain by meaning, instantly, in the user's
    // language style. Only when a real LLM is configured on the free
    // backend do we ask it (short timeout), with the local reply as the
    // instant fallback. Chat is never scored, never gives answer hints.
    let reply = localReply;
    if (reply) {
      lastReplyRef.current = { category: intent || 'daily', variant: 0 };
    } else {
      const general = generalChatReply(transcript, {
        question: current?.question, candidateName: effectiveName,
        memory: mem, turn,
      });
      if (llmConfiguredRef.current) {
        setAiState('thinking');
        setVoiceNote('Ananya is thinking…');
        reply = await tryAnanyaLlmReply(
          transcript, current?.question || '', chatHistoryRef.current,
          { timeoutMs: 3500, candidateName: effectiveName, languageStyle: style },
        ) || general?.reply || null;
      } else {
        reply = general?.reply || null;
      }
      if (general) {
        lastReplyRef.current = { category: general.category, variant: general.variant };
      }
      if (!reply) {
        reply = style === 'telugish'
          ? `Artham ayindi${effectiveName ? `, ${effectiveName}` : ''}, meeru cheppedi vintunnanu. Sare, mana interview ki vaddam. ${current?.question || ''}`
          : `I understand${effectiveName ? `, ${effectiveName}` : ''}, I am listening to you. Now, back to your interview. ${current?.question || ''}`;
      }
    }
    chatHistoryRef.current = [
      ...chatHistoryRef.current.slice(-6),
      { role: 'candidate' as const, text: transcript },
      { role: 'ananya' as const, text: reply },
    ];
    setVoiceNote(`Ananya: ${reply}`);
    if (voiceOnRef.current) say(reply, 'feedback');
    else setAiState('listening');
  };
  handleConversationRef.current = handleConversation;

  const startListening = () => {
    if (listeningRef.current || speakingRef.current) return;
    if (stageRef.current !== 'interview') return;
    const rec = getRecognition();
    if (!rec) {
      fatalVoiceRef.current = true;
      setVoiceNote('Voice typing is not supported in this browser. Please type your answer. Chrome on phone works best.');
      return;
    }
    stopSpeaking();
    speakingRef.current = false;
    setAiSpeaking(false);
    suspendMicTrack();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.continuous = true;
    (rec as any).maxAlternatives = 3;
    rec.onresult = (e: any) => {
      restartCountRef.current = 0;
      let interim = '';
      for (let i = e.resultIndex || 0; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = (result[0]?.transcript || '').trim();
        if (!transcript) continue;
        if (!result.isFinal) { interim += `${transcript} `; continue; }
        // Normal conversation first: short chat is answered by Ananya and
        // never put into the scored answer box.
        // Check recognition alternatives too: if any hearing of the words
        // is clear daily chat, Ananya answers it instead of scoring it.
        const alternatives = [transcript];
        for (let a = 1; a < Math.min(3, result.length || 1); a++) {
          const alt = (result[a]?.transcript || '').trim();
          if (alt) alternatives.push(alt);
        }
        if (alternatives.some((t) => isResumeQuestionsCommand(t)) && !answerRef.current.trim()) {
          try { rec.stop(); } catch { /* noop */ }
          listeningRef.current = false;
          setListening(false);
          setHeardText('');
          switchToResumeQuestionRef.current();
          return;
        }
        const chatText = alternatives.find((t) => detectConversationIntent(t)
          || dailyChatReply(t, {}, 0) || isGeneralChat(t) || looksLikeChat(t)) || transcript;
        const intent = detectConversationIntent(chatText);
        const generalChat = !intent && (!!dailyChatReply(chatText, {}, 0)
          || isGeneralChat(chatText) || looksLikeChat(chatText));
        const answerSoFar = answerRef.current.trim();
        // "...long answer... hello Ananya": split the trailing call to
        // Ananya from the answer, keep the answer, and reply out loud.
        const trailing = extractTrailingAnanyaChat(transcript);
        const nowMs = Date.now();
        const duplicateChat = lastChatHandledRef.current.text === (trailing?.chatText || chatText)
          && nowMs - lastChatHandledRef.current.at < 4000;
        if (trailing && !duplicateChat) {
          if (trailingChatTimerRef.current) window.clearTimeout(trailingChatTimerRef.current);
          lastChatHandledRef.current = { text: trailing.chatText, at: nowMs };
          try { rec.stop(); } catch { /* noop */ }
          listeningRef.current = false;
          setListening(false);
          const kept = appendTranscript(answerRef.current, trailing.answerText);
          answerRef.current = kept;
          setAnswer(kept);
          setHeardText('');
          void handleConversation(trailing.intent, trailing.chatText);
          return;
        }
        // Explicit commands (hello Ananya / repeat / explain...) always get
        // a spoken reply, even after a long answer already in the box;
        // only fuzzy general chat keeps the short-answer guard so real
        // answers are never stolen from scoring.
        if ((intent || (generalChat
          && answerSoFar.split(/\s+/).filter(Boolean).length <= 9)) && !duplicateChat) {
          if (trailingChatTimerRef.current) window.clearTimeout(trailingChatTimerRef.current);
          lastChatHandledRef.current = { text: chatText, at: nowMs };
          try { rec.stop(); } catch { /* noop */ }
          listeningRef.current = false;
          setListening(false);
          if (!answerSoFar || detectConversationIntent(answerSoFar)) {
            setAnswer(''); answerRef.current = '';
          }
          void handleConversation(intent, chatText);
          return;
        }
        if (!answerStartRef.current) answerStartRef.current = Date.now();
        const next = appendTranscript(answerRef.current, transcript);
        answerRef.current = next;
        setAnswer(next);
        setHeardText('');
        armSilenceTimer();
      }
      if (interim.trim()) {
        setHeardText(interim.trim());
        armSilenceTimer();
        // Android may keep a long utterance interim for a while; if it ends
        // with a call to Ananya and nothing more is said for 800ms, answer
        // her name instead of leaving her silent.
        const trailingInterim = extractTrailingAnanyaChat(interim.trim());
        if (trailingChatTimerRef.current) window.clearTimeout(trailingChatTimerRef.current);
        if (trailingInterim) {
          const heard = interim.trim();
          trailingChatTimerRef.current = window.setTimeout(() => {
            const nowMs = Date.now();
            if (lastChatHandledRef.current.text === trailingInterim.chatText
              && nowMs - lastChatHandledRef.current.at < 4000) return;
            lastChatHandledRef.current = { text: trailingInterim.chatText, at: nowMs };
            try { rec.stop(); } catch { /* noop */ }
            listeningRef.current = false;
            setListening(false);
            const kept = appendTranscript(answerRef.current, trailingInterim.answerText);
            answerRef.current = kept;
            setAnswer(kept);
            setHeardText('');
            void handleConversation(trailingInterim.intent, trailingInterim.chatText);
            void heard;
          }, 800);
        }
      }
    };
    rec.onerror = (e: any) => {
      const { message, fatal } = recognitionErrorMessage(e?.error || '');
      listeningRef.current = false;
      setListening(false);
      setHeardText('');
      if (fatal) { fatalVoiceRef.current = true; autoListenRef.current = false; restoreMicTrack(); }
      setVoiceNote(message);
    };
    rec.onend = () => {
      listeningRef.current = false;
      setListening(false);
      // Android Chrome ends recognition after a pause. Restart quietly a
      // few times so conversation feels continuous, unless Ananya is
      // speaking, the user stopped, or a fatal error happened.
      if (autoListenRef.current && !fatalVoiceRef.current && !speakingRef.current
        && stageRef.current === 'interview' && restartCountRef.current < 12) {
        restartCountRef.current += 1;
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = window.setTimeout(() => startListeningRef.current(), 500);
      } else if (!autoListenRef.current) {
        restoreMicTrack();
      }
    };
    recognitionRef.current = rec;
    try {
      rec.start();
      listeningRef.current = true;
      setListening(true);
      setMicOn(true);
      setAiState('listening');
      setVoiceNote('Listening… speak now. Say “hello Ananya”, “ask from my resume”, “repeat”, or just answer. Tap Stop when done, then Submit Answer.');
    } catch {
      // InvalidStateError if a previous session is still closing: retry once.
      window.setTimeout(() => {
        try {
          rec.start();
          listeningRef.current = true;
          setListening(true);
          setVoiceNote('Listening… speak now.');
        } catch {
          setVoiceNote('Could not start voice. Tap Talk to Ananya again, or type your answer.');
        }
      }, 600);
    }
  };
  startListeningRef.current = startListening;

  const toggleListening = () => {
    // Barge-in: tapping Talk while Ananya speaks stops her and listens,
    // like interrupting politely in a real conversation.
    if (speakingRef.current) {
      stopSpeaking(); speakingRef.current = false; setAiSpeaking(false);
      autoListenRef.current = true; fatalVoiceRef.current = false; restartCountRef.current = 0;
      window.setTimeout(() => startListening(), 250);
      return;
    }
    if (listeningRef.current || listening) {
      autoListenRef.current = false;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      try { recognitionRef.current?.stop(); } catch { /* noop */ }
      listeningRef.current = false;
      setListening(false);
      setHeardText('');
      restoreMicTrack();
      setVoiceNote('Listening stopped. Edit your answer if needed, then tap Submit Answer. Tap Talk to Ananya to speak again.');
      return;
    }
    autoListenRef.current = true;
    fatalVoiceRef.current = false;
    restartCountRef.current = 0;
    startListening();
  };

  const ctrlBtn = 'flex h-12 w-12 touch-manipulation items-center justify-center rounded-full shadow-sm ring-1 ring-slate-200 transition disabled:opacity-50 dark:ring-zinc-700';
  const ctrlOn = 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600';
  const ctrlOff = 'bg-red-600 text-white hover:bg-red-500';
  const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-zinc-800 dark:bg-zinc-900';
  const label = 'text-sm font-bold text-slate-800 dark:text-zinc-200';
  const inputCls = 'mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:placeholder:text-slate-600 dark:text-zinc-500 dark:focus:ring-indigo-950';

  const permStatus = (state: PermState) =>
    state === 'granted' ? 'Allowed' : state === 'denied' ? 'Blocked'
    : state === 'requesting' ? 'Asking…' : state === 'unsupported' ? 'No device'
    : 'Not allowed yet';
  const permRow = (icon: React.ReactNode, label: string, state: PermState, action: () => void, optional = false) => (
    <div className="flex items-center gap-3 py-2">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-slate-800 dark:text-zinc-100">{label}{optional && <span className="font-medium text-slate-500 dark:text-zinc-400"> (optional)</span>}</span>
        <span className={`flex items-center gap-1.5 text-xs font-semibold ${state === 'granted' ? 'text-emerald-600 dark:text-emerald-400' : state === 'denied' ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-zinc-400'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${state === 'granted' ? 'bg-emerald-500' : state === 'denied' ? 'bg-red-500' : 'bg-slate-300 dark:bg-zinc-600'}`} />
          {permStatus(state)}
        </span>
      </span>
      {state !== 'unsupported' && (
        <button type="button" onClick={action} disabled={state === 'granted' || state === 'requesting'}
          className={`min-h-11 shrink-0 touch-manipulation rounded-full px-4 py-2 text-sm font-bold transition disabled:opacity-100 ${state === 'granted' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60'}`}>
          {state === 'granted' ? 'Allowed ✓' : state === 'denied' ? 'Retry' : state === 'requesting' ? 'Asking…' : 'Allow'}
        </button>
      )}
    </div>
  );
  const anyPermDenied = camPerm === 'denied' || micPerm === 'denied';

  const selfTile = (small: boolean) => (
    <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-100 via-sky-50 to-slate-200 ring-1 ring-slate-200 dark:from-zinc-800 dark:via-zinc-800 dark:to-zinc-900 dark:ring-zinc-700 ${small ? 'h-full w-full' : 'aspect-video w-full'}`}>
      {cameraOn ? (
        <>
          <video ref={selfVideoRef} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" />
          {!videoReady && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-900/85 p-2 text-center">
              <span className="text-xs font-bold text-white">
                {camStuck ? 'Camera is on but picture is not coming. Tap retry.' : 'Camera starting…'}
              </span>
              {camStuck && (
                <button type="button" onClick={() => void retryCamera()}
                  className="min-h-11 touch-manipulation rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white">
                  Retry camera
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-indigo-600 text-2xl font-extrabold text-white">You</div>
        </div>
      )}
      <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
        {micOn ? <Mic size={12} /> : <MicOff size={12} className="text-red-600 dark:text-red-400" />} You
      </span>
      {micOn && (
        <span className="absolute bottom-2 right-2 h-1.5 w-14 overflow-hidden rounded-full bg-slate-300 dark:bg-zinc-700">
          <span className="block h-full bg-emerald-500 transition-all" style={{ width: `${micLevel}%` }} />
        </span>
      )}
    </div>
  );

  const controlBar = (
    <div className="flex flex-wrap items-center justify-center gap-3 py-3">
      <button onClick={toggleMic} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
        className={`${ctrlBtn} ${micOn ? ctrlOn : ctrlOff}`}>
        {micOn ? <Mic size={20} /> : <MicOff size={20} />}
      </button>
      <button onClick={toggleCamera} aria-label={cameraOn ? 'Turn camera off' : 'Turn camera on'}
        className={`${ctrlBtn} ${cameraOn ? ctrlOn : ctrlOff}`}>
        {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
      </button>
      <button onClick={() => setCaptionsOn(!captionsOn)} aria-label="Toggle captions"
        className={`${ctrlBtn} ${captionsOn ? 'bg-indigo-600 hover:bg-indigo-500' : ctrlOn}`}>
        {captionsOn ? <Captions size={20} /> : <CaptionsOff size={20} />}
      </button>
      {stage === 'interview' && current && (
        <button onClick={() => say(current.question)} aria-label="Repeat question"
          className={`${ctrlBtn} ${ctrlOn}`}>
          <Repeat size={20} />
        </button>
      )}
      <button onClick={() => { if (voiceOn) { autoListenRef.current = false; stopSpeaking(); speakingRef.current = false; setAiSpeaking(false); try { recognitionRef.current?.stop(); } catch { /* noop */ } listeningRef.current = false; setListening(false); } setVoiceOn(!voiceOn); }}
        aria-label={voiceOn ? 'Mute AI voice' : 'Unmute AI voice'}
        className={`${ctrlBtn} ${voiceOn ? ctrlOn : ctrlOff}`}>
        {voiceOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
      </button>
      {stage === 'interview' && (
        <button onClick={() => void toggleSharing()} aria-label={sharing ? 'Stop sharing screen' : 'Share screen'}
          className={`${ctrlBtn} ${sharing ? 'bg-indigo-600 hover:bg-indigo-500' : ctrlOn}`}>
          <MonitorUp size={20} />
        </button>
      )}
      {stage === 'interview' && (
        <button onClick={endInterview} aria-label="End interview"
          className="flex h-12 items-center gap-2 rounded-full bg-red-600 px-5 font-bold text-white transition hover:bg-red-500">
          <PhoneOff size={20} /> End
        </button>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-2 py-3 sm:px-4 sm:py-5">
      <div className="text-slate-900 dark:text-zinc-100">
        {/* Meeting header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">KaizenQ AI Interviewer</h1>
            <p className="text-xs text-slate-600 dark:text-zinc-400 sm:text-sm">
              {stage === 'lobby' ? 'Lobby — check camera, mic and resume, then join.'
                : stage === 'interview' ? `Interview in progress · Question ${index + 1} of ${questions.length}`
                : 'Interview complete'}
            </p>
          </div>
          {locationText && (
            <span className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-zinc-800 dark:text-slate-700 dark:text-zinc-300">
              <MapPin size={13} /> {locationText}
            </span>
          )}
        </div>

        {stage === 'lobby' && (
          <div className="grid gap-4 px-1 py-4 lg:grid-cols-2">
            <div>
              {selfTile(false)}
              {controlBar}
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                {(camPerm !== 'granted' || micPerm !== 'granted') && (
                  <button type="button" onClick={() => void requestMedia(camPerm !== 'granted', micPerm !== 'granted')}
                    className="my-3 min-h-12 w-full touch-manipulation rounded-full bg-indigo-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-indigo-500">
                    Enable camera &amp; mic
                  </button>
                )}
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {permRow(<Video size={17} />, 'Camera', camPerm, () => void requestOne('video'))}
                  {camNote && <p className="py-2 text-xs leading-relaxed text-red-600 dark:text-red-400">{camNote}</p>}
                  {permRow(<Mic size={17} />, 'Microphone', micPerm, () => void requestOne('audio'))}
                  {micNote && <p className="py-2 text-xs leading-relaxed text-red-600 dark:text-red-400">{micNote}</p>}
                  {permRow(<MapPin size={17} />, 'Location', locPerm, requestLocation, true)}
                </div>
                <p className="py-2 text-xs text-slate-500 dark:text-zinc-400">Location optional — interview works without it.</p>
                {anyPermDenied && (
                  <p className="border-t border-slate-100 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-zinc-800 dark:text-zinc-400">
                    Blocked in Chrome? Tap the tune/lock icon beside the address bar → <b>Permissions</b> → set to <b>Allow</b>, then tap Retry.{' '}
                    <button type="button" onClick={() => window.location.reload()} className="font-bold text-indigo-600 underline dark:text-indigo-300">Reload page</button>
                  </p>
                )}
                {micOnlyMode && (
                  <p className="border-t border-slate-100 py-2.5 text-xs text-slate-600 dark:border-zinc-800 dark:text-zinc-400">
                    <b>Mic-only mode:</b> no camera on this device — interview continues with voice + typing, noted in your result.
                  </p>
                )}
              </div>
              <p className="mt-2 px-1 text-xs text-slate-500 dark:text-zinc-500">
                Camera and location stay on your device and are not recorded. Voice typing uses your browser's speech service, and Ananya's spoken replies may use our voice server — only the question/chat text is sent for that, never your video or resume.
              </p>
              <p className="mt-1 px-1 text-xs text-slate-500 dark:text-zinc-500">
                <b className="text-slate-600 dark:text-zinc-400">Rules:</b> tab switch or camera off pauses the interview with a 4:00 countdown; return in time to continue, else it auto-quits incomplete.
              </p>
            </div>

            <div className={`${card} space-y-4`}>
              <div>
                <label className={label}>Ananya will call you</label>
                <input value={callNameEdit ?? suggestedCallName}
                  onChange={(e) => setCallNameEdit(e.target.value)}
                  className={inputCls} placeholder="Your name (optional)"
                  aria-label="Name Ananya should call you" autoComplete="given-name" />
                <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                  Taken from your KaizenQ profile or resume. Change it if this is
                  not your name — Ananya will use exactly this name. Leave it
                  empty and she will not use any name.
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                  Ananya learns your language style (Telugish / English), name and
                  likes while talking, and remembers them on this device only.
                  Chat text may be sent to our AI server for a reply; your
                  resume and video are not.
                  {ananyaMemory.chatCount > 0 && (
                    <> Remembered from {ananyaMemory.chatCount} chats
                      {ananyaMemory.languageStyle
                        ? ` · your style: ${ananyaMemory.languageStyle}` : ''}.{' '}
                      <button type="button"
                        onClick={() => {
                          clearAnanyaMemory(memoryUserKey);
                          const fresh = emptyMemory();
                          memoryRef.current = fresh; setAnanyaMemory(fresh);
                        }}
                        className="font-bold text-indigo-600 underline dark:text-indigo-300">
                        Forget me
                      </button>
                    </>
                  )}
                </p>
              </div>
              <div>
                <label className={label}>1. Your resume (PDF or text file, max 5 MB — Word/DOCX not supported)</label>
                <label className="mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-500/60 dark:bg-indigo-950/40 dark:text-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/60">
                  <Upload size={16} /> {fileName || 'Upload resume'}
                  <input type="file" accept=".pdf,.txt,.md" className="hidden"
                    onChange={(e) => void onFile(e.target.files?.[0])} />
                </label>
                {fileError && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{fileError}</p>}
                <textarea value={resumeText} onChange={(e) => { setResumeText(e.target.value); resetProfileEdits(); }} rows={5}
                  placeholder="…or paste your resume text here (skills and projects)"
                  className={inputCls} />
                {resumeText.trim().length >= 40 && (
                  <div className="mt-3 space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-500/40 dark:bg-emerald-950/30">
                    <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      Resume read correct ga. Check chesi, tappu unte edit cheyi:
                    </p>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Skills (comma tho separate cheyi)
                      <input value={skillsEdit ?? parsedProfile.skills.join(', ')}
                        onChange={(e) => setSkillsEdit(e.target.value)}
                        className={inputCls} placeholder="Python, React, RAG" />
                    </label>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Projects (comma tho separate cheyi)
                      <input value={projectsEdit ?? parsedProfile.projects.join(', ')}
                        onChange={(e) => setProjectsEdit(e.target.value)}
                        className={inputCls} placeholder="KaizenQ LMS, CampusRAG Tutor" />
                    </label>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Achievement (semicolon tho separate cheyi)
                      <input value={achievementsEdit ?? (parsedProfile.achievements || []).join('; ')}
                        onChange={(e) => setAchievementsEdit(e.target.value)}
                        className={inputCls} placeholder="Finalist — UIDAI Data Science Hackathon" />
                    </label>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Experience (Role — Company (years))
                      <input value={experienceEdit ?? formatExperience(parsedProfile.experience?.[0])}
                        onChange={(e) => setExperienceEdit(e.target.value)}
                        className={inputCls} placeholder="AI Engineer — Shaivika Groups (2 years)" />
                    </label>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Education / Graduation
                      <input value={educationEdit ?? formatEducation(parsedProfile.education?.[0])}
                        onChange={(e) => setEducationEdit(e.target.value)}
                        className={inputCls} placeholder="B.Tech CSE — College (Expected 2027)" />
                    </label>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-zinc-400">
                      Strengths (comma tho separate cheyi)
                      <input value={strengthsEdit ?? (parsedProfile.strengths || []).join(', ')}
                        onChange={(e) => setStrengthsEdit(e.target.value)}
                        className={inputCls} placeholder="Team leadership, Mentoring" />
                    </label>
                    <p className="text-xs text-slate-600 dark:text-zinc-400">
                      Questions skills, projects, achievement, experience,
                      graduation mariyu strengths meeda adugutundi.
                    </p>
                  </div>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={label}>2. Target role</label>
                  <select value={role} onChange={(e) => setRole(e.target.value as InterviewRole)} className={inputCls}>
                    {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className={label}>3. Your level</label>
                  <select value={level} onChange={(e) => setLevel(e.target.value as InterviewLevel)} className={inputCls}>
                    <option value="beginner">Beginner (6 questions)</option>
                    <option value="intermediate">Intermediate (8 questions)</option>
                    <option value="advanced">Advanced (10 questions)</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-zinc-300">
                <input type="checkbox" checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)} />
                Voice ON — AI speaks questions, I answer by voice or typing
              </label>
              {voiceOn && (
                <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                  <label className={label}>Ananya voice — Azure Indian female if configured, else device voice below</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedVoiceURI}
                      onChange={(e) => {
                        setSelectedVoiceURI(e.target.value);
                        try { localStorage.setItem('kaizenq-ananya-voice', e.target.value); } catch { /* ignore */ }
                      }}
                      className={`${inputCls} min-w-0 flex-1`}
                      aria-label="Choose Ananya voice"
                    >
                      <option value="">
                        Auto — best Indian female{(() => { const v = pickAnanyaVoice(deviceVoices); return v ? `: ${v.name} (${v.lang})` : ' (loading voices…)'; })()}
                      </option>
                      {[...deviceVoices]
                        .sort((a, b) => voiceScore(b) - voiceScore(a))
                        .map((v) => (
                          <option key={`${v.voiceURI}-${v.lang}`} value={v.voiceURI}>
                            {v.name} ({v.lang}){FEMALE_HINT.test(`${v.name} ${v.voiceURI}`) ? ' — female' : ''}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => speak(
                        'Hello, and a very warm welcome. I am Ananya, your KaizenQ interviewer. Please relax. Let us begin.',
                        undefined,
                        selectedVoiceURI || undefined,
                      )}
                      className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500"
                    >
                      Test voice
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-zinc-400">
                    {deviceVoices.length === 0
                      ? 'Loading voices from your device… tap Test voice in a few seconds.'
                      : (() => {
                          const v = pickAnanyaVoice(deviceVoices, selectedVoiceURI || undefined);
                          const female = v && FEMALE_HINT.test(`${v.name} ${v.voiceURI || ''}`);
                          return female
                            ? `Selected voice: ${v.name} (${v.lang}). If it still sounds male, choose another female voice above and tap Test voice.`
                            : `Selected voice: ${v ? `${v.name} (${v.lang})` : 'device default'}. This device does not list a clear female voice, so Ananya uses a higher pitch. Pick any voice above to try, or install Google Text-to-Speech Indian English female voice in phone settings.`;
                        })()}
                  </p>
                </div>
              )}
              {!sttSupported && (
                <p className="text-sm text-amber-700 dark:text-amber-400">
                  Voice typing is not supported in this browser. Typing works. For voice, use Chrome.
                </p>
              )}
              <p className="text-xs text-slate-600 dark:text-zinc-500">
                Adaptive engine: ML extracts skills and scores answers; reinforcement
                learning (contextual bandit) chooses easier or harder next questions
                from your scores. It learns on this device only.
              </p>
              <button onClick={joinInterview}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-3 text-base font-extrabold text-white shadow-lg shadow-indigo-200 transition hover:from-indigo-500 hover:to-blue-500 dark:shadow-none">
                <Play size={18} /> Join Interview
              </button>
            </div>
          </div>
        )}

        {stage === 'interview' && current && (
          <div className="grid gap-4 px-1 py-4 lg:grid-cols-[1fr_340px]">
            <div>
              {/* AI interviewer tile */}
              <div className={`relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-950 via-zinc-900 to-zinc-800 ring-2 ${aiSpeaking ? 'ring-emerald-400' : 'ring-transparent'}`}>
                {sharing ? (
                  <video ref={screenVideoRef} autoPlay muted playsInline className="absolute inset-0 h-full w-full object-contain bg-black" />
                ) : (
                <div className="text-center">
                  <InterviewerAvatar speaking={aiSpeaking} listening={listening} thinking={aiState === 'thinking'} />
                  <div className="mt-3 flex items-end justify-center gap-1" aria-hidden>
                    {[0, 1, 2, 3, 4].map((i) => (
                      <span key={i}
                        className={`w-1.5 rounded-full bg-emerald-400 ${aiSpeaking ? 'animate-pulse' : 'opacity-30'}`}
                        style={{ height: `${10 + ((i * 7) % 18)}px`, animationDelay: `${i * 120}ms` }} />
                    ))}
                  </div>
                  <p className="mt-3 font-bold text-white">{INTERVIEWER_NAME}</p>
                  <p className="text-xs font-semibold text-indigo-200">{INTERVIEWER_TITLE}</p>
                  <p className="text-xs text-zinc-300">
                    {aiState === 'thinking' ? `${INTERVIEWER_NAME} is noting your answer…`
                      : aiState === 'greeting' ? `${INTERVIEWER_NAME} is welcoming you…`
                      : aiState === 'closing' ? `${INTERVIEWER_NAME} is closing the interview…`
                      : aiSpeaking ? `${INTERVIEWER_NAME} is speaking…`
                      : listening ? `${INTERVIEWER_NAME} is listening to you…`
                      : `${INTERVIEWER_NAME} is waiting for your answer`}
                  </p>
                </div>
                )}
                {sharing && (
                  <span className="absolute left-2 top-2 rounded-md bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white">
                    You are sharing your screen
                  </span>
                )}
                <span className="absolute bottom-2 left-2 rounded-md bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                  {INTERVIEWER_NAME} · {INTERVIEWER_TITLE} · {current.topic}
                </span>
                {/* Self-view picture-in-picture */}
                <div className="absolute bottom-3 right-3 h-24 w-32 sm:h-28 sm:w-40">
                  {selfTile(true)}
                </div>
              </div>

              {/* Captions bar */}
              {captionsOn && (
                <div className="mt-3 rounded-xl bg-black/70 px-4 py-3 text-center">
                  <p className="text-base font-semibold leading-snug text-white sm:text-lg">{current.question}</p>
                  {answer.trim() && (
                    <p className="mt-1 text-sm text-zinc-200">You: {answer}</p>
                  )}
                </div>
              )}
              {controlBar}
            </div>

            {shareNote && <p className="mt-1 text-center text-sm text-amber-700 dark:text-amber-400">{shareNote}</p>}
            {/* Side panel: question, explain, answer, feedback */}
            <div className={`${card} space-y-4 self-start`}>
              <span className="text-sm font-bold text-indigo-700 dark:text-indigo-400">
                Question {index + 1} / {questions.length} · {current.topic}
              </span>
              {adaptiveNote && <p className="text-xs text-slate-600 dark:text-zinc-400">{adaptiveNote}</p>}
              <p className="text-lg font-bold leading-snug">{current.question}</p>
              {!showExplain ? (
                <button onClick={() => setShowExplain(true)} className="text-sm font-bold text-indigo-700 dark:text-indigo-400">
                  Explain question
                </button>
              ) : (
                <div className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900 ring-1 ring-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-200 dark:ring-indigo-900">
                  <p>{current.explain}</p>
                  <p className="mt-1"><b>Hint:</b> {current.hint}</p>
                </div>
              )}
              {scores.length > 0 && (
                <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-800 ring-1 ring-slate-200 dark:bg-zinc-800 dark:text-zinc-100 dark:ring-zinc-700">
                  <b>Last answer: {scores[scores.length - 1].score}/10.</b> {scores[scores.length - 1].feedback}
                  {scores[scores.length - 1].matched.length > 0 && (
                    <p className="mt-1 text-emerald-700 dark:text-emerald-400">
                      Correct points: {scores[scores.length - 1].matched.join(', ')}
                    </p>
                  )}
                  {scores[scores.length - 1].missing.length > 0 && (
                    <p className="mt-1 text-amber-700 dark:text-amber-400">
                      Missing points: {scores[scores.length - 1].missing.join(', ')}
                    </p>
                  )}
                </div>
              )}
              <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={5}
                placeholder="Type your answer here, or tap Talk to Ananya and speak…"
                className={inputCls} />
              {heardText && <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900 dark:bg-sky-950/50 dark:text-sky-200">Heard: “{heardText}”</p>}
              {voiceNote && <p className="text-sm text-slate-600 dark:text-zinc-400">{voiceNote}</p>}
              <p className="text-xs text-slate-500 dark:text-zinc-400">You can talk normally: “hello Ananya”, “I am nervous”, “give me a minute”, “repeat”, “explain”, “speak slower”, “thank you”. Chat is not scored — only your submitted answer is.</p>
              <div className="flex flex-wrap gap-2">
                <button onClick={toggleListening}
                  className={`flex min-h-11 touch-manipulation items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-sm transition ${listening ? 'animate-pulse bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}>
                  {listening ? <Square size={15} /> : <Mic size={15} />}
                  {listening ? 'Listening… Stop' : 'Talk to Ananya'}
                </button>
                <button onClick={submitAnswer} disabled={submitting || answer.trim().length < 3}
                  className="flex-1 rounded-full bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500 disabled:opacity-50">
                  {submitting ? 'Checking your answer…' : index + 1 >= questions.length ? 'Submit & See Result' : 'Submit Answer'}
                </button>
              </div>
              {!sttSupported && (
                <p className="flex items-center gap-1 text-sm text-amber-700 dark:text-amber-400">
                  <MicOff size={14} /> Voice typing not supported here — typing works. Use Chrome for voice.
                </p>
              )}
            </div>
          </div>
        )}

        {stage === 'result' && summary && (
          <div className="grid gap-4 px-1 py-4 lg:grid-cols-[1fr_340px]">
            <div>
              <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-950 via-zinc-900 to-zinc-800">
                <div className="text-center">
                  <InterviewerAvatar speaking={false} listening={false} thinking={false} />
                  <p className="mt-3 font-bold text-white">{INTERVIEWER_NAME} · {INTERVIEWER_TITLE}</p>
                  <p className="font-semibold text-indigo-200">Interview complete</p>
                  <p className="text-sm text-zinc-300">Thank you. See your result panel.</p>
                </div>
                <div className="absolute bottom-3 right-3 h-24 w-32 sm:h-28 sm:w-40">{selfTile(true)}</div>
              </div>
              {controlBar}
            </div>
            <div className={`${card} space-y-4 self-start`}>
              <h2 className="text-xl font-extrabold">
                Your Score: {summary.total}/{summary.max} ({summary.percent}%)
              </h2>
              {incomplete && (
                <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-950/30 dark:text-red-300">
                  {incomplete}
                </p>
              )}
              <p className="text-sm text-slate-600 dark:text-zinc-400">
                Rule violations (tab switch / camera off): <b>{violations}</b>
              </p>
              {micOnlyMode && (
                <p className="text-sm text-slate-600 dark:text-zinc-400">
                  Mode: <b>Mic-only</b> (no camera on this device).
                </p>
              )}
              <p className="text-sm text-slate-700 dark:text-zinc-300">
                {summary.percent >= 75
                  ? 'Strong interview. Keep practising to stay sharp.'
                  : summary.percent >= 50
                    ? 'Good base. Practise the weak topics below and try again.'
                    : 'Start with the weak topics below, one by one. Then try again.'}
              </p>
              <div className="space-y-2">
                {summary.breakdown.map((b, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{b.topic}</span>
                    <span className="flex items-center gap-2">
                      <span className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-700 sm:block">
                        <span className={`block h-full ${b.score >= 6 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                          style={{ width: `${b.score * 10}%` }} />
                      </span>
                      <b>{b.score}/10</b>
                    </span>
                  </div>
                ))}
              </div>
              {summary.weakTopics.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-bold text-amber-700 dark:text-amber-400">
                    Answers kavali ante ee courses + skills nerchuko:
                  </p>
                  {[...new Map(summary.weakTopics.map((t) => {
                    const c = courseForTopic(t); return [c.slug, { topic: t, course: c }];
                  })).values()].map(({ topic, course }) => (
                    <a key={course.slug} href={`/course/${course.slug}`}
                      className="block rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm transition hover:border-indigo-400 hover:bg-indigo-50 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:bg-zinc-800">
                      <span className="font-bold text-indigo-700 dark:text-indigo-300">{course.title}</span>
                      <span className="block text-xs text-slate-600 dark:text-zinc-400">
                        For weak topic: {topic} · Skills: {course.skills.join(', ')}
                      </span>
                    </a>
                  ))}
                </div>
              )}
              <button onClick={() => { stopSpeaking(); setStage('lobby'); }}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 py-3 font-extrabold text-white transition hover:bg-indigo-500">
                <Repeat size={16} /> Practice Again
              </button>
            </div>
          </div>
        )}
      </div>
      {warning && stage === 'interview' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-6 text-center text-slate-900 shadow-2xl dark:border-red-500/50 dark:bg-zinc-950 dark:text-zinc-100">
            <h2 className="text-xl font-extrabold text-red-600 dark:text-red-400">Interview Paused — Warning</h2>
            <p className="mt-2 text-sm text-slate-700 dark:text-zinc-300">{warning.reason}.</p>
            <p className="mt-3 text-5xl font-extrabold tabular-nums">
              {Math.floor(warning.secondsLeft / 60)}:{String(warning.secondsLeft % 60).padStart(2, '0')}
            </p>
            <p className="mt-2 text-sm text-slate-600 dark:text-zinc-400">
              Return to this tab and turn camera on within 4 minutes to auto-continue.
              If time ends, interview auto-quits and is marked incomplete.
            </p>
            <p className="mt-2 text-xs text-slate-600 dark:text-zinc-500">Violations so far: {violations}</p>
            <button onClick={toggleCamera}
              className="mt-4 rounded-full bg-indigo-600 px-5 py-2.5 font-bold text-white hover:bg-indigo-500">
              Turn Camera On
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AiInterviewerPage;
