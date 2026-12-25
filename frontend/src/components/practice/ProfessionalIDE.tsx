import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Editor from '@monaco-editor/react';
import {
  Play,
  Square,
  Plus,
  Trash2,
  Copy,
  Check,
  Sun,
  Moon,
  Terminal as TerminalIcon,
  FileCode2,
  FolderOpen,
  PanelLeft,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  RotateCcw,
  X,
  Clock,
  Cpu,
  Zap,
  Wand2,
  FileOutput,
  Keyboard,
  Search,
  ChevronRight,
  GitBranch,
  Repeat,
  AlertTriangle,
  Maximize2,
  Minimize2,
  HelpCircle,
  CheckCircle2,
  Sparkles,
  Loader2,
  MoreVertical,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from '../common/BrandLogo';
import {
  ChallengeProvider,
  TestRunner,
  type Challenge,
  type Attempt,
  type TestRunSummary,
} from '../../services/practice/practiceEngine';
import { ProblemPanel, type ProblemTab } from './ProblemPanel';
import { WorkspaceTopBar, type WorkspaceMode } from './WorkspaceTopBar';
import { LanguageLogo } from './LanguageLogo';
import {
  compileAndExecute,
  detectLanguage,
  SUPPORTED_LANGUAGES,
  type CompilationResult,
  type DetectedLanguage,
} from '../../services/compiler/compilerService';
import { generateCodeFlowSteps, type CodeFlowKind } from '../../utils/codeFlowGenerator';
import { setupCodeAssist, type CodeAssistMode } from '../../utils/setupCodeAssist';

interface WorkspaceFile {
  id: string;
  name: string;
  language: string;
  content: string;
}

interface TerminalEntry {
  id: string;
  cmd?: string;
  output: string;
  tone?: 'normal' | 'success' | 'error' | 'info';
}

interface ProfessionalIDEProps {
  initialProblemId?: string;
  initialCode?: string;
  initialLanguage?: string;
  onBack?: () => void;
  isAssessment?: boolean;
}

const STORAGE_KEY = 'kaizenq_antigravity_ide_files_v3';
const SCRATCH_CODE_KEY = 'kaizenq_ide_scratch_code_v1';
const SCRATCH_LANG_KEY = 'kaizenq_ide_scratch_lang_v1';
const ASSIST_MODE_KEY = 'kaizenq_ide_assist_mode_v1';
const THEME_KEY = 'kaizenq_ide_theme_v1';
const SIDEBAR_WIDTH_KEY = 'kaizenq_ide_sidebar_w_v1';
const BOTTOM_HEIGHT_KEY = 'kaizenq_ide_bottom_h_v1';
const PROBLEM_WIDTH_KEY = 'kaizenq_ide_problem_w_v1';
const WORKSPACE_MODE_KEY = 'kaizenq_ide_mode_v1';
const PROBLEM_CODES_KEY = 'kaizenq_ide_problem_codes_v1';
const PROBLEM_SUBMISSIONS_KEY = 'kaizenq_ide_problem_subs_v1';
const AUTO_CLEAR_KEY = 'kaizenq_ide_autoclear_v1';
const ONBOARD_KEY = 'kaizenq_ide_onboarded_v1';

const challengeProvider = new ChallengeProvider();
const testRunner = new TestRunner();

const EXT_TO_LANG: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  ts: 'typescript',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  go: 'go',
  rs: 'rust',
  cs: 'csharp',
  php: 'php',
  rb: 'ruby',
  sh: 'bash',
  kt: 'kotlin',
  swift: 'swift',
  dart: 'dart',
  sql: 'sql',
  scala: 'scala',
  pl: 'perl',
  lua: 'lua',
  r: 'r',
  hs: 'haskell',
  ex: 'elixir',
  clj: 'clojure',
  groovy: 'groovy',
  ml: 'ocaml',
  pas: 'pascal',
  f90: 'fortran',
  asm: 'assembly',
  html: 'html',
  htm: 'html',
  css: 'css',
  jsx: 'react',
};

const LANG_TO_MONACO: Record<string, string> = {
  python: 'python',
  javascript: 'javascript',
  typescript: 'typescript',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  go: 'go',
  rust: 'rust',
  csharp: 'csharp',
  php: 'php',
  ruby: 'ruby',
  bash: 'shell',
  kotlin: 'kotlin',
  swift: 'swift',
  dart: 'dart',
  sql: 'sql',
  scala: 'scala',
  perl: 'perl',
  lua: 'lua',
  r: 'r',
  haskell: 'haskell',
  elixir: 'elixir',
  clojure: 'clojure',
  groovy: 'groovy',
  ocaml: 'ocaml',
  pascal: 'pascal',
  fortran: 'fortran',
  assembly: 'plaintext',
  html: 'html',
  css: 'css',
  react: 'javascript',
};

const extractErrorLineNumber = (rawError: string): number | null => {
  if (!rawError) return null;
  const patterns = [
    /File\s+"[^"]+",\s+line\s+(\d+)/i,
    /line\s+(\d+)/i,
    /:(\d+):\d+/,
    /\.java:(\d+)/i,
    /\.py:(\d+)/i,
  ];
  for (const re of patterns) {
    const m = rawError.match(re);
    if (m && m[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
};

const getPlainLanguageErrorHint = (rawError: string): string => {
  const lower = rawError.toLowerCase();
  if (lower.includes('eoferror') || lower.includes('eof when reading a line') || lower.includes('nosuchelementexception')) {
    return 'Your program is waiting for user input (such as input() or Scanner). Type your input value below in the Output console (or in the Input tab) and press Enter.';
  }
  if (lower.includes('syntaxerror') || lower.includes('expected') || lower.includes('unexpected token')) {
    return 'Check for a missing colon (:), semicolon (;), quote, or unclosed bracket/parenthesis near the highlighted line.';
  }
  if (lower.includes('indentationerror') || lower.includes('unexpected indent')) {
    return 'Python relies on consistent indentation (4 spaces per block). Align your spaces cleanly.';
  }
  if (lower.includes('nameerror') || lower.includes('is not defined') || lower.includes('cannot find symbol')) {
    return 'A variable or function name is being used before it is declared, or there is a spelling mismatch.';
  }
  if (lower.includes('typeerror')) {
    return 'You may be combining incompatible data types (for example, adding a number and text without converting).';
  }
  if (lower.includes('zerodivisionerror') || lower.includes('division by zero')) {
    return 'Division by zero is not allowed. Ensure the divisor is non-zero before dividing.';
  }
  if (lower.includes('indexerror') || lower.includes('out of bounds') || lower.includes('arrayindexoutofbounds')) {
    return 'You tried to access a list/array index that does not exist. Remember indexing starts at 0.';
  }
  return 'Review the highlighted line and verify syntax, variable names, and matching brackets.';
};

const DEFAULT_FILES: WorkspaceFile[] = [];

const inferLanguageFromName = (filename: string, fallback = 'python'): string => {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return EXT_TO_LANG[ext] || fallback;
};

const isMeaningfulCode = (code: string): boolean => {
  const stripped = code
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//') && !line.startsWith('#'))
    .join('');
  return stripped.length >= 6;
};

const extractInputPrompts = (code: string): string[] => {
  const prompts: string[] = [];
  for (const rawLine of code.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const pyMatches = line.matchAll(/\binput\s*\(\s*(?:(['"`])(.*?)\1)?\s*\)/g);
    let found = false;
    for (const m of pyMatches) {
      found = true;
      prompts.push((m[2] || `Input #${prompts.length + 1}`).trim());
    }
    if (!found && /(scanf\s*\(|cin\s*>>|readline\s*\(|scanner\.next)/i.test(line)) {
      prompts.push(`Input #${prompts.length + 1}`);
    }
  }
  return prompts;
};

export const ProfessionalIDE: React.FC<ProfessionalIDEProps> = ({
  initialProblemId,
  initialCode,
  initialLanguage,
  onBack,
  isAssessment = false,
}) => {
  const { user, userProfile } = useAuth();
  const challenges = useMemo<Challenge[]>(() => challengeProvider.getChallenges(), []);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    if (initialCode !== undefined) return 'free';
    if (initialProblemId) return 'problem';
    try {
      const saved = localStorage.getItem(WORKSPACE_MODE_KEY);
      if (saved === 'free' || saved === 'problem') return saved;
    } catch {
      // ignore
    }
    return 'problem';
  });

  const [problemIndex, setProblemIndex] = useState<number>(() => {
    if (initialProblemId) {
      const idx = challenges.findIndex((c) => c.id === initialProblemId);
      if (idx >= 0) return idx;
    }
    return 0;
  });
  const activeChallenge = challenges[problemIndex] || challenges[0];

  const [problemTab, setProblemTab] = useState<ProblemTab>('description');
  const [problemPanelOpen, setProblemPanelOpen] = useState<boolean>(true);
  const [problemPanelWidth, setProblemPanelWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(PROBLEM_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= 280 && saved <= 640 ? saved : 420;
  });
  const [mobilePane, setMobilePane] = useState<'problem' | 'code' | 'output'>('problem');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [autoClearConsole, setAutoClearConsole] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(AUTO_CLEAR_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [lastTestSummary, setLastTestSummary] = useState<TestRunSummary | null>(null);
  const [lastTestTimeMs, setLastTestTimeMs] = useState<number | null>(null);
  const [selectedTestCaseIdx, setSelectedTestCaseIdx] = useState<number>(0);
  const [selectedResultCaseIdx, setSelectedResultCaseIdx] = useState<number>(0);

  const [problemSubmissionsMap, setProblemSubmissionsMap] = useState<Record<string, Attempt[]>>(() => {
    try {
      const raw = localStorage.getItem(PROBLEM_SUBMISSIONS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const currentProblemSubmissions = useMemo(
    () => (activeChallenge ? problemSubmissionsMap[activeChallenge.id] || [] : []),
    [problemSubmissionsMap, activeChallenge]
  );

  const [files, setFiles] = useState<WorkspaceFile[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_FILES;
  });

  const [activeFileId, setActiveFileId] = useState<string>(() =>
    initialCode !== undefined ? '' : files[0]?.id || ''
  );
  const [openTabIds, setOpenTabIds] = useState<string[]>(() =>
    files.slice(0, 4).map((f) => f.id)
  );

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
    } catch {
      return true;
    }
  });

  const [showExplorer, setShowExplorer] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(saved) && saved >= 180 && saved <= 360 ? saved : 230;
  });
  const [bottomHeight, setBottomHeight] = useState<number>(() => {
    const saved = Number(localStorage.getItem(BOTTOM_HEIGHT_KEY));
    return Number.isFinite(saved) && saved >= 140 && saved <= 440 ? saved : 220;
  });

  const [terminalOpen, setTerminalOpen] = useState<boolean>(true);
  const [activeBottomTab, setActiveBottomTab] = useState<'testcases' | 'result' | 'output' | 'errors' | 'flow' | 'terminal' | 'stdin'>(
    workspaceMode === 'problem' ? 'testcases' : 'output'
  );
  const [hasTerminalTab, setHasTerminalTab] = useState<boolean>(false);
  const [terminalCmd, setTerminalCmd] = useState<string>('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [cmdHistoryIdx, setCmdHistoryIdx] = useState<number>(-1);
  const [terminalHistory, setTerminalHistory] = useState<TerminalEntry[]>([
    {
      id: 'init-1',
      output: 'KaizenQ Interactive Shell ready. Type "help" for available commands.',
      tone: 'info',
    },
  ]);

  const [stdin, setStdin] = useState<string>('');
  const [inlineInputVal, setInlineInputVal] = useState<string>('');
  const [multiInputs, setMultiInputs] = useState<string[]>([]);
  const multiInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [result, setResult] = useState<CompilationResult | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [creatingFile, setCreatingFile] = useState<boolean>(false);
  const [newFileName, setNewFileName] = useState<string>('');
  const [cursorPos, setCursorPos] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [fontSize, setFontSize] = useState<number>(14);
  const [savedLabel, setSavedLabel] = useState<string>('Saved just now');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !localStorage.getItem(ONBOARD_KEY));

  const [openMenu, setOpenMenu] = useState<'file' | 'edit' | 'view' | 'run' | 'terminal' | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [langPickerOpen, setLangPickerOpen] = useState<boolean>(false);
  const [langSearch, setLangSearch] = useState<string>('');

  const [scratchCode, setScratchCode] = useState<string>(() => {
    if (initialCode !== undefined) return initialCode;
    try {
      return localStorage.getItem(SCRATCH_CODE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [scratchLanguage, setScratchLanguage] = useState<string>(() => {
    if (initialLanguage && SUPPORTED_LANGUAGES[initialLanguage]) {
      return initialLanguage;
    }
    try {
      return localStorage.getItem(SCRATCH_LANG_KEY) || 'python';
    } catch {
      return 'python';
    }
  });
  const [saveAsModalOpen, setSaveAsModalOpen] = useState<boolean>(false);
  const [saveAsName, setSaveAsName] = useState<string>('');

  const [autoDetect, setAutoDetect] = useState<boolean>(() =>
    !(initialCode !== undefined && initialLanguage && SUPPORTED_LANGUAGES[initialLanguage])
  );
  const [detectionUncertain, setDetectionUncertain] = useState<boolean>(false);
  const [mismatchDismissedFor, setMismatchDismissedFor] = useState<string>('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [problemLanguage, setProblemLanguage] = useState<string>('python');
  const [problemCodes, setProblemCodes] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(PROBLEM_CODES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [autoCompile, setAutoCompile] = useState<boolean>(true);
  const [assistMode, setAssistMode] = useState<CodeAssistMode>(() => {
    try {
      return localStorage.getItem(ASSIST_MODE_KEY) === 'pro' ? 'pro' : 'beginner';
    } catch {
      return 'beginner';
    }
  });
  const [detectedInfo, setDetectedInfo] = useState<DetectedLanguage | null>(null);
  const [activeFlowIndex, setActiveFlowIndex] = useState<number>(0);
  const [selectedFlowNodeId, setSelectedFlowNodeId] = useState<string | null>(null);
  const [xpAwardedForRun, setXpAwardedForRun] = useState<boolean>(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const terminalInputRef = useRef<HTMLInputElement>(null);
  const terminalScrollRef = useRef<HTMLDivElement>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);
  const mobileMoreRef = useRef<HTMLDivElement>(null);
  const langPickerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<any>(null);
  const assistHandleRef = useRef<ReturnType<typeof setupCodeAssist> | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const lastCompiledHashRef = useRef<string>('');
  const runSeqRef = useRef<number>(0);
  const compileAbortRef = useRef<AbortController | null>(null);

  const activeFile = files.find((f) => f.id === activeFileId) || null;
  const problemCodeKey = activeChallenge ? `${activeChallenge.id}::${problemLanguage}` : '';
  const problemDefaultTemplate = activeChallenge
    ? activeChallenge.templates[problemLanguage] ?? ''
    : '';
  const currentContent =
    workspaceMode === 'problem'
      ? problemCodes[problemCodeKey] !== undefined
        ? problemCodes[problemCodeKey]
        : problemDefaultTemplate
      : activeFile
      ? activeFile.content
      : scratchCode;
  const currentLanguage =
    workspaceMode === 'problem'
      ? problemLanguage
      : activeFile
      ? activeFile.language
      : scratchLanguage;
  const currentFileName =
    workspaceMode === 'problem'
      ? `${activeChallenge?.id || 'solution'}.${SUPPORTED_LANGUAGES[problemLanguage]?.file.split('.').pop() || 'py'}`
      : activeFile
      ? activeFile.name
      : 'Untitled';

  const inputPrompts = useMemo(() => extractInputPrompts(currentContent), [currentContent]);

  const isWaitingForInput = Boolean(
    result &&
      !result.success &&
      /eoferror|eof when reading a line|nosuchelementexception|end of file/i.test(result.stderr || '')
  );

  const flowSteps = useMemo(
    () =>
      generateCodeFlowSteps(
        currentContent,
        currentLanguage,
        isWaitingForInput
          ? { success: true, stdout: result?.stdout, executionTimeMs: result?.executionTimeMs }
          : result
      ),
    [currentContent, currentLanguage, result, isWaitingForInput]
  );

  const languageMismatch = useMemo(() => {
    if (autoDetect || currentContent.trim().length < 10) return null;
    const detected = detectLanguage(currentContent);
    if (detected.confidence >= 40 && detected.languageKey !== currentLanguage) {
      return detected;
    }
    return null;
  }, [autoDetect, currentContent, currentLanguage]);

  const selectedFlowNode = useMemo(
    () => flowSteps.find((n) => n.id === selectedFlowNodeId) || null,
    [flowSteps, selectedFlowNodeId]
  );

  const errorDetailText = useMemo(() => {
    if (!result || result.success) return '';
    return [result.compileOutput, result.stderr].filter(Boolean).join('\n').trim();
  }, [result]);

  useEffect(() => {
    setMultiInputs((prev) => inputPrompts.map((_, i) => prev[i] ?? ''));
  }, [inputPrompts.length]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth));
    } catch {
      // ignore
    }
  }, [sidebarWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(SCRATCH_CODE_KEY, scratchCode);
    } catch {
      // ignore
    }
  }, [scratchCode]);

  useEffect(() => {
    try {
      localStorage.setItem(SCRATCH_LANG_KEY, scratchLanguage);
    } catch {
      // ignore
    }
  }, [scratchLanguage]);

  useEffect(() => {
    try {
      localStorage.setItem(ASSIST_MODE_KEY, assistMode);
    } catch {
      // ignore
    }
    assistHandleRef.current?.updateOptions({ mode: assistMode, isAssessment });
  }, [assistMode, isAssessment]);

  useEffect(() => {
    return () => {
      assistHandleRef.current?.dispose();
      assistHandleRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(BOTTOM_HEIGHT_KEY, String(bottomHeight));
    } catch {
      // ignore
    }
  }, [bottomHeight]);

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_MODE_KEY, workspaceMode);
    } catch {
      // ignore
    }
    if (workspaceMode === 'free' && mobilePane === 'problem') {
      setMobilePane('code');
    }
  }, [workspaceMode, mobilePane]);

  useEffect(() => {
    try {
      localStorage.setItem(PROBLEM_WIDTH_KEY, String(problemPanelWidth));
    } catch {
      // ignore
    }
  }, [problemPanelWidth]);

  useEffect(() => {
    setElapsedSeconds(0);
  }, [problemIndex]);

  useEffect(() => {
    if (!timerRunning || workspaceMode !== 'problem') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, workspaceMode]);

  // Highlight error line in Monaco editor
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const flowErrLine = flowSteps.find((n) => n.kind === 'error' && n.lineNum)?.lineNum;
    const parsedErrLine = errorDetailText && !isWaitingForInput ? extractErrorLineNumber(errorDetailText) : null;
    const targetLine = parsedErrLine || flowErrLine;
    if (targetLine && result && !result.success && !isWaitingForInput) {
      decorationsRef.current = ed.deltaDecorations(decorationsRef.current, [
        {
          range: {
            startLineNumber: targetLine,
            startColumn: 1,
            endLineNumber: targetLine,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            className: 'kq-ide-error-line',
          },
        },
      ]);
    } else {
      decorationsRef.current = ed.deltaDecorations(decorationsRef.current, []);
    }
  }, [flowSteps, result, errorDetailText, isWaitingForInput]);

  const handleSelectFlowNode = (nodeId: string, lineNum?: number) => {
    setSelectedFlowNodeId((prev) => (prev === nodeId ? null : nodeId));
    if (lineNum && editorRef.current) {
      editorRef.current.revealLineInCenter(lineNum);
      editorRef.current.setPosition({ lineNumber: lineNum, column: 1 });
      editorRef.current.focus();
    }
  };

  useEffect(() => {
    if (activeBottomTab !== 'flow' || flowSteps.length === 0) return;
    setActiveFlowIndex(0);
    const timer = setInterval(() => {
      setActiveFlowIndex((prev) => (prev + 1) % flowSteps.length);
    }, 900);
    return () => clearInterval(timer);
  }, [activeBottomTab, flowSteps]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(files));
      setSavedLabel('Saved just now');
    } catch {
      // ignore storage errors
    }
  }, [files]);

  useEffect(() => {
    if (creatingFile) {
      newFileInputRef.current?.focus();
    }
  }, [creatingFile]);

  useEffect(() => {
    const closeMenus = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
      if (mobileMoreRef.current && !mobileMoreRef.current.contains(e.target as Node)) {
        setMobileMoreOpen(false);
      }
      if (langPickerRef.current && !langPickerRef.current.contains(e.target as Node)) {
        setLangPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', closeMenus);
    return () => window.removeEventListener('mousedown', closeMenus);
  }, []);

  useEffect(() => {
    if (activeBottomTab === 'terminal' && terminalOpen) {
      setTimeout(() => {
        terminalInputRef.current?.focus();
        terminalScrollRef.current?.scrollTo({
          top: terminalScrollRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }, 40);
    }
  }, [activeBottomTab, terminalOpen, terminalHistory.length]);

  const clearConsole = useCallback(() => {
    setResult(null);
    setLastTestSummary(null);
    setLastTestTimeMs(null);
    setTerminalHistory([]);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(AUTO_CLEAR_KEY, autoClearConsole ? '1' : '0');
    } catch {
      // ignore
    }
  }, [autoClearConsole]);

  // Auto clear console when language or problem changes
  useEffect(() => {
    setSelectedTestCaseIdx(0);
    setSelectedResultCaseIdx(0);
    if (autoClearConsole) {
      setResult(null);
      setLastTestSummary(null);
      setLastTestTimeMs(null);
    }
  }, [currentLanguage, activeChallenge?.id, autoClearConsole]);

  const executeSource = useCallback(
    async (source: string, langKey: string, silent = false, overrideStdin?: string) => {
      if (!source.trim()) return;
      const effectiveStdin = overrideStdin !== undefined ? overrideStdin : stdin;
      const seq = ++runSeqRef.current;
      compileAbortRef.current?.abort();
      const controller = new AbortController();
      compileAbortRef.current = controller;

      const hash = `${langKey}::${effectiveStdin}::${source}`;
      lastCompiledHashRef.current = hash;
      if (!silent && autoClearConsole) {
        setResult(null);
      }
      setIsRunning(true);
      setTerminalOpen(true);
      if (!silent) {
        setActiveBottomTab('output');
        setMobilePane('output');
      }

      try {
        const res = await compileAndExecute(source, langKey, effectiveStdin, controller.signal);
        if (seq !== runSeqRef.current) return;
        setResult(res);
        if (!silent) {
          const isEof =
            !res.success &&
            /eoferror|eof when reading a line|nosuchelementexception|end of file/i.test(res.stderr || '');
          if (res.success) {
            toast.success(
              xpAwardedForRun
                ? `Run succeeded (${Math.round(res.executionTimeMs)}ms)`
                : `Great job! +10 XP earned (${Math.round(res.executionTimeMs)}ms)`
            );
            setXpAwardedForRun(true);
          } else if (isEof) {
            setActiveBottomTab('output');
          } else {
            toast.error('Execution finished with errors — check Errors tab');
            setActiveBottomTab('errors');
          }
        }
      } catch (err: any) {
        if (controller.signal.aborted || seq !== runSeqRef.current) return;
        if (!silent) toast.error(err?.message || 'Execution failed');
      } finally {
        if (seq === runSeqRef.current) {
          setIsRunning(false);
        }
      }
    },
    [stdin, xpAwardedForRun]
  );

  const handleStopRun = () => {
    runSeqRef.current++;
    compileAbortRef.current?.abort();
    setIsRunning(false);
    toast.info('Execution stopped');
  };

  useEffect(() => {
    try {
      localStorage.setItem(PROBLEM_CODES_KEY, JSON.stringify(problemCodes));
    } catch {
      // ignore
    }
  }, [problemCodes]);

  useEffect(() => {
    if (!autoDetect) {
      setDetectionUncertain(false);
      return;
    }

    // Check file extension first in Free Practice mode when a named file is active
    if (workspaceMode === 'free' && activeFile && !activeFile.name.startsWith('scratch.')) {
      const ext = activeFile.name.split('.').pop()?.toLowerCase() || '';
      const extLang = EXT_TO_LANG[ext];
      if (extLang && extLang !== activeFile.language) {
        setFiles((prev) =>
          prev.map((f) => (f.id === activeFile.id ? { ...f, language: extLang } : f))
        );
        setDetectionUncertain(false);
        return;
      }
    }

    const trimmed = currentContent.trim();
    if (trimmed.length < 8) {
      setDetectedInfo(null);
      setDetectionUncertain(false);
      return;
    }

    const timer = window.setTimeout(() => {
      const detected = detectLanguage(currentContent);
      setDetectedInfo(detected);

      if (detected.confidence >= 20) {
        setDetectionUncertain(false);
        if (detected.languageKey !== currentLanguage) {
          if (workspaceMode === 'problem') {
            // Preserve the student's code when auto-detect switches language
            const nextKey = activeChallenge ? `${activeChallenge.id}::${detected.languageKey}` : '';
            if (nextKey) {
              setProblemCodes((prev) =>
                prev[nextKey] !== undefined ? prev : { ...prev, [nextKey]: currentContent }
              );
            }
            setProblemLanguage(detected.languageKey);
          } else if (!activeFile) {
            setScratchLanguage(detected.languageKey);
          } else {
            setFiles((prev) =>
              prev.map((f) => {
                if (f.id !== activeFile.id) return f;
                const isDefaultOrScratch =
                  f.name.startsWith('scratch.') ||
                  f.name === SUPPORTED_LANGUAGES[f.language]?.file;
                const ext = SUPPORTED_LANGUAGES[detected.languageKey]?.file.split('.').pop() || 'txt';
                const base = f.name.split('.')[0] || 'main';
                const nextName = isDefaultOrScratch ? `${base}.${ext}` : f.name;
                return { ...f, language: detected.languageKey, name: nextName };
              })
            );
          }
        }
      } else if (trimmed.length >= 20) {
        // Uncertain detection: keep current language and prompt student to select one
        setDetectionUncertain(true);
      } else {
        setDetectionUncertain(false);
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [autoDetect, currentContent, currentLanguage, workspaceMode, activeFile, activeChallenge]);

  const handleCodeChange = (val: string | undefined) => {
    const next = val ?? '';
    setSavedLabel('Saving...');

    if (workspaceMode === 'problem' && problemCodeKey) {
      setProblemCodes((prev) => ({ ...prev, [problemCodeKey]: next }));
      return;
    }

    if (!activeFile) {
      setScratchCode(next);
      return;
    }

    setFiles((prev) =>
      prev.map((f) => (f.id === activeFile.id ? { ...f, content: next } : f))
    );
  };

  useEffect(() => {
    if (!currentContent.trim()) {
      setResult(null);
      lastCompiledHashRef.current = '';
      return;
    }
    if (!autoCompile) return;
    if (!isMeaningfulCode(currentContent)) return;
    const needsStdin = /(input\s*\(|scanf\s*\(|cin\s*>>|readline|scanner)/i.test(currentContent);
    if (needsStdin && !stdin.trim()) return;

    const hash = `${currentLanguage}::${stdin}::${currentContent}`;
    if (hash === lastCompiledHashRef.current) return;

    const timer = setTimeout(() => {
      executeSource(currentContent, currentLanguage, true);
    }, 380);

    return () => clearTimeout(timer);
  }, [autoCompile, currentContent, currentLanguage, stdin, executeSource]);

  const handleAutoDetectClick = () => {
    const trimmed = currentContent.trim();
    if (trimmed.length >= 6) {
      const detected = detectLanguage(currentContent);
      setDetectedInfo(detected);
      if (detected.confidence >= 15 && detected.languageKey !== currentLanguage) {
        setAutoDetect(true);
        if (!activeFile) {
          setScratchLanguage(detected.languageKey);
        } else {
          const ext = SUPPORTED_LANGUAGES[detected.languageKey]?.file.split('.').pop() || 'txt';
          const base = activeFile.name.split('.')[0] || 'main';
          const nextName =
            activeFile.name.startsWith('scratch.') ||
            activeFile.name === SUPPORTED_LANGUAGES[activeFile.language]?.file
              ? `${base}.${ext}`
              : activeFile.name;
          setFiles((prev) =>
            prev.map((f) =>
              f.id === activeFile.id ? { ...f, language: detected.languageKey, name: nextName } : f
            )
          );
        }
        toast.success(`Detected ${detected.name} (${detected.confidence}%)`);
        return;
      }
      if (!autoDetect) {
        setAutoDetect(true);
        toast.success(`Auto-Detect ON (${detected.name})`);
        return;
      }
    }
    setAutoDetect((v) => !v);
  };

  const handleAutoDetectEnable = () => {
    setAutoDetect(true);
    setDetectionUncertain(false);
    if (currentContent.trim().length >= 8) {
      const detected = detectLanguage(currentContent);
      setDetectedInfo(detected);
      if (detected.confidence >= 20 && detected.languageKey !== currentLanguage) {
        if (workspaceMode === 'problem') {
          const nextKey = activeChallenge ? `${activeChallenge.id}::${detected.languageKey}` : '';
          if (nextKey && currentContent.trim()) {
            setProblemCodes((prev) =>
              prev[nextKey] !== undefined ? prev : { ...prev, [nextKey]: currentContent }
            );
          }
          setProblemLanguage(detected.languageKey);
        } else if (!activeFile) {
          setScratchLanguage(detected.languageKey);
        } else {
          setFiles((prev) =>
            prev.map((f) =>
              f.id === activeFile.id ? { ...f, language: detected.languageKey } : f
            )
          );
        }
        toast.success(`Auto-detected ${detected.name}`);
      } else if (detected.confidence < 20 && currentContent.trim().length >= 20) {
        setDetectionUncertain(true);
        toast.info('Detection uncertain — please select a language.');
      } else {
        toast.success(`Auto-Detect enabled (${detected.name})`);
      }
    } else {
      toast.success('Auto-Detect enabled');
    }
  };

  const handleManualLanguageChange = (langKey: string) => {
    setAutoDetect(false);
    setDetectionUncertain(false);
    if (workspaceMode === 'problem') {
      // Never delete the student's code when switching languages
      if (activeChallenge) {
        const nextKey = `${activeChallenge.id}::${langKey}`;
        if (currentContent.trim()) {
          setProblemCodes((prev) =>
            prev[nextKey] !== undefined ? prev : { ...prev, [nextKey]: currentContent }
          );
        }
      }
      setProblemLanguage(langKey);
      return;
    }
    if (!activeFile) {
      setScratchLanguage(langKey);
      return;
    }
    const langCfg = SUPPORTED_LANGUAGES[langKey];
    const ext = langCfg?.file.split('.').pop() || 'txt';
    const base = activeFile.name.split('.')[0] || 'main';
    const nextName = `${base}.${ext}`;
    setFiles((prev) =>
      prev.map((f) =>
        f.id === activeFile.id ? { ...f, language: langKey, name: nextName } : f
      )
    );
  };

  const openSaveAsModal = useCallback(() => {
    if (activeFile) {
      setSaveAsName(activeFile.name);
    } else {
      const suggested = SUPPORTED_LANGUAGES[scratchLanguage]?.file || 'main.py';
      setSaveAsName(suggested);
    }
    setSaveAsModalOpen(true);
  }, [activeFile, scratchLanguage]);

  const handleConfirmSaveAs = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = saveAsName.trim();
    if (!trimmed) return;

    if (activeFile) {
      const nextLang = inferLanguageFromName(trimmed, activeFile.language);
      setFiles((prev) =>
        prev.map((f) => (f.id === activeFile.id ? { ...f, name: trimmed, language: nextLang } : f))
      );
      toast.success(`Renamed to ${trimmed}`);
    } else {
      const nextLang = inferLanguageFromName(trimmed, scratchLanguage);
      const created: WorkspaceFile = {
        id: `file-${Date.now()}`,
        name: trimmed,
        language: nextLang,
        content: scratchCode,
      };
      setFiles((prev) => [...prev, created]);
      setOpenTabIds((prev) => [...prev, created.id]);
      setActiveFileId(created.id);
      setScratchCode('');
      toast.success(`Saved as ${trimmed}`);
    }
    setSaveAsModalOpen(false);
  };

  const handleSelectFile = (id: string) => {
    setActiveFileId(id);
    if (!openTabIds.includes(id)) {
      setOpenTabIds((prev) => [...prev, id]);
    }
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setShowExplorer(false);
    }
  };

  const handleCloseTab = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const remaining = openTabIds.filter((t) => t !== id);
    setOpenTabIds(remaining);
    if (activeFileId === id) {
      setActiveFileId(remaining[remaining.length - 1] || '');
    }
  };

  const handleCreateFile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFileName.trim();
    if (!trimmed) {
      setCreatingFile(false);
      return;
    }
    const lang = inferLanguageFromName(trimmed, activeFile?.language || 'python');
    const created: WorkspaceFile = {
      id: `file-${Date.now()}`,
      name: trimmed,
      language: lang,
      content: '',
    };
    setFiles((prev) => [...prev, created]);
    setOpenTabIds((prev) => [...prev, created.id]);
    setActiveFileId(created.id);
    setNewFileName('');
    setCreatingFile(false);
  };

  const handleDeleteFile = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const nextFiles = files.filter((f) => f.id !== id);
    setFiles(nextFiles);
    const nextTabs = openTabIds.filter((t) => t !== id);
    setOpenTabIds(nextTabs);
    if (activeFileId === id) {
      setActiveFileId(nextTabs[nextTabs.length - 1] || nextFiles[0]?.id || '');
    }
  };

  const handleDownloadFile = () => {
    const fileName = activeFile?.name || SUPPORTED_LANGUAGES[scratchLanguage]?.file || 'scratch.txt';
    const blob = new Blob([currentContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${fileName}`);
  };

  const handleDuplicateFile = () => {
    if (!activeFile) {
      openSaveAsModal();
      return;
    }
    const parts = activeFile.name.split('.');
    const ext = parts.length > 1 ? `.${parts.pop()}` : '';
    const base = parts.join('.') || 'file';
    const copyFile: WorkspaceFile = {
      id: `file-${Date.now()}`,
      name: `${base}_copy${ext}`,
      language: activeFile.language,
      content: activeFile.content,
    };
    setFiles((prev) => [...prev, copyFile]);
    setOpenTabIds((prev) => [...prev, copyFile.id]);
    setActiveFileId(copyFile.id);
    toast.success(`Created ${copyFile.name}`);
  };

  const handleRunClick = useCallback(() => {
    if (isRunning) return;
    if (!currentContent.trim()) {
      toast.info('Write or paste code to run.');
      return;
    }
    const langToRun =
      autoDetect && currentContent.trim().length >= 6
        ? (() => {
            const d = detectLanguage(currentContent);
            if (d.confidence >= 20 && d.languageKey !== currentLanguage) {
              setDetectedInfo(d);
              if (activeFile) {
                setFiles((prev) =>
                  prev.map((f) => (f.id === activeFile.id ? { ...f, language: d.languageKey } : f))
                );
              } else {
                setScratchLanguage(d.languageKey);
              }
              return d.languageKey;
            }
            return currentLanguage;
          })()
        : currentLanguage;
    const resolvedStdin =
      stdin.trim()
        ? stdin
        : inputPrompts.length > 0 && multiInputs.every((v) => v.trim() !== '')
        ? multiInputs.join('\n')
        : '';

    if (inputPrompts.length > 0 && !resolvedStdin) {
      setTerminalOpen(true);
      setActiveBottomTab('output');
      setResult(null);
      setTimeout(() => multiInputRefs.current[0]?.focus(), 40);
      return;
    }

    executeSource(currentContent, langToRun, false, resolvedStdin || undefined);
  }, [activeFile, currentContent, currentLanguage, isRunning, autoDetect, executeSource, stdin, inputPrompts, multiInputs]);

  const openInteractiveTerminal = () => {
    setHasTerminalTab(true);
    setActiveBottomTab('terminal');
    setTerminalOpen(true);
  };

  const handleTerminalKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const nextIdx = cmdHistoryIdx === -1 ? cmdHistory.length - 1 : Math.max(0, cmdHistoryIdx - 1);
      setCmdHistoryIdx(nextIdx);
      setTerminalCmd(cmdHistory[nextIdx] || '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdHistoryIdx === -1) return;
      if (cmdHistoryIdx >= cmdHistory.length - 1) {
        setCmdHistoryIdx(-1);
        setTerminalCmd('');
      } else {
        const nextIdx = cmdHistoryIdx + 1;
        setCmdHistoryIdx(nextIdx);
        setTerminalCmd(cmdHistory[nextIdx] || '');
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const val = terminalCmd.trim();
      if (!val) return;
      const commands = ['help', 'ls', 'ls -l', 'pwd', 'whoami', 'date', 'cat', 'touch', 'rm', 'run', 'python', 'python3', 'node', 'java', 'status', 'echo', 'clear'];
      const parts = val.split(/\s+/);
      if (parts.length === 1) {
        const match = commands.find((c) => c.startsWith(parts[0].toLowerCase()));
        if (match) setTerminalCmd(match + ' ');
      } else {
        const last = parts[parts.length - 1];
        const fileMatch = files.find((f) => f.name.toLowerCase().startsWith(last.toLowerCase()));
        if (fileMatch) {
          parts[parts.length - 1] = fileMatch.name;
          setTerminalCmd(parts.join(' '));
        }
      }
    }
  };

  const handleTerminalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = terminalCmd.trim();
    if (!raw) return;
    setTerminalCmd('');
    setCmdHistory((prev) => [...prev.slice(-49), raw]);
    setCmdHistoryIdx(-1);

    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ');

    if (cmd === 'clear' || cmd === 'cls') {
      setTerminalHistory([]);
      return;
    }
    if (cmd === 'help') {
      setTerminalHistory((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          cmd: raw,
          output:
            'Commands: help, ls [-l], pwd, whoami, date, status, touch <file>, rm <file>, cat <file>, run [file], python3 [file], echo <text>, clear\nTip: Use Up/Down arrows for history and Tab for autocomplete.',
          tone: 'info',
        },
      ]);
      return;
    }
    if (cmd === 'ls') {
      const output =
        arg === '-l'
          ? files
              .map(
                (f) =>
                  `${f.language.padEnd(11)} ${String(f.content.length).padStart(6)}B  ${f.name}`
              )
              .join('\n') || '(empty workspace)'
          : files.map((f) => f.name).join('   ') || '(empty workspace)';
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output, tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'status') {
      setTerminalHistory((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          cmd: raw,
          output: `Active: ${currentFileName} (${currentLangObj.name} ${currentLangObj.version}) | Files: ${files.length} | Assist: ${isAssessment ? 'Assessment' : assistMode}`,
          tone: 'info',
        },
      ]);
      return;
    }
    if (cmd === 'touch') {
      if (!arg) {
        setTerminalHistory((prev) => [
          ...prev,
          { id: `t-${Date.now()}`, cmd: raw, output: 'Usage: touch <filename>', tone: 'error' },
        ]);
        return;
      }
      const lang = inferLanguageFromName(arg, currentLanguage);
      const created: WorkspaceFile = {
        id: `file-${Date.now()}`,
        name: arg,
        language: lang,
        content: '',
      };
      setFiles((prev) => [...prev, created]);
      setOpenTabIds((prev) => [...prev, created.id]);
      setActiveFileId(created.id);
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: `Created ${arg} (${lang})`, tone: 'success' },
      ]);
      return;
    }
    if (cmd === 'rm') {
      const target = files.find((f) => f.name === arg);
      if (!target) {
        setTerminalHistory((prev) => [
          ...prev,
          { id: `t-${Date.now()}`, cmd: raw, output: `rm: cannot remove '${arg}': No such file`, tone: 'error' },
        ]);
        return;
      }
      const nextFiles = files.filter((f) => f.id !== target.id);
      const nextTabs = openTabIds.filter((t) => t !== target.id);
      setFiles(nextFiles);
      setOpenTabIds(nextTabs);
      if (activeFileId === target.id) {
        setActiveFileId(nextTabs[nextTabs.length - 1] || nextFiles[0]?.id || '');
      }
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: `Removed ${target.name}`, tone: 'info' },
      ]);
      return;
    }
    if (cmd === 'pwd') {
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: '/home/student/kaizenq-workspace', tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'whoami') {
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: 'student@kaizenq.in', tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'date') {
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: new Date().toString(), tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'echo') {
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: arg, tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'cat') {
      const target = files.find((f) => f.name === arg) || activeFile;
      const content = target ? target.content : scratchCode;
      setTerminalHistory((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, cmd: raw, output: content || '(empty file)', tone: 'normal' },
      ]);
      return;
    }
    if (cmd === 'run' || cmd === 'python' || cmd === 'python3' || cmd === 'node' || cmd === 'java') {
      const target = arg ? files.find((f) => f.name === arg) : activeFile;
      const sourceToRun = target ? target.content : !arg ? currentContent : '';
      const baseLang = target ? target.language : currentLanguage;
      if (!sourceToRun.trim()) {
        setTerminalHistory((prev) => [
          ...prev,
          { id: `t-${Date.now()}`, cmd: raw, output: 'No code to execute in target file.', tone: 'error' },
        ]);
        return;
      }
      const runLang =
        autoDetect && sourceToRun.trim().length >= 6
          ? detectLanguage(sourceToRun).languageKey
          : baseLang;
      const execRes = await compileAndExecute(sourceToRun, runLang, stdin);
      setResult(execRes);
      const combined = [execRes.compileOutput, execRes.stdout, execRes.stderr].filter(Boolean).join('\n');
      setTerminalHistory((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          cmd: raw,
          output: combined || `(finished in ${Math.round(execRes.executionTimeMs)}ms)`,
          tone: execRes.success ? 'success' : 'error',
        },
      ]);
      return;
    }

    setTerminalHistory((prev) => [
      ...prev,
      { id: `t-${Date.now()}`, cmd: raw, output: `Command not found: ${cmd}. Type "help".`, tone: 'error' },
    ]);
  };

  const handleCopy = async () => {
    if (!currentContent) return;
    await navigator.clipboard.writeText(currentContent);
    setCopied(true);
    toast.success('Copied to clipboard');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleClearEditor = () => {
    setResetConfirmOpen(true);
  };

  const handleConfirmReset = () => {
    if (workspaceMode === 'problem' && problemCodeKey) {
      setProblemCodes((prev) => {
        const copy = { ...prev };
        delete copy[problemCodeKey];
        return copy;
      });
      toast.success('Reset to starter template');
    } else if (!activeFile) {
      setScratchCode('');
      toast.success('Editor cleared');
    } else {
      setFiles((prev) => prev.map((f) => (f.id === activeFile.id ? { ...f, content: '' } : f)));
      toast.success('File cleared');
    }
    setDetectedInfo(null);
    setDetectionUncertain(false);
    setResult(null);
    lastCompiledHashRef.current = '';
    setResetConfirmOpen(false);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      rootRef.current?.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const startProblemResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = problemPanelWidth;
    const onMove = (ev: MouseEvent) => {
      setProblemPanelWidth(Math.min(640, Math.max(280, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handlePrevProblem = useCallback(() => {
    if (challenges.length <= 1) return;
    setProblemIndex((idx) => (idx - 1 + challenges.length) % challenges.length);
  }, [challenges.length]);

  const handleNextProblem = useCallback(() => {
    if (challenges.length <= 1) return;
    setProblemIndex((idx) => (idx + 1) % challenges.length);
  }, [challenges.length]);

  const handleSubmitClick = useCallback(async () => {
    if (!activeChallenge || isSubmitting || isRunning) return;
    if (!currentContent.trim()) {
      toast.info('Write code before submitting.');
      return;
    }
    if (autoClearConsole) {
      setResult(null);
      setLastTestSummary(null);
      setLastTestTimeMs(null);
    }
    setIsSubmitting(true);
    setTerminalOpen(true);
    setActiveBottomTab('result');
    setMobilePane('output');
    try {
      const startedAt = performance.now();
      const testRes = await testRunner.runTests(activeChallenge.id, currentLanguage, currentContent);
      const elapsedMs = Math.max(12, Math.round(performance.now() - startedAt));
      setLastTestSummary(testRes);
      setLastTestTimeMs(elapsedMs);
      const firstFailedIdx = testRes.testCaseResults.findIndex((r) => !r.passed);
      setSelectedResultCaseIdx(firstFailedIdx >= 0 ? firstFailedIdx : 0);
      const attempt: Attempt = {
        id: `sub-${Date.now()}`,
        timestamp: new Date().toISOString(),
        code: currentContent,
        language: currentLanguage,
        result: testRes.passed ? 'Passed' : 'Failed',
        passedCount: testRes.passedCount,
        failedCount: testRes.failedCount,
        totalCount: testRes.totalCount,
        runTimeMs: elapsedMs,
        memoryMb: 24,
      };
      setProblemSubmissionsMap((prev) => {
        const next = {
          ...prev,
          [activeChallenge.id]: [attempt, ...(prev[activeChallenge.id] || [])].slice(0, 25),
        };
        try {
          localStorage.setItem(PROBLEM_SUBMISSIONS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (testRes.passed) {
        toast.success(`Accepted! ${testRes.passedCount}/${testRes.totalCount} test cases passed.`);
      } else {
        toast.error(`${testRes.passedCount}/${testRes.totalCount} test cases passed.`);
      }
      setProblemTab('submissions');
    } finally {
      setIsSubmitting(false);
    }
  }, [activeChallenge, currentContent, currentLanguage, isRunning, isSubmitting, autoClearConsole]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'Enter') {
        if (workspaceMode === 'problem') {
          e.preventDefault();
          handleSubmitClick();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunClick();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        clearConsole();
        toast.info('Console cleared');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!activeFile) {
          openSaveAsModal();
        } else {
          setSavedLabel('Saved just now');
          toast.success('Workspace saved');
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setShowExplorer((v) => !v);
      } else if (e.key === 'Escape') {
        setResetConfirmOpen(false);
        setShowShortcutsModal(false);
        setSaveAsModalOpen(false);
        setLangPickerOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setHasTerminalTab(true);
        setActiveBottomTab('terminal');
        setTerminalOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRunClick, handleSubmitClick, workspaceMode, clearConsole, activeFile, openSaveAsModal]);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.min(360, Math.max(180, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startBottomResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = bottomHeight;
    const onMove = (ev: MouseEvent) => {
      setBottomHeight(Math.min(440, Math.max(140, startH - (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startBottomTouchResize = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    const startY = touch.clientY;
    const startH = bottomHeight;
    const onMove = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (!t) return;
      setBottomHeight(Math.min(420, Math.max(120, startH - (t.clientY - startY))));
    };
    const onEnd = () => {
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
    };
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
  };

  const triggerEditorAction = (action: 'undo' | 'redo' | 'format') => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus();
    if (action === 'undo') ed.trigger('menu', 'undo', null);
    if (action === 'redo') ed.trigger('menu', 'redo', null);
    if (action === 'format') ed.getAction('editor.action.formatDocument')?.run();
  };

  const allLanguages = Object.values(SUPPORTED_LANGUAGES);
  const filteredLanguages = allLanguages.filter((l) => {
    const q = langSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      l.name.toLowerCase().includes(q) ||
      l.key.toLowerCase().includes(q) ||
      l.version.toLowerCase().includes(q)
    );
  });
  const currentLangObj =
    SUPPORTED_LANGUAGES[currentLanguage || 'python'] || SUPPORTED_LANGUAGES.python;

  const iconBtnClass = isDark
    ? 'h-8 w-8 shrink-0 rounded-[10px] border border-white/10 bg-white/[0.04] hover:bg-white/[0.12] hover:border-[#38bdf8]/40 text-slate-300 hover:text-white inline-flex items-center justify-center active:scale-95 transition-all duration-150 cursor-pointer'
    : 'h-8 w-8 shrink-0 rounded-[10px] border border-slate-200/90 bg-white/85 hover:bg-white hover:border-[#0284c7]/40 text-slate-700 hover:text-slate-950 inline-flex items-center justify-center shadow-xs active:scale-95 transition-all duration-150 cursor-pointer';

  const runStateLabel = isRunning
    ? 'Running'
    : isWaitingForInput
    ? 'Waiting for Input'
    : result
    ? result.success
      ? 'Success'
      : 'Error'
    : 'Idle';

  return (
    <div
      ref={rootRef}
      className={`kq-ide-root relative w-full max-w-[100dvw] h-[100dvh] flex flex-col select-none overflow-hidden ${
        isDark ? 'is-dark' : ''
      }`}
    >
      {/* Ambient Glassmorphism Backdrop Orbs (Desktop only for 60fps mobile) */}
      <div aria-hidden="true" className="pointer-events-none hidden md:block absolute inset-0 overflow-hidden">
        <div
          className={`absolute -top-28 -left-24 w-96 h-96 rounded-full blur-3xl ${
            isDark ? 'bg-[#0284c7]/20' : 'bg-[#38bdf8]/22'
          }`}
        />
        <div
          className={`absolute top-1/3 -right-28 w-[28rem] h-[28rem] rounded-full blur-3xl ${
            isDark ? 'bg-indigo-500/16' : 'bg-sky-300/25'
          }`}
        />
      </div>

      {/* 1. Top Bar — on mobile let it wrap to a second row instead of
          overlapping (logo over Run) or cutting controls off. Direct-child
          selectors target WorkspaceTopBar's root without editing that file;
          overflow stays visible so its language dropdown is not clipped. */}
      <div className="relative z-30 shrink-0 min-w-0 max-w-full max-md:[&>*]:h-auto max-md:[&>*]:min-h-11 max-md:[&>*]:flex-wrap max-md:[&>*]:gap-x-2 max-md:[&>*]:gap-y-1 max-md:[&>*]:px-2 max-md:[&>*]:py-1.5 max-md:[&_*]:min-w-0 max-md:[&_button]:shrink-0 max-md:[&_img]:max-h-6 max-md:[&_img]:w-auto max-md:[&_h1]:hidden">
      <WorkspaceTopBar
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onBack={onBack}
        mode={workspaceMode}
        onModeChange={setWorkspaceMode}
        problemTitle={activeChallenge?.title}
        problemIndex={problemIndex}
        problemCount={challenges.length}
        onPrevProblem={handlePrevProblem}
        onNextProblem={handleNextProblem}
        isProblemCollapsed={!problemPanelOpen}
        onExpandProblem={() => setProblemPanelOpen(true)}
        elapsedSeconds={elapsedSeconds}
        timerRunning={timerRunning}
        onToggleTimer={() => setTimerRunning((r) => !r)}
        onResetTimer={() => setElapsedSeconds(0)}
        isRunning={isRunning}
        isSubmitting={isSubmitting}
        onRun={handleRunClick}
        onStop={handleStopRun}
        onSubmit={handleSubmitClick}
        userName={userProfile?.fullName || userProfile?.name || user?.displayName || undefined}
        userPhotoUrl={userProfile?.photoURL || user?.photoURL || null}
        currentLanguage={currentLanguage}
        autoDetect={autoDetect}
        detectionUncertain={detectionUncertain}
        onSelectAutoDetect={handleAutoDetectEnable}
        onSelectLanguage={handleManualLanguageChange}
      />
      </div>

      {/* Mobile action bar: language + Run/Stop + Submit always fit and stay
          reachable on small screens, whatever the top bar wraps to. */}
      <div
        className={`md:hidden relative z-20 shrink-0 flex items-center gap-2 px-2 py-1.5 border-b ${
          isDark ? 'bg-[#0b1120] border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <label className="sr-only" htmlFor="kq-mobile-language">Language</label>
        <select
          id="kq-mobile-language"
          value={autoDetect ? 'auto' : currentLanguage}
          onChange={(e) =>
            e.target.value === 'auto'
              ? handleAutoDetectEnable()
              : handleManualLanguageChange(e.target.value)
          }
          className={`h-9 min-w-0 flex-1 basis-0 max-w-[40%] truncate rounded-lg border px-2 text-xs font-semibold cursor-pointer focus:outline-none focus:border-[#38bdf8] ${
            isDark
              ? 'bg-slate-900 border-white/15 text-slate-100'
              : 'bg-slate-50 border-slate-300 text-slate-900'
          }`}
        >
          <option value="auto">Auto ({currentLangObj.name})</option>
          {allLanguages.map((lang) => (
            <option key={lang.key} value={lang.key}>
              {lang.name}
            </option>
          ))}
        </select>
        {isRunning ? (
          <button
            type="button"
            onClick={handleStopRun}
            className="h-9 flex-1 basis-0 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Square className="w-3.5 h-3.5 shrink-0" />
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={handleRunClick}
            disabled={isSubmitting}
            className="h-9 flex-1 basis-0 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-50 text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-transform"
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            Run
          </button>
        )}
        {workspaceMode === 'problem' && (
          <button
            type="button"
            onClick={handleSubmitClick}
            disabled={isSubmitting || isRunning}
            className="h-9 flex-1 basis-0 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-transform"
          >
            {isSubmitting && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />}
            <span className="truncate">{isSubmitting ? 'Judging' : 'Submit'}</span>
          </button>
        )}
      </div>

      {detectionUncertain && autoDetect && (
        <div
          className={`relative z-20 shrink-0 px-2.5 sm:px-4 py-1 text-[11px] sm:text-xs flex items-center justify-between gap-2 border-b ${
            isDark
              ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="min-w-0 truncate sm:whitespace-normal">
            Auto-detect uncertain (keeping <strong>{currentLangObj.name}</strong>)
            <span className="hidden sm:inline">. Please select a language from the top bar.</span>
          </span>
          <button
            type="button"
            onClick={() => setDetectionUncertain(false)}
            className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/10 cursor-pointer"
            aria-label="Dismiss auto-detect notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Tab Switcher (Problem / Code / Output) */}
      <div
        role="tablist"
        aria-label="Mobile workspace panels"
        className={`md:hidden relative z-20 min-h-11 px-2 py-1 flex items-center gap-1.5 border-b shrink-0 ${
          isDark ? 'bg-[#0b1120] border-slate-800' : 'bg-slate-50 border-slate-200'
        }`}
      >
        {(
          [
            ...(workspaceMode === 'problem' ? [{ id: 'problem' as const, label: 'Problem' }] : []),
            { id: 'code' as const, label: 'Code' },
            { id: 'output' as const, label: 'Output' },
          ]
        ).map((pane) => {
          const active = mobilePane === pane.id;
          return (
            <button
              key={pane.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setMobilePane(pane.id)}
              className={`flex-1 basis-0 min-w-0 h-9 px-1 truncate rounded-lg text-[13px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                active
                  ? 'bg-[#0284c7] text-white'
                  : isDark
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="truncate">{pane.label}</span>
              {pane.id === 'output' && errorDetailText && !isWaitingForInput && (
                <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-rose-500" aria-label="has errors" />
              )}
            </button>
          );
        })}
      </div>

      {/* Mobile/Tablet Language Mismatch Banner */}
      {languageMismatch && mismatchDismissedFor !== `${languageMismatch.languageKey}:${currentLanguage}` && (
        <div
          className={`xl:hidden relative z-20 shrink-0 px-2.5 py-1 text-[11px] flex items-center justify-between gap-1.5 border-b ${
            isDark
              ? 'bg-amber-500/15 border-amber-400/30 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="min-w-0 truncate">
            Code looks like <strong>{languageMismatch.name}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              handleManualLanguageChange(languageMismatch.languageKey);
              setAutoDetect(true);
            }}
            className="h-7 shrink-0 px-2 rounded-md font-bold text-[#38bdf8] hover:underline cursor-pointer"
          >
            Switch<span className="hidden sm:inline"> to {languageMismatch.name}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setMismatchDismissedFor(`${languageMismatch.languageKey}:${currentLanguage}`)
            }
            className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-black/10 cursor-pointer"
            aria-label="Dismiss language suggestion"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* First-time Onboarding Tip */}
      {showOnboarding && (
        <div
          className={`relative z-20 shrink-0 px-2.5 sm:px-4 py-1 sm:py-2 text-[11px] sm:text-xs flex items-center justify-between gap-2 border-b ${
            isDark
              ? 'bg-[#0284c7]/15 border-[#38bdf8]/25 text-sky-200'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
            <span className="truncate sm:whitespace-normal">
              Welcome to <strong>KaizenQ Live IDE</strong>! Write code in 30+ languages and tap{' '}
              <span className="font-semibold text-[#38bdf8]">Run</span>
              <span className="hidden sm:inline">
                {' '}(or <kbd className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-[10px]">Ctrl + Enter</kbd>)
              </span>
              .
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              localStorage.setItem(ONBOARD_KEY, '1');
              setShowOnboarding(false);
            }}
            className="h-7 shrink-0 px-2 rounded-md font-semibold hover:underline cursor-pointer"
          >
            Got it
          </button>
        </div>
      )}

      {/* 2. Main Workspace Area */}
      <div className="relative z-10 flex-1 flex min-h-0 overflow-hidden">
        {/* Left Panel: Practice Problem Description / Hints / Submissions */}
        {workspaceMode === 'problem' && activeChallenge && (problemPanelOpen || mobilePane === 'problem') && (
          <>
            <div
              style={{ '--kq-problem-w': `${problemPanelWidth}px` } as React.CSSProperties}
              className={`${
                mobilePane === 'problem' ? 'flex w-full' : 'hidden'
              } ${
                problemPanelOpen ? 'md:flex md:w-[var(--kq-problem-w)]' : 'md:hidden'
              } shrink-0 border-r min-h-0 ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}
            >
              <ProblemPanel
                challenge={activeChallenge}
                isDark={isDark}
                activeTab={problemTab}
                onTabChange={setProblemTab}
                submissions={currentProblemSubmissions}
                onCollapse={() => setProblemPanelOpen(false)}
                onLoadSubmissionCode={(code, language) => {
                  handleManualLanguageChange(language);
                  handleCodeChange(code);
                  toast.success('Loaded submission code into editor');
                  setMobilePane('code');
                }}
              />
            </div>

            {problemPanelOpen && (
              <div
                onMouseDown={startProblemResize}
                className="kq-ide-resizer-x hidden md:block shrink-0"
                title="Drag to resize problem panel"
              />
            )}
          </>
        )}

        {/* Free Practice Mode: Collapsible File Explorer */}
        {workspaceMode === 'free' && showExplorer && (
          <>
            {/* Mobile Backdrop for Explorer Drawer */}
            <div
              onClick={() => setShowExplorer(false)}
              className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs md:hidden"
              aria-hidden="true"
            />
            <aside
              style={{ '--kq-sidebar-w': `${sidebarWidth}px` } as React.CSSProperties}
              className={`fixed inset-y-0 left-0 z-40 w-[272px] max-w-[85vw] md:static md:z-auto md:w-[var(--kq-sidebar-w)] shrink-0 border-r backdrop-blur-xl flex flex-col min-h-0 shadow-2xl md:shadow-none ${
                isDark ? 'bg-slate-900/95 md:bg-slate-900/50 border-white/10' : 'bg-white/95 md:bg-white/65 border-slate-200/80'
              }`}
            >
              <div className="h-9 px-3 flex items-center justify-between border-b border-inherit">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-[#38bdf8]" />
                  Workspace
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCreatingFile(true)}
                    className="p-1 rounded-md hover:bg-[#0284c7]/20 text-slate-400 hover:text-[#38bdf8] cursor-pointer"
                    title="New File"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowExplorer(false)}
                    className="p-1 rounded-md md:hidden hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                    title="Close Explorer"
                    aria-label="Close Explorer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {creatingFile && (
                  <form onSubmit={handleCreateFile} className="pb-1">
                    <input
                      ref={newFileInputRef}
                      type="text"
                      value={newFileName}
                      onChange={(e) => setNewFileName(e.target.value)}
                      onBlur={() => setCreatingFile(false)}
                      placeholder="e.g. main.py"
                      className={`w-full px-2.5 py-1.5 rounded-lg text-xs border backdrop-blur-md focus:outline-none focus:border-[#38bdf8] ${
                        isDark ? 'bg-slate-950/75 border-white/15 text-white' : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </form>
                )}

                {files.length === 0 && !creatingFile && (
                  <div className="px-2 py-6 text-center space-y-2">
                    <p className="text-[11px] text-slate-400">No files yet</p>
                    <button
                      type="button"
                      onClick={() => setCreatingFile(true)}
                      className="px-3 py-1.5 rounded-[10px] bg-[#0284c7] hover:bg-[#0369a1] text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      New File
                    </button>
                  </div>
                )}

                {files.map((file) => {
                  const isSelected = file.id === activeFile?.id;
                  return (
                    <div
                      key={file.id}
                      onClick={() => handleSelectFile(file.id)}
                      className={`group flex items-center justify-between px-2.5 py-2 rounded-[10px] text-xs cursor-pointer transition-all ${
                        isSelected
                          ? isDark
                            ? 'bg-[#0284c7]/20 text-sky-200 border border-[#38bdf8]/35 font-semibold'
                            : 'bg-sky-50 text-[#0284c7] border border-sky-200 font-semibold'
                          : isDark
                          ? 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                          : 'text-slate-600 hover:bg-white/80 hover:text-slate-900'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <LanguageLogo langKey={file.language} size="sm" />
                        <span className="truncate">{file.name}</span>
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteFile(e, file.id)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                        title="Delete file"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Student Quick Checklist Card */}
              <div className="p-2.5 border-t border-inherit">
                <div
                  className={`rounded-xl p-2.5 border space-y-2 text-[11px] ${
                    isDark
                      ? 'bg-slate-950/55 border-white/10 text-slate-300'
                      : 'bg-white/80 border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="inline-flex items-center gap-1.5 text-[#38bdf8]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Session Check
                    </span>
                    <span className="text-[10px] text-emerald-400 font-semibold">
                      {result?.success ? '+10 XP' : 'Ready'}
                    </span>
                  </div>
                  <p className="text-[10px] opacity-75 leading-relaxed m-0">
                    Write code, inspect Code Flow, and run to verify your output.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunClick}
                    className="w-full py-1.5 rounded-lg bg-[#0284c7]/15 hover:bg-[#0284c7]/25 text-[#38bdf8] font-bold text-[10px] cursor-pointer transition-colors"
                  >
                    Check My Output
                  </button>
                </div>
              </div>
            </aside>

            <div
              onMouseDown={startSidebarResize}
              className="kq-ide-resizer-x hidden md:block shrink-0"
              title="Drag to resize sidebar"
            />
          </>
        )}

        {/* Center/Right: Editor + Bottom Output Panel */}
        <div
          className={`flex-1 flex-col min-w-0 min-h-0 ${
            workspaceMode === 'problem' && mobilePane === 'problem' ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Open File Tabs + Editor Toolbar */}
          <div
            className={`min-h-9 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-1 border-b backdrop-blur-xl shrink-0 ${
              workspaceMode === 'problem' && mobilePane === 'output' ? 'hidden md:flex' : 'flex'
            } ${
              isDark ? 'bg-slate-900/45 border-white/10' : 'bg-white/60 border-slate-200/80'
            }`}
          >
            <div className="flex items-center overflow-x-auto min-w-0 flex-1 h-9 no-scrollbar">
              {workspaceMode === 'problem' ? (
                <div
                  className={`h-full px-2.5 sm:px-3.5 flex items-center gap-1.5 sm:gap-2 text-xs min-w-0 font-medium border-r shrink-0 transition-all ${
                    isDark
                      ? 'bg-slate-950/65 text-white border-t-2 border-t-[#38bdf8] border-r-white/10'
                      : 'bg-white/95 text-slate-950 border-t-2 border-t-[#0284c7] border-r-slate-200'
                  }`}
                >
                  <LanguageLogo langKey={currentLanguage} size="sm" />
                  <span className="max-w-[38vw] sm:max-w-none truncate">{currentFileName}</span>
                  {autoDetect && (
                    <span className="px-1.5 py-0.5 rounded bg-[#0284c7]/15 text-[#0284c7] text-[9px] font-bold uppercase tracking-wide">
                      Auto
                    </span>
                  )}
                </div>
              ) : (
                <>
                  {!activeFile && (
                    <button
                      type="button"
                      onClick={openSaveAsModal}
                      className={`h-full px-2.5 sm:px-3.5 flex items-center gap-1.5 sm:gap-2 text-xs min-w-0 font-medium border-r cursor-pointer shrink-0 transition-all ${
                        isDark
                          ? 'bg-slate-950/65 text-white border-t-2 border-t-[#38bdf8] border-r-white/10'
                          : 'bg-white/95 text-slate-950 border-t-2 border-t-[#0284c7] border-r-slate-200'
                      }`}
                      title="Click to name & save this file"
                    >
                      <LanguageLogo langKey={currentLanguage} size="sm" />
                      <span>{scratchCode.trim() ? 'Untitled*' : 'Untitled'}</span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0284c7]/20 text-[#38bdf8] text-[10px] font-bold">
                        <Save className="w-2.5 h-2.5" />
                        Save
                      </span>
                    </button>
                  )}
                  {openTabIds.map((tabId) => {
                    const file = files.find((f) => f.id === tabId);
                    if (!file) return null;
                    const isTabActive = file.id === activeFile?.id;
                    return (
                      <div
                        key={file.id}
                        onClick={() => setActiveFileId(file.id)}
                        className={`h-full px-2.5 sm:px-3.5 flex items-center gap-1.5 sm:gap-2 text-xs min-w-0 font-medium border-r cursor-pointer shrink-0 transition-all ${
                          isTabActive
                            ? isDark
                              ? 'bg-slate-950/65 text-white border-t-2 border-t-[#38bdf8] border-r-white/10'
                              : 'bg-white/95 text-slate-950 border-t-2 border-t-[#0284c7] border-r-slate-200'
                            : isDark
                            ? 'text-slate-400 hover:text-slate-200 border-r-white/10'
                            : 'text-slate-600 hover:text-slate-900 border-r-slate-200'
                        }`}
                      >
                        <LanguageLogo langKey={file.language} size="sm" />
                        <span className="max-w-[30vw] sm:max-w-none truncate">{file.name}</span>
                        <button
                          type="button"
                          onClick={(e) => handleCloseTab(e, file.id)}
                          className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                          aria-label={`Close ${file.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setShowExplorer(true);
                      setCreatingFile(true);
                    }}
                    className="px-2.5 h-full text-slate-400 hover:text-[#38bdf8] cursor-pointer"
                    title="New File"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-0.5 sm:gap-1 pr-1.5 sm:pr-2 text-[10px] shrink-0 ml-auto">
              {workspaceMode === 'free' && (
                <button
                  type="button"
                  onClick={() => setShowExplorer((v) => !v)}
                  className="px-1.5 py-1 rounded hover:bg-white/10 text-slate-400 hover:text-[#38bdf8] cursor-pointer"
                  title="Toggle Explorer (Ctrl+B)"
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                </button>
              )}

              <span
                className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                  isDark ? 'bg-slate-800/80 text-slate-300' : 'bg-slate-100 text-slate-600'
                }`}
                title="Active Language (change from top bar)"
              >
                {currentLangObj.name}
              </span>

              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(11, s - 1))}
                className={`px-1.5 py-0.5 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0284c7] ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                }`}
                title="Decrease Font Size"
                aria-label="Decrease Font Size"
              >
                A-
              </button>
              <span className={`hidden min-[400px]:inline font-mono ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>{fontSize}px</span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(22, s + 1))}
                className={`px-1.5 py-0.5 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0284c7] ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                }`}
                title="Increase Font Size"
                aria-label="Increase Font Size"
              >
                A+
              </button>

              <button
                type="button"
                onClick={handleClearEditor}
                className={`p-1 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0284c7] ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                }`}
                title="Reset Code"
                aria-label="Reset Code"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowShortcutsModal(true)}
                className={`hidden sm:block p-1 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0284c7] ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                }`}
                title="Keyboard Shortcuts"
                aria-label="Keyboard Shortcuts"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className={`hidden sm:block p-1 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0284c7] ${
                  isDark ? 'text-slate-400 hover:text-white hover:bg-white/10' : 'text-slate-600 hover:text-slate-950 hover:bg-slate-200/70'
                }`}
                title="Toggle Fullscreen"
                aria-label="Toggle Fullscreen"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Monaco Editor */}
          <div
            className={`flex-1 min-h-0 relative ${
              workspaceMode === 'problem' && mobilePane === 'output' ? 'hidden md:block' : 'block'
            } ${isDark ? 'bg-slate-950/90 md:bg-slate-950/60' : 'bg-white/95 md:bg-white/80'} md:backdrop-blur-md`}
          >
            <Editor
              height="100%"
              language={LANG_TO_MONACO[currentLanguage || 'python'] || 'plaintext'}
              theme={isDark ? 'vs-dark' : 'light'}
              value={currentContent}
              onChange={handleCodeChange}
              onMount={(editor, monaco) => {
                editorRef.current = editor;
                assistHandleRef.current?.dispose();
                assistHandleRef.current = setupCodeAssist(monaco, editor, {
                  mode: assistMode,
                  isAssessment,
                });
                editor.onDidChangeCursorPosition((e) => {
                  setCursorPos({ line: e.position.lineNumber, col: e.position.column });
                });
              }}
              options={{
                fontSize,
                lineHeight: Math.round(fontSize * 1.55),
                fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                fontLigatures: typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
                glyphMargin: false,
                lineNumbersMinChars: 3,
                tabSize: 4,
                insertSpaces: true,
                autoIndent: 'full',
                quickSuggestions: !isAssessment,
                suggestOnTriggerCharacters: !isAssessment,
                tabCompletion: 'on',
                inlineSuggest: { enabled: !isAssessment && assistMode === 'pro' },
                matchBrackets: 'always',
                bracketPairColorization: { enabled: true },
                guides: { indentation: true },
                renderLineHighlight: 'all',
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                padding: { top: 14, bottom: 14 },
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                wordWrap: 'on',
              }}
            />
          </div>

          {terminalOpen && (
            <div
              onMouseDown={startBottomResize}
              onTouchStart={startBottomTouchResize}
              className="kq-ide-resizer-y hidden md:block shrink-0 touch-none"
              title="Drag to resize output panel"
            />
          )}

          {/* Resizable Bottom Panel: Test Cases / Result / Shell */}
          <div
            style={terminalOpen ? ({ '--kq-bottom-h': `${bottomHeight}px` } as React.CSSProperties) : undefined}
            className={`border-t backdrop-blur-xl shrink-0 flex-col transition-colors ${
              mobilePane === 'output' ? 'flex flex-1 min-h-0' : 'hidden md:flex'
            } ${
              terminalOpen ? 'md:h-[var(--kq-bottom-h)]' : 'md:h-9'
            } ${
              isDark
                ? 'bg-[#0b1120] border-white/10 text-slate-200'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div
              className={`min-h-10 sm:h-9 px-1.5 sm:px-3.5 py-0.5 sm:py-0 flex items-center justify-between gap-1 sm:gap-2 border-b shrink-0 ${
                isDark ? 'border-white/10 bg-[#0b1120]' : 'border-slate-200 bg-slate-50/90'
              }`}
            >
              <div className="flex items-center gap-0.5 sm:gap-1 text-[10px] sm:text-[11px] font-bold uppercase tracking-wide sm:tracking-wider overflow-x-auto min-w-0 flex-1 no-scrollbar whitespace-nowrap">
                {workspaceMode === 'problem' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBottomTab('testcases');
                        setTerminalOpen(true);
                      }}
                      className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                        activeBottomTab === 'testcases'
                          ? 'border-[#0284c7] text-[#0284c7] bg-[#0284c7]/10'
                          : isDark
                          ? 'border-transparent text-slate-400 hover:text-slate-200'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Test Cases</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveBottomTab('result');
                        setTerminalOpen(true);
                      }}
                      className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                        activeBottomTab === 'result'
                          ? 'border-[#0284c7] text-[#0284c7] bg-[#0284c7]/10'
                          : isDark
                          ? 'border-transparent text-slate-400 hover:text-slate-200'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Result</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab('output');
                    setTerminalOpen(true);
                  }}
                  className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                    activeBottomTab === 'output'
                      ? 'border-[#0284c7] text-[#0284c7] bg-[#0284c7]/10'
                      : isDark
                      ? 'border-transparent text-slate-400 hover:text-slate-200'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <FileOutput className="w-3.5 h-3.5" />
                  <span>Shell</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab('errors');
                    setTerminalOpen(true);
                  }}
                  className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                    activeBottomTab === 'errors'
                      ? 'border-rose-500 text-rose-500 bg-rose-500/10'
                      : isDark
                      ? 'border-transparent text-slate-400 hover:text-slate-200'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Errors</span>
                  {errorDetailText && !isWaitingForInput && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab('flow');
                    setTerminalOpen(true);
                  }}
                  className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                    activeBottomTab === 'flow'
                      ? 'border-violet-500 text-violet-500 bg-violet-500/10'
                      : isDark
                      ? 'border-transparent text-slate-400 hover:text-slate-200'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>Code Flow</span>
                </button>

                {hasTerminalTab && (
                  <div
                    className={`inline-flex items-center gap-1 rounded-md border-b-2 transition-colors ${
                      activeBottomTab === 'terminal'
                        ? 'border-emerald-500 text-emerald-500 bg-emerald-500/10'
                        : isDark
                        ? 'border-transparent text-slate-400 hover:text-slate-200'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveBottomTab('terminal');
                        setTerminalOpen(true);
                      }}
                      className="pl-2.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <TerminalIcon className="w-3.5 h-3.5" />
                      <span>Terminal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHasTerminalTab(false);
                        if (activeBottomTab === 'terminal') setActiveBottomTab('output');
                      }}
                      className={`pr-2 py-1 cursor-pointer ${isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'}`}
                      aria-label="Close Terminal Tab"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab('stdin');
                    setTerminalOpen(true);
                  }}
                  className={`px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-md border-b-2 cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 transition-colors ${
                    activeBottomTab === 'stdin'
                      ? 'border-indigo-500 text-indigo-500 bg-indigo-500/10'
                      : isDark
                      ? 'border-transparent text-slate-400 hover:text-slate-200'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>Input</span>
                </button>
              </div>

              <div className={`flex items-center gap-1.5 sm:gap-2 text-[11px] shrink-0 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                {isRunning || isSubmitting ? (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[#38bdf8] font-semibold">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Running
                  </span>
                ) : lastTestSummary ? (
                  <span
                    className={`hidden sm:inline-flex items-center gap-1 font-semibold ${
                      lastTestSummary.passed ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {lastTestSummary.passed ? 'Passed' : 'Failed'}
                    {lastTestTimeMs !== null ? ` • ${lastTestTimeMs}ms` : ''}
                  </span>
                ) : result ? (
                  <span className="hidden sm:inline-flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        result.success ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {result.success ? 'Passed' : 'Failed'} • {Math.round(result.executionTimeMs)}ms
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#38bdf8]">
                      <Cpu className="w-3 h-3" />
                      {result.engine}
                    </span>
                  </span>
                ) : null}

                <button
                  type="button"
                  onClick={() => setAutoClearConsole((v) => !v)}
                  className={`hidden sm:block px-2 py-0.5 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer ${
                    autoClearConsole
                      ? 'bg-[#0284c7]/15 border-[#0284c7]/50 text-[#0284c7]'
                      : isDark
                      ? 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                      : 'bg-slate-100 border-slate-300 text-slate-600 hover:text-slate-900'
                  }`}
                  title="Automatically clear old output before each run or language/problem switch"
                >
                  Auto clear: {autoClearConsole ? 'ON' : 'OFF'}
                </button>

                <button
                  type="button"
                  onClick={clearConsole}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                    isDark ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-200 text-slate-700'
                  }`}
                  title="Clear console (Ctrl+L)"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setTerminalOpen((o) => !o)}
                  className={`p-1 rounded-md cursor-pointer ${
                    isDark ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-200 text-slate-700'
                  }`}
                  title={terminalOpen ? 'Collapse Panel' : 'Expand Panel'}
                >
                  {terminalOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {terminalOpen && (
              <div
                ref={terminalScrollRef}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3.5 pb-4 font-['JetBrains_Mono','Fira_Code',monospace] text-xs select-text"
              >
                {activeBottomTab === 'testcases' ? (
                  <div className="space-y-3 font-sans">
                    {activeChallenge ? (() => {
                      const publicCases = activeChallenge.testCases.filter((tc) => !tc.isPrivate);
                      const activeCase = publicCases[selectedTestCaseIdx] || publicCases[0];
                      return publicCases.length > 0 && activeCase ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {publicCases.map((tc, idx) => (
                              <button
                                key={tc.id}
                                type="button"
                                onClick={() => setSelectedTestCaseIdx(idx)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                  idx === selectedTestCaseIdx
                                    ? 'bg-[#0284c7]/15 border-[#0284c7] text-[#0284c7]'
                                    : isDark
                                    ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Case {idx + 1}
                              </button>
                            ))}
                          </div>

                          <div
                            className={`rounded-xl border p-3 font-mono text-xs space-y-2.5 ${
                              isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <div>
                              <div className="font-sans text-[11px] font-bold text-[#0284c7] mb-1">Input</div>
                              <pre
                                className={`whitespace-pre-wrap p-2 rounded-lg border m-0 ${
                                  isDark
                                    ? 'text-slate-200 bg-black/30 border-white/5'
                                    : 'text-slate-800 bg-white border-slate-200'
                                }`}
                              >
                                {activeCase.input}
                              </pre>
                            </div>
                            <div>
                              <div className="font-sans text-[11px] font-bold text-emerald-500 mb-1">Expected Output</div>
                              <pre
                                className={`whitespace-pre-wrap p-2 rounded-lg border m-0 ${
                                  isDark
                                    ? 'text-slate-200 bg-black/30 border-white/5'
                                    : 'text-slate-800 bg-white border-slate-200'
                                }`}
                              >
                                {activeCase.expectedOutput}
                              </pre>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="text-slate-400">No public test cases for this problem.</p>
                      );
                    })() : (
                      <p className="text-slate-400">No problem selected.</p>
                    )}
                  </div>
                ) : activeBottomTab === 'result' ? (
                  <div className="space-y-3 font-sans">
                    {isSubmitting ? (
                      <div className="flex items-center gap-2.5 text-[#38bdf8] font-semibold p-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Running all test cases...</span>
                      </div>
                    ) : lastTestSummary ? (() => {
                      const caseRes =
                        lastTestSummary.testCaseResults[selectedResultCaseIdx] ||
                        lastTestSummary.testCaseResults[0];
                      return (
                        <div className="space-y-3">
                          <div
                            className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border ${
                              lastTestSummary.passed
                                ? isDark
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : isDark
                                ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                                : 'bg-rose-50 border-rose-200 text-rose-800'
                            }`}
                          >
                            <span className="text-sm font-bold">
                              {lastTestSummary.passed ? 'Accepted (Passed)' : 'Wrong Answer (Failed)'}
                            </span>
                            <span className="text-xs font-mono">
                              {lastTestSummary.passedCount}/{lastTestSummary.totalCount} cases passed
                              {lastTestTimeMs !== null ? ` • ${lastTestTimeMs}ms` : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {lastTestSummary.testCaseResults.map((r, idx) => (
                              <button
                                key={r.testCaseId || idx}
                                type="button"
                                onClick={() => setSelectedResultCaseIdx(idx)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                  idx === selectedResultCaseIdx
                                    ? isDark
                                      ? 'bg-[#0284c7]/20 border-[#0284c7] text-white'
                                      : 'bg-sky-50 border-[#0284c7] text-[#0284c7]'
                                    : isDark
                                    ? 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    r.passed ? 'bg-emerald-500' : 'bg-rose-500'
                                  }`}
                                />
                                <span>{r.isPrivate ? `Hidden ${idx + 1}` : `Case ${idx + 1}`}</span>
                              </button>
                            ))}
                          </div>

                          {caseRes && (
                            <div
                              className={`rounded-xl border p-3 font-mono text-xs space-y-2.5 ${
                                isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-slate-50'
                              }`}
                            >
                              {caseRes.isPrivate ? (
                                <p className={`font-sans text-xs m-0 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                                  Hidden test case — status:{' '}
                                  <strong className={caseRes.passed ? 'text-emerald-500' : 'text-rose-500'}>
                                    {caseRes.passed ? 'Passed' : 'Failed'}
                                  </strong>
                                </p>
                              ) : (
                                <>
                                  <div>
                                    <div className="font-sans text-[11px] font-bold text-[#0284c7] mb-1">Input</div>
                                    <pre
                                      className={`whitespace-pre-wrap p-2 rounded-lg border m-0 ${
                                        isDark
                                          ? 'text-slate-200 bg-black/30 border-white/5'
                                          : 'text-slate-800 bg-white border-slate-200'
                                      }`}
                                    >
                                      {caseRes.input}
                                    </pre>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div>
                                      <div className="font-sans text-[11px] font-bold text-emerald-500 mb-1">
                                        Expected Output
                                      </div>
                                      <pre
                                        className={`whitespace-pre-wrap p-2 rounded-lg border m-0 ${
                                          isDark
                                            ? 'text-slate-200 bg-black/30 border-white/5'
                                            : 'text-slate-800 bg-white border-slate-200'
                                        }`}
                                      >
                                        {caseRes.expected}
                                      </pre>
                                    </div>
                                    <div>
                                      <div
                                        className={`font-sans text-[11px] font-bold mb-1 ${
                                          caseRes.passed ? 'text-emerald-500' : 'text-rose-500'
                                        }`}
                                      >
                                        Actual Output
                                      </div>
                                      <pre
                                        className={`whitespace-pre-wrap p-2 rounded-lg border m-0 ${
                                          caseRes.passed
                                            ? isDark
                                              ? 'text-emerald-200 bg-emerald-950/20 border-emerald-500/25'
                                              : 'text-emerald-900 bg-emerald-50 border-emerald-200'
                                            : isDark
                                            ? 'text-rose-200 bg-rose-950/25 border-rose-500/30'
                                            : 'text-rose-900 bg-rose-50 border-rose-200'
                                        }`}
                                      >
                                        {caseRes.actual || '(empty)'}
                                      </pre>
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })() : (
                      <p className="text-slate-400">Click Submit to judge your code against all test cases.</p>
                    )}
                  </div>
                ) : activeBottomTab === 'stdin' ? (
                  <textarea
                    value={stdin}
                    onChange={(e) => setStdin(e.target.value)}
                    placeholder="Enter standard input (stdin) here..."
                    className={`w-full h-full resize-none rounded-lg p-2.5 border focus:outline-none focus:border-[#0284c7] ${
                      isDark
                        ? 'bg-slate-950/75 border-white/10 text-slate-200'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                ) : activeBottomTab === 'errors' ? (
                  isWaitingForInput ? (
                    <div className="rounded-xl border border-[#38bdf8]/35 bg-[#0284c7]/10 p-3.5 space-y-2">
                      <div className="flex items-center gap-2 text-[#38bdf8] font-sans font-bold text-xs">
                        <Keyboard className="w-4 h-4" />
                        <span>Waiting for User Input</span>
                      </div>
                      <p className="font-sans text-xs text-slate-200 leading-relaxed m-0">
                        Your program is not broken — it paused at the next <code className="text-[#38bdf8]">input()</code> / <code className="text-[#38bdf8]">Scanner</code> call. Enter the next value in the Output tab and press Enter.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveBottomTab('output')}
                        className="px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-sans text-xs font-bold cursor-pointer"
                      >
                        Go to Output Prompt &rarr;
                      </button>
                    </div>
                  ) : errorDetailText ? (() => {
                    const errLine = extractErrorLineNumber(errorDetailText);
                    return (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-rose-400 font-sans font-bold text-xs">
                              <AlertTriangle className="w-4 h-4" />
                              <span>Friendly Explanation</span>
                            </div>
                            {errLine && (
                              <button
                                type="button"
                                onClick={() => {
                                  editorRef.current?.revealLineInCenter(errLine);
                                  editorRef.current?.setPosition({ lineNumber: errLine, column: 1 });
                                  editorRef.current?.focus();
                                  setMobilePane('code');
                                }}
                                className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 font-mono text-[11px] cursor-pointer"
                              >
                                Line {errLine}
                              </button>
                            )}
                          </div>
                          <p className="font-sans text-xs text-rose-100/90 leading-relaxed m-0">
                            {getPlainLanguageErrorHint(errorDetailText)}
                          </p>
                        </div>
                        <pre className="whitespace-pre-wrap text-rose-300/90 bg-black/30 p-3 rounded-lg border border-white/5">
                          {errorDetailText}
                        </pre>
                      </div>
                    );
                  })() : (
                    <div className="text-emerald-400 font-sans">
                      No errors! Your last run completed cleanly.
                    </div>
                  )
                ) : activeBottomTab === 'flow' ? (
                  flowSteps.length > 0 ? (
                    <div className="space-y-3">
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 px-1 pb-1.5 border-b font-sans ${
                          isDark ? 'border-white/10' : 'border-slate-200'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-2 text-[11px] font-semibold ${
                            isDark ? 'text-slate-300' : 'text-slate-700'
                          }`}
                        >
                          <LanguageLogo langKey={currentLanguage} size="sm" />
                          <span>{currentLangObj.name} Execution Flow</span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                              isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {flowSteps.length} nodes
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            isRunning
                              ? 'bg-[#0284c7]/15 text-[#0284c7]'
                              : result
                              ? result.success
                                ? isDark
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-100 text-emerald-800'
                                : isDark
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-rose-100 text-rose-800'
                              : isDark
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {isRunning ? 'Tracing...' : result ? (result.success ? 'Verified Flow' : 'Error Highlighted') : 'Live AST'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 overflow-x-auto py-2 px-1">
                        {flowSteps.map((node, idx) => {
                          const kindStyles: Record<CodeFlowKind, string> = isDark
                            ? {
                                start: 'rounded-full bg-emerald-500/20 border-emerald-400/50 text-emerald-300 px-4',
                                end: 'rounded-full bg-rose-500/20 border-rose-400/50 text-rose-300 px-4',
                                function: 'rounded-xl bg-cyan-500/15 border-cyan-400/45 text-cyan-200 px-3.5',
                                condition: 'rounded-xl bg-amber-500/15 border-amber-400/50 text-amber-200 px-3.5',
                                loop: 'rounded-xl bg-violet-500/15 border-violet-400/50 text-violet-200 px-3.5',
                                io: 'rounded-xl bg-sky-500/15 border-sky-400/45 text-sky-200 px-3.5',
                                return: 'rounded-xl bg-indigo-500/20 border-indigo-400/50 text-indigo-200 px-3.5',
                                error: 'rounded-xl bg-rose-500/25 border-rose-400 text-rose-200 px-3.5 shadow-[0_0_16px_rgba(244,63,94,0.35)]',
                                process: 'rounded-xl bg-white/[0.06] border-white/15 text-slate-200 px-3.5',
                              }
                            : {
                                start: 'rounded-full bg-emerald-50 border-emerald-300 text-emerald-800 px-4',
                                end: 'rounded-full bg-rose-50 border-rose-300 text-rose-800 px-4',
                                function: 'rounded-xl bg-cyan-50 border-cyan-300 text-cyan-900 px-3.5',
                                condition: 'rounded-xl bg-amber-50 border-amber-300 text-amber-900 px-3.5',
                                loop: 'rounded-xl bg-violet-50 border-violet-300 text-violet-900 px-3.5',
                                io: 'rounded-xl bg-sky-50 border-sky-300 text-sky-900 px-3.5',
                                return: 'rounded-xl bg-indigo-50 border-indigo-300 text-indigo-900 px-3.5',
                                error: 'rounded-xl bg-rose-100 border-rose-400 text-rose-900 px-3.5 shadow-sm',
                                process: 'rounded-xl bg-slate-100 border-slate-300 text-slate-800 px-3.5',
                              };
                          const isSelected = selectedFlowNodeId === node.id;
                          return (
                            <React.Fragment key={node.id}>
                              <button
                                type="button"
                                onClick={() => handleSelectFlowNode(node.id, node.lineNum)}
                                style={{ animationDelay: `${idx * 55}ms` }}
                                className={`kq-flow-node shrink-0 py-2 border backdrop-blur-md shadow-sm flex flex-col gap-0.5 max-w-[220px] text-left cursor-pointer transition-transform hover:-translate-y-0.5 ${
                                  kindStyles[node.kind]
                                } ${activeFlowIndex === idx ? 'is-active-step' : ''} ${
                                  isSelected ? 'ring-2 ring-[#0284c7]' : ''
                                }`}
                                title="Click to inspect step and jump to line"
                              >
                                <div className="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider opacity-80 w-full">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="font-mono opacity-60">{String(idx + 1).padStart(2, '0')}</span>
                                    {node.kind === 'loop' && <Repeat className="w-2.5 h-2.5 animate-spin" />}
                                    {node.kind === 'error' && <AlertTriangle className="w-2.5 h-2.5 text-rose-500" />}
                                    {node.badge}
                                  </span>
                                  {node.lineNum && <span className="font-mono">L{node.lineNum}</span>}
                                </div>
                                <div className="text-[11px] font-semibold truncate w-full">{node.label}</div>
                                {node.outputPreview && (
                                  <div
                                    className={`text-[10px] font-mono rounded px-1.5 py-0.5 truncate w-full mt-0.5 border ${
                                      isDark
                                        ? 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30'
                                        : 'text-emerald-800 bg-emerald-100 border-emerald-300'
                                    }`}
                                  >
                                    &rarr; {node.outputPreview}
                                  </div>
                                )}
                              </button>
                              {idx < flowSteps.length - 1 && (
                                <svg width="28" height="16" viewBox="0 0 28 16" className="shrink-0 text-[#0284c7]" aria-hidden="true">
                                  <line x1="0" y1="8" x2="21" y2="8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="kq-flow-line" />
                                  <polyline points="17,3 23,8 17,13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>

                      {selectedFlowNode && (
                        <div
                          className={`rounded-xl border p-3 backdrop-blur-xl flex items-start justify-between gap-3 ${
                            isDark
                              ? 'bg-slate-950/75 border-[#38bdf8]/35 text-slate-200'
                              : 'bg-slate-50 border-slate-200 text-slate-800'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-[#0284c7]">
                              <span>{selectedFlowNode.badge}</span>
                              {selectedFlowNode.lineNum && (
                                <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                                  &bull; Line {selectedFlowNode.lineNum}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-sans leading-relaxed m-0">{selectedFlowNode.description}</p>
                            {selectedFlowNode.fullCode && (
                              <code
                                className={`block text-[11px] px-2 py-1 rounded mt-1 truncate ${
                                  isDark
                                    ? 'text-emerald-400 bg-black/30'
                                    : 'text-emerald-800 bg-white border border-slate-200'
                                }`}
                              >
                                {selectedFlowNode.fullCode}
                              </code>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedFlowNodeId(null)}
                            className={`p-1 rounded cursor-pointer shrink-0 ${
                              isDark ? 'hover:bg-white/10 text-slate-400 hover:text-white' : 'hover:bg-slate-200 text-slate-500 hover:text-slate-900'
                            }`}
                            aria-label="Close description"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                      Write code in the editor to visualize its live pictorial flow.
                    </div>
                  )
                ) : activeBottomTab === 'terminal' ? (
                  <div className="space-y-2">
                    {terminalHistory.map((item) => (
                      <div key={item.id} className="space-y-0.5">
                        {item.cmd && (
                          <div className="text-slate-400 flex items-center gap-1.5">
                            <span className="text-emerald-400 font-semibold">student@kaizenq</span>
                            <span className="text-slate-500">:</span>
                            <span className="text-[#38bdf8] font-semibold">~/workspace$</span>
                            <span className={isDark ? 'text-slate-100' : 'text-slate-900'}>{item.cmd}</span>
                          </div>
                        )}
                        <pre
                          className={`whitespace-pre-wrap leading-relaxed ${
                            item.tone === 'error'
                              ? 'text-rose-500'
                              : item.tone === 'success'
                              ? 'text-emerald-500'
                              : item.tone === 'info'
                              ? 'text-[#0284c7]'
                              : isDark
                              ? 'text-slate-200'
                              : 'text-slate-800'
                          }`}
                        >
                          {item.output}
                        </pre>
                      </div>
                    ))}
                    <form onSubmit={handleTerminalSubmit} className="flex items-center gap-1.5 pt-1">
                      <span className="text-emerald-400 font-semibold shrink-0">student@kaizenq</span>
                      <span className="text-slate-500 shrink-0">:</span>
                      <span className="text-[#38bdf8] font-semibold shrink-0">~/workspace$</span>
                      <input
                        ref={terminalInputRef}
                        type="text"
                        value={terminalCmd}
                        onChange={(e) => setTerminalCmd(e.target.value)}
                        onKeyDown={handleTerminalKeyDown}
                        placeholder='help, ls, touch app.py, run...'
                        className={`flex-1 bg-transparent focus:outline-none min-w-0 ${
                          isDark ? 'text-slate-100' : 'text-slate-900'
                        }`}
                      />
                    </form>
                  </div>
                ) : isRunning ? (
                  <div className="inline-flex items-center gap-2 text-[#38bdf8] animate-pulse">
                    <span className="text-emerald-400 font-bold">&gt;&gt;&gt;</span>
                    <span>Executing {currentFileName} ({currentLangObj.name})...</span>
                  </div>
                ) : result ? (
                  <div className="space-y-2.5">
                    <div className={`flex flex-wrap items-center justify-between gap-2 pb-2 border-b ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
                      <div className="flex items-center gap-2 text-[11px] min-w-0">
                        <span className="text-emerald-500 font-bold">&gt;&gt;&gt;</span>
                        <span className={`font-semibold truncate ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          {currentLanguage} {currentFileName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            result.success
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-400/30'
                              : isWaitingForInput
                              ? 'bg-[#0284c7]/20 text-[#38bdf8] border border-[#38bdf8]/35'
                              : 'bg-rose-500/15 text-rose-400 border border-rose-400/30'
                          }`}
                        >
                          {result.success
                            ? 'exit 0'
                            : isWaitingForInput
                            ? 'awaiting input'
                            : `exit ${result.exitCode ?? 1}`}
                        </span>
                        <span className="text-slate-400 text-[10px] hidden sm:inline">
                          {Math.round(result.executionTimeMs)}ms &bull; {result.engine}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {stdin.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setStdin('');
                              setInlineInputVal('');
                            }}
                            className="px-2 py-0.5 rounded-md border border-white/10 text-[10px] text-slate-300 hover:bg-white/10 font-sans cursor-pointer"
                            title="Clear provided stdin values"
                          >
                            Reset stdin ({stdin.split('\n').filter(Boolean).length})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const out = [result.compileOutput, result.stdout, result.stderr]
                              .filter(Boolean)
                              .join('\n');
                            if (!out) return;
                            await navigator.clipboard.writeText(out);
                            toast.success('Output copied');
                          }}
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-sans inline-flex items-center gap-1 cursor-pointer ${
                            isDark
                              ? 'border-white/10 text-slate-300 hover:bg-white/10'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </button>
                      </div>
                    </div>
                    {result.compileOutput && (
                      <pre
                        className={`whitespace-pre-wrap rounded-lg p-2.5 border ${
                          isDark
                            ? 'text-amber-300 bg-amber-500/10 border-amber-400/25'
                            : 'text-amber-900 bg-amber-50 border-amber-200'
                        }`}
                      >
                        {result.compileOutput}
                      </pre>
                    )}
                    {result.previewHtml ? (
                      <div className="rounded-xl overflow-hidden border border-white/15 bg-white">
                        <iframe
                          title="KaizenQ Live Preview"
                          srcDoc={result.previewHtml}
                          sandbox="allow-scripts"
                          className="w-full h-44 sm:h-52 border-0 bg-white"
                        />
                      </div>
                    ) : result.stdout ? (
                      <pre
                        className={`whitespace-pre-wrap leading-relaxed ${
                          isDark ? 'text-emerald-300' : 'text-emerald-700'
                        }`}
                      >
                        {result.stdout}
                      </pre>
                    ) : (
                      result.success && (
                        <div className={`text-[11px] italic ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          (Program completed with no output)
                        </div>
                      )
                    )}
                    {isWaitingForInput ? (
                      <div className="rounded-xl border border-[#38bdf8]/35 bg-[#0284c7]/10 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-sans font-semibold text-[#38bdf8]">
                            Enter input #{stdin ? stdin.split('\n').filter((x) => x !== '').length + 1 : 1} and press Enter:
                          </span>
                          {stdin && (
                            <span className="text-[10px] font-mono text-slate-300">
                              Entered: {stdin.split('\n').filter((x) => x !== '').join(', ')}
                            </span>
                          )}
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const val = inlineInputVal;
                            const nextStdin = stdin ? `${stdin.replace(/\n$/, '')}\n${val}` : val;
                            setStdin(nextStdin);
                            setInlineInputVal('');
                            executeSource(currentContent, currentLanguage, false, nextStdin);
                          }}
                          className="flex items-center gap-2"
                        >
                          <span className="text-emerald-400 font-bold shrink-0">&gt;</span>
                          <input
                            type="text"
                            value={inlineInputVal}
                            onChange={(e) => setInlineInputVal(e.target.value)}
                            autoFocus
                            placeholder="Type next value and press Enter..."
                            className="flex-1 h-8 px-2.5 rounded-lg bg-slate-950/80 border border-white/15 text-slate-100 text-xs focus:outline-none focus:border-[#38bdf8]"
                          />
                          <button
                            type="submit"
                            className="h-8 px-3 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-sans text-xs font-bold cursor-pointer shrink-0"
                          >
                            Send &amp; Run
                          </button>
                        </form>
                      </div>
                    ) : (
                      result.stderr && (() => {
                        const errLine = extractErrorLineNumber(result.stderr);
                        return (
                          <div className="space-y-2.5">
                            <div
                              className={`rounded-xl border p-3 space-y-1.5 ${
                                isDark ? 'border-rose-500/35 bg-rose-950/35' : 'border-rose-200 bg-rose-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center gap-1.5 font-sans font-bold text-xs ${
                                    isDark ? 'text-rose-400' : 'text-rose-700'
                                  }`}
                                >
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  Friendly Explanation
                                </span>
                                {errLine && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      editorRef.current?.revealLineInCenter(errLine);
                                      editorRef.current?.setPosition({ lineNumber: errLine, column: 1 });
                                      editorRef.current?.focus();
                                      setMobilePane('code');
                                    }}
                                    className={`px-2 py-0.5 rounded border font-mono text-[11px] cursor-pointer ${
                                      isDark
                                        ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/40 text-rose-200'
                                        : 'bg-rose-100 hover:bg-rose-200 border-rose-300 text-rose-800'
                                    }`}
                                  >
                                    Line {errLine}
                                  </button>
                                )}
                              </div>
                              <p
                                className={`font-sans text-xs leading-relaxed m-0 ${
                                  isDark ? 'text-rose-100/90' : 'text-rose-900'
                                }`}
                              >
                                {getPlainLanguageErrorHint(result.stderr)}
                              </p>
                            </div>
                            <pre
                              className={`whitespace-pre-wrap border rounded-lg p-2.5 ${
                                isDark
                                  ? 'text-rose-300 bg-rose-950/25 border-rose-500/20'
                                  : 'text-rose-800 bg-rose-50/70 border-rose-200'
                              }`}
                            >
                              {result.stderr}
                            </pre>
                          </div>
                        );
                      })()
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className={isDark ? 'text-slate-400' : 'text-slate-600'}>
                      <span className="text-emerald-500 font-bold">&gt;&gt;&gt;</span> Ready. Write code and press{' '}
                      <span className="text-[#0284c7] font-semibold">Run</span> (Ctrl + Enter).
                    </div>
                    {inputPrompts.length > 0 ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const combined = multiInputs.join('\n');
                          setStdin(combined);
                          executeSource(currentContent, currentLanguage, false, combined);
                        }}
                        className="rounded-xl border border-[#38bdf8]/30 bg-[#0284c7]/10 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-sans font-semibold text-[#38bdf8]">
                            Enter {inputPrompts.length} {inputPrompts.length === 1 ? 'input' : 'inputs'} &amp; press Enter to run fast:
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {inputPrompts.map((promptLabel, idx) => (
                            <div key={`${promptLabel}-${idx}`} className="flex items-center gap-2">
                              <span className="text-[11px] text-emerald-300 font-mono shrink-0 max-w-[180px] truncate">
                                {idx + 1}. {promptLabel}
                              </span>
                              <input
                                ref={(el) => {
                                  multiInputRefs.current[idx] = el;
                                }}
                                type="text"
                                value={multiInputs[idx] ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setMultiInputs((prev) => {
                                    const copy = [...prev];
                                    copy[idx] = v;
                                    return copy;
                                  });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && idx < inputPrompts.length - 1) {
                                    e.preventDefault();
                                    multiInputRefs.current[idx + 1]?.focus();
                                  }
                                }}
                                placeholder={`Value ${idx + 1}...`}
                                className="flex-1 h-8 px-2.5 rounded-lg bg-slate-950/80 border border-white/15 text-slate-100 text-xs focus:outline-none focus:border-[#38bdf8]"
                              />
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-end pt-1">
                          <button
                            type="submit"
                            className="h-8 px-3.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-sans text-xs font-bold cursor-pointer"
                          >
                            Run with Inputs
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Status Bar */}
      <footer
        className={`relative z-10 min-h-6 px-2.5 sm:px-3.5 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:py-0 sm:pb-0 sm:h-6 flex items-center justify-between gap-2 text-[10px] border-t backdrop-blur-xl shrink-0 ${
          isDark ? 'bg-slate-900/80 border-white/10 text-slate-400' : 'bg-white/85 border-slate-200 text-slate-600'
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span
            className={`inline-flex items-center gap-1 font-bold ${
              runStateLabel === 'Success'
                ? 'text-emerald-400'
                : runStateLabel === 'Error'
                ? 'text-rose-400'
                : runStateLabel === 'Running'
                ? 'text-[#38bdf8]'
                : 'text-slate-400'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {runStateLabel}
          </span>
          <span className="hidden sm:inline">UTF-8</span>
          <span className="hidden md:inline">Spaces: 4</span>
          {autoDetect && detectedInfo && detectedInfo.confidence > 0 && (
            <span className="text-[#38bdf8] hidden sm:inline">
              Detected: {detectedInfo.name} ({detectedInfo.confidence}%)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <span className="shrink-0">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
          <span className="font-semibold text-[#38bdf8] truncate max-w-[34vw] sm:max-w-none">
            {currentLangObj.name}
            <span className="hidden sm:inline"> ({currentLangObj.version})</span>
          </span>
        </div>
      </footer>

      {/* Save File As / Rename Modal */}
      {saveAsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmSaveAs}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-slate-900 border-white/15 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold inline-flex items-center gap-2">
                <Save className="w-4 h-4 text-[#38bdf8]" />
                <span>{activeFile ? 'Rename File' : 'Save File to Workspace'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setSaveAsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-400 block">
                File name with extension (e.g. main.py, App.java, app.js)
              </label>
              <input
                type="text"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                autoFocus
                placeholder="main.py"
                className={`w-full h-10 px-3 rounded-xl text-sm border focus:outline-none focus:border-[#38bdf8] ${
                  isDark
                    ? 'bg-slate-950/80 border-white/15 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveAsModalOpen(false)}
                className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold border cursor-pointer ${
                  isDark ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-[10px] bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold cursor-pointer"
              >
                {activeFile ? 'Rename' : 'Save File'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Keyboard Shortcuts Modal (?) */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-slate-900 border-white/15 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {[
                ['Run Code', 'Ctrl + Enter'],
                ['Submit Solution', 'Ctrl + Shift + Enter'],
                ['Clear Console', 'Ctrl + L'],
                ['Save Workspace', 'Ctrl + S'],
                ['Toggle Line Comment', 'Ctrl + /'],
                ['Toggle Explorer (Free Mode)', 'Ctrl + B'],
                ['Toggle Terminal', 'Ctrl + `'],
              ].map(([label, keys]) => (
                <div
                  key={label}
                  className={`flex items-center justify-between py-1.5 border-b last:border-0 ${
                    isDark ? 'border-white/10' : 'border-slate-200'
                  }`}
                >
                  <span>{label}</span>
                  <kbd
                    className={`px-2 py-0.5 rounded font-mono text-[11px] ${
                      isDark ? 'bg-slate-800 text-sky-300' : 'bg-slate-100 text-[#0284c7]'
                    }`}
                  >
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Reset Confirmation Modal */}
      {resetConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#0f172a] border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="space-y-1.5">
              <h3 id="reset-dialog-title" className="text-sm font-bold">
                {workspaceMode === 'problem' ? 'Reset to starter template?' : 'Clear editor code?'}
              </h3>
              <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                {workspaceMode === 'problem'
                  ? `This will discard your current ${currentLangObj.name} changes for "${activeChallenge?.title}" and restore the starter template.`
                  : 'This will remove all code in the active editor tab.'}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                    : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {workspaceMode === 'problem' ? 'Reset Code' : 'Clear Editor'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
