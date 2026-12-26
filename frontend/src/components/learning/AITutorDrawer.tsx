import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { askAiTutor, warmUpAiTutor, collectStudentContext, saveTutorSession, loadTutorSession, clearTutorSession, type TutorSource } from '@/services/aiTutorService';
import {
  Bot,
  X,
  Send,
  Sparkles,
  User,
  Maximize2,
  Minimize2,
  Copy,
  Check,
  Trash2,
  Bug,
  HelpCircle,
  Briefcase,
  Lightbulb,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  GraduationCap,
} from 'lucide-react';

type TutorMode = 'tutor' | 'explain_simple' | 'debug' | 'quiz' | 'interview';
type LanguageStyle = 'english' | 'simple_telugu_mix';

interface Message {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  timestamp: string;
  provider?: string;
  sources?: TutorSource[];
  followups?: string[];
  cached?: boolean;
}

interface AITutorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lessonTitle: string;
  courseTitle?: string;
  lessonContent?: string;
  courseSlug?: string;
  onOpenLesson?: (lessonId: string) => void;
}

const generateAIResponse = (userPrompt: string, courseTitle: string, lessonTitle: string, lessonContent: string): string => {
  const promptLower = userPrompt.toLowerCase();
  const courseLower = courseTitle.toLowerCase();
  
  // Rule constraint check
  const isLinuxActive = courseLower.includes('linux') || courseLower.includes('unix');
  const isGitActive = courseLower.includes('git') || courseLower.includes('github');
  
  if (promptLower.includes('explain') || promptLower.includes('summary') || promptLower.includes('what is') || promptLower.includes('help')) {
    const cleanContent = lessonContent
      .replace(/```[\s\S]*?```/g, '')
      .replace(/[#*`>-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
      
    const sentences = cleanContent.split(/[.!?]/).map(s => s.trim()).filter(s => s.length > 15);
    
    let explanation = `Here is a detailed explanation of the core concepts in **"${lessonTitle}"**:\n\n`;
    if (sentences.length > 0) {
      explanation += `💡 ${sentences[0]}.\n\n`;
      if (sentences.length > 1) {
        explanation += `🔑 **Key Principle**: ${sentences[1]}.\n\n`;
      }
      if (sentences.length > 2) {
        explanation += `🛡️ **Execution Flow**: ${sentences[2]}.\n\n`;
      }
    } else {
      explanation += `This unit covers fundamental techniques for real-world software and infrastructure platforms in the context of the ${courseTitle} track. Make sure to complete the terminal practice sandbox to solidify your understanding.\n\n`;
    }
    
    explanation += `Let me know if you would like to write some practice questions or debug a custom command together!`;
    return explanation;
  }
  
  if (courseLower.includes('database') || courseLower.includes('sql') || courseLower.includes('dbms')) {
    if (promptLower.includes('create') || promptLower.includes('table')) {
      return `To create a table in SQL, use the \`CREATE TABLE\` DDL statement. For example:\n\`\`\`sql\nCREATE TABLE employees (\n    emp_id INT PRIMARY KEY,\n    name VARCHAR(50),\n    salary DECIMAL(10,2)\n);\n\`\`\`\nThis sets up the table structure. Try executing this in your SQL Practice Terminal on the left!`;
    }
    if (promptLower.includes('select') || promptLower.includes('query')) {
      return `To retrieve records from a table, use the \`SELECT\` DML statement. For example:\n\`\`\`sql\nSELECT name, salary FROM employees WHERE salary > 50000;\n\`\`\`\nYou can query specific columns or use \`*\` to query all columns. Try running a SELECT query in the sandbox!`;
    }
    if (promptLower.includes('index') || promptLower.includes('speed')) {
      return `An index helps the database search records much faster by preventing full-table scans. You create one using:\n\`\`\`sql\nCREATE INDEX idx_emp_name ON employees(name);\n\`\`\`\nHowever, indexes add overhead for writes (INSERT/UPDATE), so only index columns used frequently in WHERE clauses.`;
    }
    return `In this DBMS lesson **"${lessonTitle}"**, we focus on relational schemas, SQL statements, and transactional safety. Let me know if you want help drafting or debugging a query!`;
  }
  
  if (courseLower.includes('python')) {
    if (promptLower.includes('def') || promptLower.includes('function')) {
      return `In Python, functions are defined using the \`def\` keyword. For example:\n\`\`\`python\ndef add_numbers(a, b):\n    return a + b\n\`\`\`\nPython uses indentation to define code blocks instead of curly braces.`;
    }
    if (promptLower.includes('loop') || promptLower.includes('for')) {
      return `To iterate over a sequence in Python, use a \`for\` loop with the \`range()\` or list objects:\n\`\`\`python\nfor i in range(5):\n    print(f"Iteration {i}")\n\`\`\``;
    }
    return `In this Python lesson **"${lessonTitle}"**, we cover standard Python structures. Let me know if you need help with variables, data types, or debugging your scripts!`;
  }
  
  if (courseLower.includes('java')) {
    if (promptLower.includes('class') || promptLower.includes('public')) {
      return `In Java, all code must reside within a class. The main entry point is always:\n\`\`\`java\npublic class Main {\n    public static void main(String[] args) {\n        // Your code here\n    }\n}\n\`\`\`\nRemember that Java is strongly-typed, so every variable must be declared with a specific type.`;
    }
    return `In this Java lesson **"${lessonTitle}"**, we work with object-oriented paradigms and structured execution. Let me know if you need assistance compiling your Main class or resolving compiler warnings!`;
  }

  if (courseLower.includes('react')) {
    if (promptLower.includes('state') || promptLower.includes('use-state')) {
      return `In React, you manage dynamic values using state via the \`useState\` Hook. For example:\n\`\`\`jsx\nconst [value, setValue] = useState(initial);\n\`\`\`\nModifying the state via \`setValue\` triggers a component re-render so the UI updates automatically.`;
    }
    return `In this React lesson **"${lessonTitle}"**, we work with components, virtual DOM, and local state. Let me know if you need help building JSX interfaces or managing React properties!`;
  }

  if (isGitActive) {
    if (promptLower.includes('commit') || promptLower.includes('add')) {
      return `In Git, the standard workspace pipeline is:\n1. Stage files: \`git add <file>\`\n2. Commit changes: \`git commit -m "Commit message"\`\n3. Push to remote: \`git push origin main\`\nTry practicing git commands in your active Git Bash terminal on the left!`;
    }
    return `As your Git assistant for **"${lessonTitle}"**, I can help explain version control staging, branch merging, rebasing, or GitHub Actions. Ask me anything!`;
  }

  if (isLinuxActive) {
    if (promptLower.includes('permission') || promptLower.includes('chmod')) {
      return `Linux uses owner, group, and others permission badges. Chmod sets permissions:\n\`chmod 755 script.sh\` (rwxr-xr-x)\n\`chmod 600 key.pem\` (rw-------)\nTry inspecting file details using \`ls -la\` in the active Linux terminal!`;
    }
    return `As your Linux systems tutor for **"${lessonTitle}"**, I can guide you through kernel execution Rings, file management commands, processes, and network firewalls. What sysadmin task can we tackle?`;
  }

  return `I have analyzed your query regarding **"${lessonTitle}"** in the context of the ${courseTitle} track. You can run interactive command diagnostics directly in your active practice workspace. Let me know if you want a detailed walkthrough of this lesson's key concepts!`;
};

export const AITutorDrawer: React.FC<AITutorDrawerProps> = ({
  isOpen,
  onClose,
  lessonTitle,
  courseTitle = 'General Course',
  lessonContent = '',
  courseSlug,
  onOpenLesson
}) => {
  const navigate = useNavigate();
  const buildWelcomeMessage = (title: string): Message => ({
    id: `welcome_${title}`,
    sender: 'ai',
    text: `Hello! I am your **KaizenQ AI Mentor** powered by Gemini. I have the full context of **"${title}"** — ask me to explain concepts, debug code, quiz you, or prep for interviews!`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });

  const [messages, setMessages] = useState<Message[]>(() => [buildWelcomeMessage(lessonTitle)]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const [mode, setMode] = useState<TutorMode>('tutor');
  const [languageStyle, setLanguageStyle] = useState<LanguageStyle>('english');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isWaking, setIsWaking] = useState(false);
  const [lastFailed, setLastFailed] = useState<{prompt:string; mode:TutorMode}|null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [voiceOn, setVoiceOn] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [trainerMode, setTrainerMode] = useState(false);
  const [voiceRate, setVoiceRate] = useState(0.96);
  const [revealed, setRevealed] = useState<Record<string, number>>({});
  const recognitionRef = useRef<any>(null);
  const revealTimerRef = useRef<number | null>(null);
  const sendingRef = useRef(false);
  const nearBottomRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const voiceOnRef = useRef(false);
  voiceOnRef.current = voiceOn;
  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const recognitionSupported = typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const speak = (text: string) => {
    if (!speechSupported) return;
    const clean = text.replace(/```[\s\S]*?```/g, ' code example on screen. ').replace(/[#*_>`\[\]()]/g, '').replace(/\s+/g, ' ').trim().slice(0, 4000);
    if (!clean) return;
    window.speechSynthesis.cancel();
    // Queue sentence-sized chunks: long answers are read fully instead of
    // being cut off, and Chrome does not stall on one very long utterance.
    const chunks = clean.match(/[^.!?]+[.!?]*\s*/g)?.map((c) => c.trim()).filter(Boolean) || [clean];
    const queue: string[] = [];
    let buf = '';
    for (const c of chunks) {
      if ((buf + ' ' + c).trim().length > 220 && buf) { queue.push(buf.trim()); buf = c; }
      else buf = (buf + ' ' + c).trim();
    }
    if (buf) queue.push(buf);
    setSpeaking(true);
    queue.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = 'en-IN';
      u.rate = voiceRate;
      if (i === queue.length - 1) {
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
      }
      window.speechSynthesis.speak(u);
    });
  };
  const stopSpeaking = () => { if (speechSupported) window.speechSynthesis.cancel(); setSpeaking(false); };

  const toggleListening = () => {
    if (!recognitionSupported) { setVoiceError('Voice input is not supported in this browser. Try Chrome, or type your question.'); return; }
    if (listening) { recognitionRef.current?.stop(); return; }
    stopSpeaking();
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = languageStyle === 'simple_telugu_mix' ? 'en-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    const baseText = input.trim();
    let finalText = '';
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      setInput([baseText, (finalText + interim).trim()].filter(Boolean).join(' '));
    };
    rec.onerror = (e: any) => { setListening(false); setVoiceError(e?.error === 'not-allowed' || e?.error === 'service-not-allowed' ? 'Microphone permission denied. Allow mic access and try again.' : e?.error === 'no-speech' ? 'No speech heard. Tap mic and speak, or type.' : e?.error === 'aborted' ? '' : 'Could not hear clearly. Try again or type.'); };
    rec.onend = () => {
      setListening(false);
      const spoken = [baseText, finalText.trim()].filter(Boolean).join(' ');
      if (finalText.trim()) { setVoiceOn(true); void sendPrompt(spoken); }
    };
    recognitionRef.current = rec;
    setVoiceError('');
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  useEffect(() => () => { stopSpeaking(); recognitionRef.current?.stop?.(); if (revealTimerRef.current) window.clearInterval(revealTimerRef.current); }, []);
  useEffect(() => { if (!isOpen) { stopSpeaking(); recognitionRef.current?.stop?.(); } }, [isOpen]);


  useEffect(() => {
    setMessages([buildWelcomeMessage(lessonTitle)]);
    setLastFailed(null);
    setVoiceError('');
    setRevealed({});
    if (revealTimerRef.current) window.clearInterval(revealTimerRef.current);
    nearBottomRef.current = true;
  }, [lessonTitle]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => inputRef.current?.focus(), 350);
    return () => { window.removeEventListener('keydown', onKey); window.clearTimeout(t); };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (isOpen) warmUpAiTutor();
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current && nearBottomRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping, revealed]);

  const openSource = (src: TutorSource) => {
    stopSpeaking();
    if (onOpenLesson && src.lessonId && (!src.courseSlug || src.courseSlug === courseSlug)) {
      onOpenLesson(String(src.lessonId));
      onClose();
      return;
    }
    if (src.courseSlug) {
      onClose();
      navigate(`/courses/${encodeURIComponent(src.courseSlug)}?mode=learn${src.lessonId ? `&lesson=${encodeURIComponent(String(src.lessonId))}` : ''}`);
    }
  };

  const sendPrompt = async (rawPrompt: string, overrideMode?: TutorMode) => {
    const cleanPrompt = rawPrompt.trim();
    if (!cleanPrompt || isTyping || sendingRef.current) return;
    sendingRef.current = true;

    const activeMode = overrideMode || mode;
    const userMsg: Message = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sender: 'user',
      text: cleanPrompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const historySnapshot = messages
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        text: m.text.slice(0, 1500),
      }));

    let aiText = '';
    let provider: string | undefined;
    let aiSources: TutorSource[] | undefined;
    let aiFollowups: string[] | undefined;
    let aiCached = false;
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsTyping(true);

    try {
      const [studentContext, priorSession] = await Promise.all([collectStudentContext(lessonTitle), loadTutorSession()]);
      const { answer, provider: prov, sources: srcs, followups: fups, cached: wasCached } = await askAiTutor(
        {
          question: trainerMode ? `Act as my personal trainer/teacher. Teach step by step, ask me one check question at the end, correct my mistakes gently, keep it conversational and suitable for voice. Student said: ${cleanPrompt}` : cleanPrompt,
          course_slug: courseSlug || courseTitle,
          lesson_title: lessonTitle,
          lesson_content: (lessonContent || '').slice(0, 6000),
          mode: activeMode,
          language_style: languageStyle,
          history: [...priorSession, ...historySnapshot].slice(-8),
          student_context: studentContext,
          use_rag: true,
          trainer: trainerMode,
        },
        () => setIsWaking(true)
      );
      aiText = answer;
      provider = prov;
      aiSources = srcs;
      aiFollowups = fups;
      aiCached = wasCached;
      setLastFailed(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      // Retry only helps for transient failures, not quota/auth.
      setLastFailed(msg === 'daily-quota' || msg === 'sign-in-required' ? null : { prompt: cleanPrompt, mode: activeMode });
      if (msg === 'daily-quota') {
        aiText = '🌙 Daily AI Tutor limit reached for today. Please try again tomorrow.';
        provider = 'quota';
      } else if (msg === 'sign-in-required') {
        aiText = '🔐 Please sign in to use the AI Tutor.';
        provider = 'auth';
      } else if (msg === 'ai-busy') {
        aiText = '⏳ AI Tutor is busy or waking up. Wait a few seconds and tap Retry.';
        provider = 'busy';
      } else if (msg === 'rate-limit') {
        aiText = '⏳ AI Tutor rate limit reached. Please wait a minute and tap Retry.';
        provider = 'rate-limited';
      } else {
        aiText =
          '⚠️ Could not reach the AI Tutor (it may be waking up). Tap Retry below.\n\nOffline study tip (not AI-generated):\n\n' +
          generateAIResponse(cleanPrompt, courseTitle, lessonTitle, lessonContent);
        provider = 'offline-fallback';
      }
    } finally {
      setIsWaking(false);
    }

    const aiReply: Message = {
      id: `${Date.now()}-ai-${Math.random().toString(36).slice(2, 8)}`,
      sender: 'ai',
      text: aiText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      provider,
      sources: aiSources,
      followups: aiFollowups,
      cached: aiCached,
    };

    setMessages((prev) => [...prev, aiReply]);
    // Typing reveal (client-side; full text already saved/spoken)
    setRevealed((prev) => ({ ...prev, [aiReply.id]: 0 }));
    const total = aiText.length;
    const step = Math.max(24, Math.ceil(total / 40));
    if (revealTimerRef.current) window.clearInterval(revealTimerRef.current);
    const timer = window.setInterval(() => {
      setRevealed((prev) => {
        const next = Math.min(total, (prev[aiReply.id] || 0) + step);
        if (next >= total) { window.clearInterval(timer); revealTimerRef.current = null; }
        return { ...prev, [aiReply.id]: next };
      });
    }, 30);
    revealTimerRef.current = timer;
    void saveTutorSession([...historySnapshot, { role: 'user' as const, text: cleanPrompt }, { role: 'assistant' as const, text: aiText }], lessonTitle);
    setIsTyping(false);
    sendingRef.current = false;
    if (voiceOnRef.current) speak(aiText);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
    } catch {
      // Clipboard API needs a secure context/permission; fall back once.
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedId(ok ? id : `err-${id}`);
      } catch {
        setCopiedId(`err-${id}`);
      }
    }
    setTimeout(() => setCopiedId(null), 1800);
  };

  const clearChat = () => {
    stopSpeaking();
    if (revealTimerRef.current) window.clearInterval(revealTimerRef.current);
    setMessages([buildWelcomeMessage(lessonTitle)]);
    setLastFailed(null);
    setRevealed({});
    setVoiceError('');
    void clearTutorSession();
  };

  const MODES: Array<{ id: TutorMode; label: string; icon: React.ElementType }> = [
    { id: 'tutor', label: 'Mentor', icon: Sparkles },
    { id: 'explain_simple', label: 'Simple', icon: Lightbulb },
    { id: 'debug', label: 'Debug', icon: Bug },
    { id: 'quiz', label: 'Quiz Me', icon: HelpCircle },
    { id: 'interview', label: 'Interview', icon: Briefcase },
  ];

  const QUICK_PROMPTS: Array<{ label: string; prompt: string; mode: TutorMode }> = [
    { label: 'Summarize Lesson', prompt: `Summarize the key concepts of "${lessonTitle}" in bullet points.`, mode: 'tutor' },
    { label: 'Real-World Example', prompt: `Give me a practical real-world example of "${lessonTitle}".`, mode: 'explain_simple' },
    { label: 'Quiz Me (3 Qs)', prompt: `Quiz me with 3 practical questions on "${lessonTitle}".`, mode: 'quiz' },
    { label: 'Interview Qs', prompt: `What are the top interview questions asked on "${lessonTitle}"?`, mode: 'interview' },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-slate-900/40 dark:bg-slate-950/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className={`fixed z-50 bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col backdrop-blur-2xl font-sans transition-all duration-300 ${
              isFull
                ? 'top-0 left-0 w-full h-full border-none rounded-none'
                : 'top-0 right-0 h-full w-full sm:w-110 border-l border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Header */}
            <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-2xl bg-cyan-100 dark:bg-cyan-500/20 border border-cyan-300 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-400 shrink-0">
                  <Bot className="w-5 h-5 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 whitespace-nowrap">
                    SHAIVIKA AI Tutor <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  </h3>
                  <p className="text-[11px] text-cyan-700 dark:text-cyan-400 font-mono truncate max-w-35 sm:max-w-60">
                    {lessonTitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button type="button" aria-label="Toggle voice replies" onClick={() => { if (voiceOn) stopSpeaking(); setVoiceOn(!voiceOn); }} className={`p-1.5 rounded-lg border transition-all cursor-pointer ${voiceOn ? 'bg-cyan-100 dark:bg-cyan-500/20 border-cyan-300 dark:border-cyan-500/50 text-cyan-800 dark:text-cyan-300' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`} title={speechSupported ? 'Voice replies on/off' : 'Voice replies not supported in this browser'}>
                  {voiceOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button type="button" onClick={() => setVoiceRate((r) => (r < 0.9 ? 0.96 : r < 1.05 ? 1.15 : 0.85))}
                  className="hidden min-[430px]:block px-1.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold cursor-pointer" aria-label="Voice speed" title="Voice speed">
                  {voiceRate.toFixed(2).replace(/0$/, '')}x
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLanguageStyle((prev) => (prev === 'english' ? 'simple_telugu_mix' : 'english'))
                  }
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                    languageStyle === 'simple_telugu_mix'
                      ? 'bg-cyan-100 dark:bg-cyan-500/20 border-cyan-300 dark:border-cyan-500/50 text-cyan-800 dark:text-cyan-300'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                  title="Toggle English vs Simple Telugu-Mix Explanation"
                >
                  {languageStyle === 'simple_telugu_mix' ? 'EN+TE' : 'EN'}
                </button>

                <button
                  type="button"
                  onClick={clearChat}
                  className="p-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                  aria-label="Clear chat" title="Clear Chat"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                {/* Full Screen Toggle / Restore to Normal Mode */}
                <button
                  onClick={() => setIsFull(!isFull)}
                  className="hidden sm:block p-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                  aria-label={isFull ? 'Restore panel size' : 'Expand panel'}
                  title={isFull ? 'Restore to Normal Mode' : 'Expand to Full Tab'}
                >
                  {isFull ? (
                    <Minimize2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>

                {/* Close Button */}
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                  aria-label="Close AI Tutor" title="Close AI Tutor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Mode Selector Bar */}
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-900/50 flex items-center shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0 pr-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {MODES.map((m) => {
                const Icon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-all ${
                      active
                        ? 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-800 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-500/40'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
              </div>
              <button type="button" onClick={() => setTrainerMode(!trainerMode)} className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer border ${trainerMode ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40' : 'text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'}`} title="Trainer mode: step-by-step teaching with check questions">
                <GraduationCap className="w-3 h-3" /><span>Trainer {trainerMode ? 'ON' : 'OFF'}</span>
              </button>
            </div>
            {(listening || speaking || voiceError) && (
              <div className="px-4 py-2 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[11px] flex items-center gap-2 shrink-0">
                {listening && <span className="text-rose-600 dark:text-rose-300 animate-pulse font-bold">● Listening… speak now</span>}
                {speaking && <><span className="text-cyan-700 dark:text-cyan-300 font-bold">AI is speaking…</span><button type="button" onClick={stopSpeaking} className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-transparent text-slate-700 dark:text-slate-200 cursor-pointer"><Square className="w-3 h-3" />Stop</button></>}
                {voiceError && !listening && <span className="text-amber-700 dark:text-amber-300">{voiceError}</span>}
              </div>
            )}

            {/* Chat Messages */}
            <div ref={scrollRef} onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; }} className="flex-1 p-4 overflow-y-auto space-y-4 font-sans text-xs sm:text-sm bg-slate-50 dark:bg-slate-950/90 scrollbar-thin">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.sender === 'ai' && (
                    <div className="w-8 h-8 rounded-full bg-cyan-100 dark:bg-cyan-500/20 border border-cyan-300 dark:border-cyan-500/40 flex items-center justify-center text-cyan-700 dark:text-cyan-400 shrink-0 mt-1">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] p-3.5 rounded-2xl leading-relaxed ${
                      msg.sender === 'user'
                        ? 'bg-linear-to-r from-cyan-500 to-sky-500 text-slate-950 font-medium rounded-tr-none shadow-md'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-tl-none shadow-md'
                    }`}
                  >
                    {msg.sender === 'ai' ? (
                      <div className="prose prose-xs dark:prose-invert max-w-none text-xs leading-relaxed [&_pre]:bg-slate-100 dark:[&_pre]:bg-slate-950 [&_pre]:p-2.5 [&_pre]:rounded-xl [&_pre]:border [&_pre]:border-slate-200 dark:[&_pre]:border-slate-800 [&_pre]:overflow-x-auto [&_code]:text-cyan-800 dark:[&_code]:text-cyan-300 [&_p]:my-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{revealed[msg.id] !== undefined && revealed[msg.id] < msg.text.length ? msg.text.slice(0, revealed[msg.id]) + '▍' : msg.text}</ReactMarkdown>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap text-xs">{msg.text}</p>
                    )}
                    {msg.sender === 'ai' && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <p className="text-[10px] font-bold text-cyan-700 dark:text-cyan-400 mb-1">📚 Sources from KaizenQ lessons{msg.cached ? ' · ⚡ instant (cached)' : ''}</p>
                        {msg.sources.map((src) => (
                          <button key={src.index} type="button" onClick={() => openSource(src)} title="Open this lesson"
                            className="block w-full text-left text-[10px] leading-snug px-2 py-1.5 mb-1 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-400 dark:hover:border-cyan-500/60 hover:text-cyan-800 dark:hover:text-cyan-200 cursor-pointer transition-colors">
                            <span className="text-cyan-700 dark:text-cyan-400 font-bold">[{src.index}]</span> {src.courseTitle} › {src.moduleTitle} › <span className="font-semibold">{src.lessonTitle}</span> <span className="text-cyan-700 dark:text-cyan-400">↗ open lesson</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {msg.sender === 'ai' && msg.followups && msg.followups.length > 0 && msg.id === messages[messages.length - 1]?.id && !isTyping && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {msg.followups.map((f, fi) => (
                          <button key={`${fi}-${f}`} type="button" onClick={() => void sendPrompt(f)}
                            className="px-2.5 py-1 rounded-full bg-cyan-50 dark:bg-cyan-500/10 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 text-[10px] font-semibold text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-500/40 cursor-pointer transition-colors">
                            {f}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      {msg.sender === 'ai' ? (
                        <span className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg.id, msg.text)}
                          className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === msg.id ? 'Copied' : copiedId === `err-${msg.id}` ? 'Copy failed' : 'Copy'}</span>
                        </button>
                        <button type="button" onClick={() => speak(msg.text)} className="text-[10px] text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 inline-flex items-center gap-1 cursor-pointer ml-2"><Volume2 className="w-3 h-3" /><span>Listen</span></button>
                        </span>
                      ) : (
                        <span />
                      )}
                      <span
                        className={`text-[9px] font-mono ${
                          msg.sender === 'user' ? 'text-slate-900/70' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {msg.timestamp}
                      </span>
                    </div>
                  </div>

                  {msg.sender === 'user' && (
                    <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 mt-1">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                </div>
              ))}

              {isTyping && (
                <div className="flex items-center gap-2 text-xs text-cyan-700 dark:text-cyan-400 font-mono p-2">
                  <Bot className="w-4 h-4 animate-bounce" />
                  <span>{isWaking ? 'AI Tutor is waking up (first reply can take ~30s)...' : 'KaizenQ AI Tutor is thinking...'}</span>
                </div>
              )}
            </div>

            {lastFailed && !isTyping && (
              <div className="px-3 pt-2 bg-white dark:bg-slate-900/90 shrink-0">
                <button type="button" onClick={() => void sendPrompt(lastFailed.prompt, lastFailed.mode)} className="px-3 py-1.5 rounded-full bg-cyan-500 text-slate-950 text-[11px] font-bold cursor-pointer">↻ Retry AI Tutor</button>
              </div>
            )}
            {/* Quick Action Chips */}
            <div className="px-3 pt-2 pb-1 bg-white dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800/80 flex items-center gap-1.5 overflow-x-auto shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={isTyping}
                  onClick={() => {
                    setMode(q.mode);
                    void sendPrompt(q.prompt, q.mode);
                  }}
                  className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-cyan-800 dark:text-cyan-300 border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer disabled:opacity-40 transition-colors"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Input Form */}
            <form onSubmit={handleSend} className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 flex items-end gap-2 shrink-0">
              <textarea
                ref={inputRef}
                value={input}
                rows={1}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt(input);
                  }
                }}
                placeholder={listening ? "Listening…" : "Ask, or tap mic and speak…"}
                aria-label="Ask the AI Tutor"
                className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-500/60 resize-none max-h-24 overflow-y-auto"
              />
              <button type="button" onClick={toggleListening} disabled={isTyping} className={`p-2.5 rounded-xl border font-bold transition-all cursor-pointer disabled:opacity-40 ${listening ? 'bg-rose-500 text-white border-rose-400 animate-pulse' : 'bg-white dark:bg-slate-950 text-cyan-700 dark:text-cyan-300 border-slate-300 dark:border-slate-700 hover:border-cyan-400 dark:hover:border-cyan-500/60'}`} aria-label="Speak your question" title={recognitionSupported ? 'Speak your question' : 'Voice input needs Chrome/Edge'}>
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="submit"
                disabled={!input.trim() || isTyping}
                aria-label="Send question"
                className="p-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-bold transition-all cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
