import React, { useMemo, Suspense } from 'react';
import { lazyWithRecovery } from '@/lib/chunkRecovery';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import {
  Copy,
  Check,
  Lightbulb,
  Info,
  AlertTriangle,
  AlertCircle,
  ShieldAlert,
  Tag,
  Code as CodeIcon,
} from 'lucide-react';
import { processCanonicalLessonContent } from '@/utils/lessonNormalizer';
import '@/styles/markdown.css';

// Lazy-loaded practice simulators to code-split heavy dependencies (sql.js, mermaid, terminal emulators)
const SqlPlayground = lazyWithRecovery(() => import('./practice/SqlPlayground').then(m => ({ default: m.SqlPlayground || m.default })));
const LinuxTerminalSimulator = lazyWithRecovery(() => import('./practice/LinuxTerminalSimulator').then(m => ({ default: m.LinuxTerminalSimulator || m.default })));
const GitSandboxSimulator = lazyWithRecovery(() => import('./practice/GitSandboxSimulator').then(m => ({ default: m.GitSandboxSimulator || m.default })));
const CodeEditorRunner = lazyWithRecovery(() => import('./practice/CodeEditorRunner').then(m => ({ default: m.CodeEditorRunner || m.default })));
const WebReactPlayground = lazyWithRecovery(() => import('./practice/WebReactPlayground').then(m => ({ default: m.WebReactPlayground || m.default })));
const KubernetesSimulator = lazyWithRecovery(() => import('./practice/KubernetesSimulator').then(m => ({ default: m.KubernetesSimulator || m.default })));
const MermaidDiagram = lazyWithRecovery(() => import('./MermaidDiagram').then(m => ({ default: m.MermaidDiagram || m.default })));

const SimulatorFallback: React.FC<{ label?: string }> = ({ label = 'practice simulator' }) => (
  <div className="my-6 p-6 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-center gap-3 text-xs text-slate-400 font-mono">
    <div className="w-4 h-4 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
    <span>Loading {label}...</span>
  </div>
);

/** Isolated block error boundary for practice widgets and diagrams */
class BlockErrorBoundary extends React.Component<
  { children: React.ReactNode; rawCode?: string; language?: string },
  { hasError: boolean }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.warn('[MarkdownContent Practice Widget Fallback]:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.rawCode) {
        return (
          <div className="my-6 rounded-2xl overflow-hidden border border-slate-700/60 bg-[#0A0E1A] shadow-xl relative group">
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#0F172A] border-b border-slate-800/80">
              <span className="text-xs font-mono font-bold text-[#38BDF8] uppercase tracking-wider">
                {this.props.language || 'code'}
              </span>
              <CopyButton code={this.props.rawCode} />
            </div>
            <pre className="p-4 sm:p-5 overflow-x-auto bg-[#0A0E1A] text-sm font-mono leading-relaxed text-slate-100">
              <code>{this.props.rawCode}</code>
            </pre>
          </div>
        );
      }
      return null;
    }
    return this.props.children;
  }
}

interface MarkdownContentProps {
  content: string;
  isNightMode?: boolean;
}

function extractTextFromReactNode(node: any): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (!node) return '';
  if (Array.isArray(node)) return node.map(extractTextFromReactNode).join('');
  if (node.props?.children) return extractTextFromReactNode(node.props.children);
  return '';
}

/** Copy-to-clipboard button for code blocks */
const CopyButton: React.FC<{ code: string }> = ({ code }) => {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* noop */ }
  };

  return (
    <button
      onClick={handleCopy}
      className="absolute top-2.5 right-2.5 flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium
        bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white
        transition-all duration-150 cursor-pointer active:scale-95 backdrop-blur-sm border border-white/10"
      title="Copy code"
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 text-emerald-400" />
          <span className="text-emerald-400 font-semibold">Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3 h-3 text-sky-400" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
};

/**
 * MarkdownContent — renders Markdown lesson content using react-markdown
 * with syntax-highlighted code blocks, themed callout boxes, responsive tables,
 * sky-blue heading hierarchy, and readable soft-white typography for all LMS courses.
 */
export const MarkdownContent: React.FC<MarkdownContentProps> = ({ content, isNightMode = false }) => {
  const plugins = useMemo(() => [remarkGfm], []);
  const rehypePlugins: any = useMemo(() => [[rehypeHighlight, { ignoreMissing: true }]], []);

  const processedContent = useMemo(() => {
    if (!content) return '';
    return processCanonicalLessonContent(content);
  }, [content]);

  return (
    <div className={`markdown-content prose-custom ${isNightMode ? 'dark-mode' : 'light-mode'}`}>
      <ReactMarkdown
        remarkPlugins={plugins as any}
        rehypePlugins={rehypePlugins as any}
        components={{
          // ── Headings ─────────────────────────────────────────────
          h1: ({ children }: any) => (
            <h1 className={`text-2xl sm:text-3xl font-extrabold tracking-tight mt-10 mb-5 leading-tight
              ${isNightMode ? 'text-[#38BDF8]' : 'text-[#0284C7]'} dark:text-[#38BDF8]`}>
              {children}
            </h1>
          ),
          h2: ({ children }: any) => (
            <h2 className={`text-xl sm:text-2xl font-bold tracking-tight mt-9 mb-4 leading-snug
              ${isNightMode ? 'text-[#38BDF8]' : 'text-[#0284C7]'} dark:text-[#38BDF8]`}>
              {children}
            </h2>
          ),
          h3: ({ children }: any) => (
            <h3 className={`text-lg sm:text-xl font-bold mt-7 mb-3 leading-snug
              ${isNightMode ? 'text-[#7DD3FC]' : 'text-[#0369A1]'} dark:text-[#7DD3FC]`}>
              {children}
            </h3>
          ),
          h4: ({ children }: any) => (
            <h4 className={`text-base sm:text-lg font-semibold mt-5 mb-2.5 leading-snug
              ${isNightMode ? 'text-[#BAE6FD]' : 'text-[#1D4ED8]'} dark:text-[#BAE6FD]`}>
              {children}
            </h4>
          ),
          h5: ({ children }: any) => (
            <h5 className={`text-sm font-semibold uppercase tracking-wider mt-4 mb-2
              ${isNightMode ? 'text-[#7DD3FC]' : 'text-sky-700'} dark:text-[#7DD3FC]`}>
              {children}
            </h5>
          ),
          h6: ({ children }: any) => (
            <h6 className={`text-xs font-semibold uppercase tracking-wider mt-3 mb-1.5
              ${isNightMode ? 'text-[#BAE6FD]' : 'text-sky-800'} dark:text-[#BAE6FD]`}>
              {children}
            </h6>
          ),

          // ── Paragraph ────────────────────────────────────────────
          p: ({ children }: any) => (
            <p className={`text-base sm:text-[1.05rem] leading-[1.85] sm:leading-[1.9] mb-5
              ${isNightMode ? 'text-slate-300' : 'text-slate-700'} dark:text-slate-300 font-normal`}>
              {children}
            </p>
          ),

          // ── Strong / Em ──────────────────────────────────────────
          strong: ({ children }: any) => (
            <strong className={`font-bold ${isNightMode ? 'text-white' : 'text-slate-900'} dark:text-white`}>
              {children}
            </strong>
          ),
          em: ({ children }: any) => (
            <em className={`italic ${isNightMode ? 'text-sky-200/90' : 'text-slate-800'} dark:text-sky-200/90`}>
              {children}
            </em>
          ),

          // ── Code blocks ──────────────────────────────────────────
          pre: ({ children }: any) => {
            // Extract the raw code text from children
            const codeElement = React.Children.toArray(children).find(
              (child: any) => child?.type === 'code' || child?.props?.className?.includes('hljs')
            ) as React.ReactElement<{ children?: any; className?: string }> | undefined;

            let rawCode = '';
            if (codeElement?.props?.children) {
              rawCode = extractTextFromReactNode(codeElement.props.children);
            } else if (children) {
              rawCode = extractTextFromReactNode(children);
            }

            // Extract language from className
            const langClass = codeElement?.props?.className || '';
            const langMatch = langClass.match(/language-([\w-]+)/);
            const language = (langMatch ? langMatch[1] : 'code').toLowerCase();

            // ── Metadata Tags Badge Block ────────────────────────────────
            if (language === 'tags') {
              const tagsList = rawCode
                .replace(/^(?:Tags|Keywords|Hashtags|Topic Tags)[:\s]*/i, '')
                .split(/[,\s]+/)
                .map((t) => t.replace(/^#/, '').trim())
                .filter((t) => t.length > 0);

              if (tagsList.length === 0) return null;

              return (
                <div className="my-5 p-3 rounded-xl border border-sky-500/20 bg-sky-950/20 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-[#38BDF8] flex items-center gap-1 mr-1">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Topic Tags:</span>
                  </span>
                  {tagsList.map((tag, idx) => (
                    <span
                      key={idx}
                      className={`text-xs font-mono font-semibold px-2.5 py-0.5 rounded-full border transition-colors
                        ${isNightMode
                          ? 'bg-[#131C31] text-[#38BDF8] border-sky-500/30'
                          : 'bg-sky-50 text-[#0284C7] border-sky-200'
                        }`}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              );
            }

            // ── Interactive Diagram & Flowcharts: Mermaid.js ─────────────
            if (language === 'mermaid' || language === 'flowchart' || language === 'sequence' || language === 'mindmap' || language === 'diagram') {
              return (
                <BlockErrorBoundary rawCode={rawCode} language="mermaid">
                  <Suspense fallback={<SimulatorFallback label="interactive diagram" />}>
                    <MermaidDiagram
                      chart={rawCode}
                      isNightMode={isNightMode}
                    />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: SQL Playground ──────────────────────
            if (language === 'practice-sql' || language === 'sql-playground' || language === 'practice-dbms') {
              let schema = '';
              let query = '';
              let customTitle = 'Interactive SQL Playground';
              let customDescription = 'Write and execute real SQL queries against the in-memory SQLite database.';

              const text = rawCode.trim();

              const titleMatch = text.match(/--\s*@title:\s*(.+)/i);
              if (titleMatch) customTitle = titleMatch[1].trim();

              const descMatch = text.match(/--\s*@desc(?:ription)?:\s*(.+)/i);
              if (descMatch) customDescription = descMatch[1].trim();

              if (text.includes('-- @schema') && text.includes('-- @query')) {
                const parts = text.split(/--\s*@query/i);
                schema = parts[0].replace(/--\s*@schema/i, '').trim();
                query = parts[1]?.trim() || '';
              } else if (text.includes('-- @schema')) {
                schema = text.replace(/--\s*@schema/i, '').trim();
              } else if (text.includes('-- @query')) {
                query = text.replace(/--\s*@query/i, '').trim();
              } else {
                if (/CREATE\s+TABLE/i.test(text)) {
                  schema = text;
                  const tableName = text.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)/i)?.[1];
                  query = tableName ? `SELECT * FROM ${tableName} LIMIT 10;` : '';
                } else {
                  query = text;
                }
              }

              return (
                <BlockErrorBoundary rawCode={rawCode} language="sql">
                  <Suspense fallback={<SimulatorFallback label="SQL playground" />}>
                    <SqlPlayground
                      title={customTitle}
                      description={customDescription}
                      initialSchema={schema || undefined}
                      initialQuery={query || undefined}
                      isNightMode={isNightMode}
                    />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: Linux Terminal Simulator ────────────
            if (language === 'practice-terminal' || language === 'practice-linux' || language === 'practice-bash') {
              const text = rawCode.trim();
              let scenario = '';
              const titleMatch = text.match(/#\s*@title:\s*(.+)/i);
              const title = titleMatch ? titleMatch[1].trim() : 'Linux Terminal Simulator';
              const scenarioMatch = text.match(/#\s*@scenario:\s*(.+)/i);
              if (scenarioMatch) scenario = scenarioMatch[1].trim();

              return (
                <BlockErrorBoundary rawCode={rawCode} language="bash">
                  <Suspense fallback={<SimulatorFallback label="Linux terminal" />}>
                    <LinuxTerminalSimulator
                      title={title}
                      initialScenario={scenario || undefined}
                    />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: Git Sandbox ─────────────────────────
            if (language === 'practice-git' || language === 'git-sandbox') {
              const text = rawCode.trim();
              const titleMatch = text.match(/#\s*@title:\s*(.+)/i);
              const title = titleMatch ? titleMatch[1].trim() : 'Interactive Git Sandbox';

              return (
                <BlockErrorBoundary rawCode={rawCode} language="bash">
                  <Suspense fallback={<SimulatorFallback label="Git sandbox" />}>
                    <GitSandboxSimulator title={title} />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: Code Editor & Compiler (All Languages & Auto-Detect) ──
            if (
              language === 'practice-code' ||
              language === 'practice-compiler' ||
              language === 'practice-c' ||
              language === 'practice-python' ||
              language === 'practice-java' ||
              language === 'practice-cpp' ||
              language === 'practice-dsa' ||
              language === 'practice-go' ||
              language === 'practice-rust' ||
              language === 'practice-js'
            ) {
              const text = rawCode.trim();
              const targetLang =
                language === 'practice-c' ? 'c' :
                language === 'practice-java' ? 'java' :
                language === 'practice-cpp' ? 'cpp' :
                language === 'practice-go' ? 'go' :
                language === 'practice-rust' ? 'rust' :
                language === 'practice-python' ? 'python' :
                'auto';

              return (
                <BlockErrorBoundary rawCode={rawCode} language={targetLang}>
                  <Suspense fallback={<SimulatorFallback label="code editor" />}>
                    <CodeEditorRunner
                      language={targetLang}
                      initialCode={text || undefined}
                    />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: Web & React Live Playground ─────────
            if (language === 'practice-web' || language === 'practice-react' || language === 'web-playground') {
              return (
                <BlockErrorBoundary rawCode={rawCode} language="jsx">
                  <Suspense fallback={<SimulatorFallback label="React playground" />}>
                    <WebReactPlayground initialHtml={rawCode.trim() || undefined} />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Interactive Practice: Kubernetes Simulator ────────────────
            if (language === 'practice-k8s' || language === 'practice-kubernetes' || language === 'k8s-sim') {
              return (
                <BlockErrorBoundary rawCode={rawCode} language="yaml">
                  <Suspense fallback={<SimulatorFallback label="Kubernetes simulator" />}>
                    <KubernetesSimulator />
                  </Suspense>
                </BlockErrorBoundary>
              );
            }

            // ── Box Drawing & Unicode Arrow Flowcharts ─────────────────────
            const isBoxOrArrowFlowchart =
              language === 'flowchart-text' ||
              language === 'ascii-flowchart' ||
              /[┌┐└┘│─▼▲►◄↓↑➔→]/.test(rawCode) ||
              (/^(flowchart|process|workflow)\b/i.test(language) && language !== 'mermaid');

            if (isBoxOrArrowFlowchart) {
              return (
                <div className="my-6 rounded-2xl border border-sky-500/30 bg-[#0A0E1A] shadow-xl overflow-hidden relative group">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#0F172A] border-b border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-400 animate-pulse inline-block" />
                      <span className="ml-1 text-xs font-mono font-bold text-[#38BDF8] uppercase tracking-wider">
                        Process Architecture & Flowchart
                      </span>
                    </div>
                    <CopyButton code={rawCode.trim()} />
                  </div>
                  <pre className="p-4 sm:p-5 overflow-x-auto bg-[#0A0E1A] text-xs sm:text-sm font-mono leading-relaxed text-sky-200 selection:bg-sky-500/30 whitespace-pre">
                    {rawCode.trim()}
                  </pre>
                </div>
              );
            }

            return (
              <div className="my-6 rounded-2xl overflow-hidden border border-slate-700/60 bg-[#0A0E1A] shadow-xl relative group">
                {/* Header bar */}
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#0F172A] border-b border-slate-800/80">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80 inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80 inline-block" />
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 inline-block" />
                    <span className="ml-2 text-xs font-mono font-bold text-[#38BDF8] uppercase tracking-wider flex items-center gap-1.5">
                      <CodeIcon className="w-3.5 h-3.5" />
                      <span>{language}</span>
                    </span>
                  </div>
                </div>
                <CopyButton code={rawCode.trim()} />
                {/* Code body */}
                <pre className="p-4 sm:p-5 overflow-x-auto bg-[#0A0E1A] text-sm font-mono leading-relaxed text-slate-100 selection:bg-sky-500/30">
                  {children}
                </pre>
              </div>
            );
          },

          // ── Inline code ──────────────────────────────────────────
          code: ({ className, children, ...props }: any) => {
            // If it has a language class, it's inside a <pre> — render as-is
            if (className?.includes('language-') || className?.includes('hljs')) {
              return (
                <code className={`${className} font-mono text-[0.875rem]`} {...props}>
                  {children}
                </code>
              );
            }
            // Otherwise it's inline code
            return (
              <code
                className={`px-2 py-0.5 rounded-md font-mono text-[0.875em] font-semibold transition-colors
                  ${isNightMode
                    ? 'bg-[#131C31] text-[#38BDF8] border border-sky-500/25 shadow-xs'
                    : 'bg-sky-50 text-[#0284C7] border border-sky-200'
                  } dark:bg-[#131C31] dark:text-[#38BDF8] dark:border-sky-500/25`}
                {...props}
              >
                {children}
              </code>
            );
          },

          // ── Blockquote (Tip / Note / Warning / Important / Caution callouts) ─────────────────────
          blockquote: ({ children }: any) => {
            const childText = React.Children.toArray(children)
              .map((c: any) => {
                if (typeof c === 'string') return c;
                if (c?.props?.children) {
                  const nested = React.Children.toArray(c.props.children);
                  return nested.map((n: any) => {
                    if (typeof n === 'string') return n;
                    if (n?.props?.children && typeof n.props.children === 'string') return n.props.children;
                    return '';
                  }).join('');
                }
                return '';
              })
              .join('')
              .trim();

            const isTip = /^(\[\!TIP\]|💡|\*\*tip\*\*|tip:|\*\*tip:)/i.test(childText);
            const isNote = /^(\[\!NOTE\]|ℹ️|\*\*note\*\*|note:|\*\*note:)/i.test(childText);
            const isWarning = /^(\[\!WARNING\]|⚠️|\*\*warning\*\*|warning:|\*\*warning:)/i.test(childText);
            const isImportant = /^(\[\!IMPORTANT\]|⚡|\*\*important\*\*|important:|\*\*important:)/i.test(childText);
            const isCaution = /^(\[\!CAUTION\]|🛑|🚨|\*\*caution\*\*|caution:|\*\*caution:)/i.test(childText);

            if (isTip) {
              return (
                <div className={`my-6 p-4.5 rounded-2xl border-l-4 flex gap-3.5 shadow-sm transition-colors
                  ${isNightMode
                    ? 'bg-emerald-950/30 border-emerald-500 text-emerald-200'
                    : 'bg-emerald-50/80 border-emerald-500 text-emerald-900'
                  } dark:bg-emerald-950/30 dark:border-emerald-500 dark:text-emerald-200`}>
                  <Lightbulb className={`w-5 h-5 shrink-0 mt-0.5 ${isNightMode ? 'text-emerald-400' : 'text-emerald-600'} dark:text-emerald-400`} />
                  <div className="flex-1 text-[0.9375rem] leading-relaxed [&>p:not(:last-child)]:mb-2">
                    {children}
                  </div>
                </div>
              );
            }

            if (isNote) {
              return (
                <div className={`my-6 p-4.5 rounded-2xl border-l-4 flex gap-3.5 shadow-sm transition-colors
                  ${isNightMode
                    ? 'bg-sky-950/30 border-sky-500 text-sky-200'
                    : 'bg-sky-50/80 border-sky-500 text-sky-900'
                  } dark:bg-sky-950/30 dark:border-sky-500 dark:text-sky-200`}>
                  <Info className={`w-5 h-5 shrink-0 mt-0.5 ${isNightMode ? 'text-[#38BDF8]' : 'text-[#0284C7]'} dark:text-[#38BDF8]`} />
                  <div className="flex-1 text-[0.9375rem] leading-relaxed [&>p:not(:last-child)]:mb-2">
                    {children}
                  </div>
                </div>
              );
            }

            if (isImportant) {
              return (
                <div className={`my-6 p-4.5 rounded-2xl border-l-4 flex gap-3.5 shadow-sm transition-colors
                  ${isNightMode
                    ? 'bg-indigo-950/30 border-indigo-500 text-indigo-200'
                    : 'bg-indigo-50/80 border-indigo-500 text-indigo-900'
                  } dark:bg-indigo-950/30 dark:border-indigo-500 dark:text-indigo-200`}>
                  <AlertCircle className={`w-5 h-5 shrink-0 mt-0.5 ${isNightMode ? 'text-indigo-400' : 'text-indigo-600'} dark:text-indigo-400`} />
                  <div className="flex-1 text-[0.9375rem] leading-relaxed [&>p:not(:last-child)]:mb-2">
                    {children}
                  </div>
                </div>
              );
            }

            if (isWarning) {
              return (
                <div className={`my-6 p-4.5 rounded-2xl border-l-4 flex gap-3.5 shadow-sm transition-colors
                  ${isNightMode
                    ? 'bg-amber-950/30 border-amber-500 text-amber-200'
                    : 'bg-amber-50/80 border-amber-500 text-amber-900'
                  } dark:bg-amber-950/30 dark:border-amber-500 dark:text-amber-200`}>
                  <AlertTriangle className={`w-5 h-5 shrink-0 mt-0.5 ${isNightMode ? 'text-amber-400' : 'text-amber-600'} dark:text-amber-400`} />
                  <div className="flex-1 text-[0.9375rem] leading-relaxed [&>p:not(:last-child)]:mb-2">
                    {children}
                  </div>
                </div>
              );
            }

            if (isCaution) {
              return (
                <div className={`my-6 p-4.5 rounded-2xl border-l-4 flex gap-3.5 shadow-sm transition-colors
                  ${isNightMode
                    ? 'bg-rose-950/30 border-rose-500 text-rose-200'
                    : 'bg-rose-50/80 border-rose-500 text-rose-900'
                  } dark:bg-rose-950/30 dark:border-rose-500 dark:text-rose-200`}>
                  <ShieldAlert className={`w-5 h-5 shrink-0 mt-0.5 ${isNightMode ? 'text-rose-400' : 'text-rose-600'} dark:text-rose-400`} />
                  <div className="flex-1 text-[0.9375rem] leading-relaxed [&>p:not(:last-child)]:mb-2">
                    {children}
                  </div>
                </div>
              );
            }

            // Default blockquote
            return (
              <blockquote className={`my-6 pl-4 py-2.5 rounded-r-xl border-l-4 italic
                ${isNightMode
                  ? 'border-sky-500/50 bg-[#131C31]/50 text-slate-300'
                  : 'border-sky-400 bg-sky-50/50 text-slate-700'
                } dark:border-sky-500/50 dark:bg-[#131C31]/50 dark:text-slate-300`}>
                {children}
              </blockquote>
            );
          },

          // ── Lists ────────────────────────────────────────────────
          ul: ({ children }: any) => (
            <ul className={`list-disc pl-6 mb-5 space-y-2.5 text-base sm:text-[1.05rem] leading-[1.85]
              ${isNightMode ? 'text-slate-300 marker:text-[#38BDF8]' : 'text-slate-700 marker:text-[#0284C7]'} dark:text-slate-300 dark:marker:text-[#38BDF8]`}>
              {children}
            </ul>
          ),
          ol: ({ children }: any) => (
            <ol className={`list-decimal pl-6 mb-5 space-y-2.5 text-base sm:text-[1.05rem] leading-[1.85]
              ${isNightMode ? 'text-slate-300 marker:text-[#38BDF8] marker:font-bold' : 'text-slate-700 marker:text-[#0284C7] marker:font-bold'} dark:text-slate-300 dark:marker:text-[#38BDF8]`}>
              {children}
            </ol>
          ),
          li: ({ children }: any) => (
            <li className="pl-1 leading-[1.85]">{children}</li>
          ),

          // ── Table ────────────────────────────────────────────────
          table: ({ children }: any) => (
            <div className="my-6 overflow-x-auto rounded-2xl border border-slate-700/60 shadow-md bg-[#0A0E1A]/40">
              <table className={`w-full text-xs sm:text-sm text-left border-collapse ${isNightMode ? 'text-slate-300' : 'text-slate-700'} dark:text-slate-300`}>
                {children}
              </table>
            </div>
          ),
          thead: ({ children }: any) => (
            <thead className={`text-xs font-bold uppercase tracking-wider border-b
              ${isNightMode ? 'bg-[#0F172A] text-[#38BDF8] border-slate-800' : 'bg-slate-100 text-[#0284C7] border-slate-200'} dark:bg-[#0F172A] dark:text-[#38BDF8] dark:border-slate-800`}>
              {children}
            </thead>
          ),
          th: ({ children }: any) => (
            <th className="px-4 sm:px-5 py-3.5 font-bold whitespace-nowrap">{children}</th>
          ),
          td: ({ children }: any) => (
            <td className={`px-4 sm:px-5 py-3 border-t ${isNightMode ? 'border-slate-800/80 text-slate-300' : 'border-slate-200 text-slate-700'} dark:border-slate-800/80 dark:text-slate-300`}>
              {children}
            </td>
          ),

          // ── Horizontal rule ──────────────────────────────────────
          hr: () => (
            <hr className={`my-8 border-0 h-px bg-linear-to-r from-transparent via-sky-500/30 to-transparent`} />
          ),

          // ── Links ────────────────────────────────────────────────
          a: ({ href, children }: any) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className={`underline underline-offset-4 decoration-1 font-semibold transition-colors
                ${isNightMode
                  ? 'text-[#38BDF8] hover:text-sky-300 decoration-sky-500/40 hover:decoration-sky-400'
                  : 'text-[#0284C7] hover:text-sky-700 decoration-sky-300'
                } dark:text-[#38BDF8] dark:hover:text-sky-300`}
            >
              {children}
            </a>
          ),

          // ── Images ───────────────────────────────────────────────
          img: ({ src, alt }: any) => (
            <figure className="my-6">
              <img
                src={src}
                alt={alt || ''}
                className="rounded-2xl w-full max-w-full h-auto aspect-[16/9] object-cover shadow-md border border-slate-800"
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  const fig = (e.target as HTMLElement).closest('figure');
                  if (fig) (fig as HTMLElement).style.display = 'none';
                }}
              />
              {alt && (
                <figcaption className={`mt-2.5 text-center text-xs sm:text-sm italic
                  ${isNightMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  {alt}
                </figcaption>
              )}
            </figure>
          ),
        }}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
};

