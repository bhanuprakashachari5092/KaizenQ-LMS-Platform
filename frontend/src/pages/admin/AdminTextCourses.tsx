import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Upload,
  FileText,
  Save,
  Globe,
  Eye,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Download,
  Loader2,
  Sparkles,
  ImagePlus,
  Copy,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { parseTextCourse } from '@/utils/textCourseParser';
import { SAMPLE_TEXT_COURSE } from '@/data/sampleTextCourse';
import { TextCourseMarkdown } from '@/components/textCourses/TextCourseMarkdown';
import { textCourseService, type TextCourseRecord } from '@/services/textCourseService';

const MAX_TXT_BYTES = 2 * 1024 * 1024; // 2 MB

export const AdminTextCourses: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [courses, setCourses] = useState<TextCourseRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [lastImageUrl, setLastImageUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [rawText, setRawText] = useState<string>(SAMPLE_TEXT_COURSE);
  const [previewLessonId, setPreviewLessonId] = useState<string>('');

  const parsed = useMemo(() => parseTextCourse(rawText), [rawText]);

  const flatLessons = useMemo(
    () =>
      parsed.modules.flatMap((m) =>
        m.lessons.map((l) => ({ ...l, moduleTitle: m.title }))
      ),
    [parsed]
  );

  const activePreviewLesson = useMemo(() => {
    return flatLessons.find((l) => l.id === previewLessonId) || flatLessons[0] || null;
  }, [flatLessons, previewLessonId]);

  const loadCourses = async () => {
    setLoadingList(true);
    try {
      const list = await textCourseService.listCourses(true);
      setCourses(list);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    void loadCourses();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isTxt =
      file.name.toLowerCase().endsWith('.txt') ||
      file.type === 'text/plain' ||
      file.type === '';
    if (!isTxt) {
      toast.error('Only UTF-8 .txt files are allowed.');
      return;
    }
    if (file.size > MAX_TXT_BYTES) {
      toast.error('File exceeds 2 MB limit.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const text = decoder.decode(buffer);
      setRawText(text);
      toast.success(`Loaded "${file.name}" into editor`);
    } catch {
      toast.error('File must be valid UTF-8 encoded text.');
    }
  };

  const jumpToLine = (lineNum: number) => {
    const el = editorRef.current;
    if (!el) return;
    const lines = rawText.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(lineNum - 1, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    el.focus();
    el.setSelectionRange(offset, offset + (lines[lineNum - 1]?.length || 0));
  };

  const handleSave = async (status: 'Draft' | 'Published') => {
    if (status === 'Published' && !parsed.isValid) {
      const firstErr = parsed.issues.find((i) => i.severity === 'error');
      toast.error(
        firstErr
          ? `Fix validation error on line ${firstErr.line} before publishing.`
          : 'Fix validation errors before publishing.'
      );
      if (firstErr) jumpToLine(firstErr.line);
      return;
    }

    setSaving(true);
    try {
      const saved = await textCourseService.saveCourse({
        id: editingId,
        rawText,
        status,
        createdBy: user?.uid || 'admin',
      });
      setEditingId(saved.id);
      toast.success(
        status === 'Published'
          ? `Published "${saved.title}"!`
          : `Saved "${saved.title}" as Draft.`
      );
      await loadCourses();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save text course.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (course: TextCourseRecord) => {
    if (!window.confirm(`Delete "${course.title}"?`)) return;
    try {
      await textCourseService.deleteCourse(course.id);
      if (editingId === course.id) {
        setEditingId(undefined);
      }
      toast.success('Text course deleted');
      await loadCourses();
    } catch {
      toast.error('Failed to delete text course');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingImage(true);
    try {
      const url = await textCourseService.uploadCourseImage(file);
      setLastImageUrl(url);
      toast.success('Image uploaded! Copy the URL or insert into Markdown.');
    } catch (err: any) {
      toast.error(err?.message || 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleCopyImageUrl = async (asMarkdown = false) => {
    if (!lastImageUrl) return;
    const text = asMarkdown ? `![Course image](${lastImageUrl})` : lastImageUrl;
    await navigator.clipboard.writeText(text);
    setCopiedUrl(true);
    toast.success(asMarkdown ? 'Markdown image tag copied' : 'Image URL copied');
    setTimeout(() => setCopiedUrl(false), 1600);
  };

  const handleDownloadTxt = () => {
    const blob = new Blob([rawText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(parsed.meta.title || 'course').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const errorCount = parsed.issues.filter((i) => i.severity === 'error').length;
  const warningCount = parsed.issues.filter((i) => i.severity === 'warning').length;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-16 text-slate-900 dark:text-slate-100">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            Text Course Authoring (.txt)
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Upload a UTF-8 .txt Markdown course or author in the split editor. Re-uploading keeps student progress intact.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,text/plain"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#0284c7]" />
            <span>Upload .txt</span>
          </button>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleImageUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingImage}
            onClick={() => imageInputRef.current?.click()}
            className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            title="Upload PNG, JPG, or WebP (max 2 MB)"
          >
            {uploadingImage ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0284c7]" />
            ) : (
              <ImagePlus className="w-4 h-4 text-emerald-500" />
            )}
            <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingId(undefined);
              setRawText(SAMPLE_TEXT_COURSE);
              toast.info('Loaded sample template');
            }}
            className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>New / Sample</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadTxt}
            className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            title="Download .txt source"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('Draft')}
            className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('Published')}
            className="h-9 px-4 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
            <span>{editingId ? 'Update & Publish' : 'Publish'}</span>
          </button>
        </div>
      </div>

      {/* Uploaded Image Copyable URL Bar */}
      {lastImageUrl && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
              Uploaded Image URL:
            </span>
            <input
              type="text"
              readOnly
              value={lastImageUrl}
              className="flex-1 min-w-[180px] h-7 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleCopyImageUrl(false)}
              className="h-10 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>Copy URL</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopyImageUrl(true)}
              className="h-10 px-3 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold cursor-pointer"
            >
              Copy ![alt](url)
            </button>
          </div>
        </div>
      )}

      {/* Saved .txt Courses Strip */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Saved .txt Courses ({courses.length})
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(undefined);
                setRawText(SAMPLE_TEXT_COURSE);
              }}
              className="text-xs font-semibold text-[#0284c7] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Another
            </button>
          )}
        </div>

        {loadingList ? (
          <div className="text-xs text-slate-400 py-2">Loading saved .txt courses...</div>
        ) : courses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
            No saved .txt courses yet. Edit the sample below or upload a <code>.txt</code> file and click <strong>Save Draft</strong> or <strong>Publish</strong>.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {courses.map((c) => {
              const isSelected = c.id === editingId;
              return (
                <div
                  key={c.id}
                  className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                    isSelected
                      ? 'border-[#0284c7] bg-sky-50/50 dark:bg-sky-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.status === 'Published'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {c.status}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {c.modules?.length || 0} modules &bull; {c.totalLessons || 0} lessons
                      </span>
                    </div>
                    <h3 className="text-sm font-bold truncate">{c.title}</h3>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(c.id);
                        setRawText(c.rawText);
                        toast.info(`Editing "${c.title}"`);
                      }}
                      className="text-xs font-semibold text-[#0284c7] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Edit / Re-upload</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/text-courses/${c.id}`)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                        title="Open Student Viewer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-500 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Validation Bar */}
      <div
        className={`rounded-xl border p-3.5 space-y-2 ${
          errorCount > 0
            ? 'border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/25'
            : warningCount > 0
            ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25'
            : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5">
            {errorCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-500" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            )}
            <span>
              {errorCount > 0
                ? `${errorCount} error(s) must be fixed before publishing`
                : `Valid .txt course (${parsed.modules.length} modules, ${parsed.totalLessons} lessons)`}
            </span>
          </span>
          <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
            Front matter: {parsed.meta.title || '—'} &bull; {parsed.meta.level || 'No level'}
          </span>
        </div>

        {parsed.issues.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {parsed.issues.map((issue, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => jumpToLine(issue.line)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                  issue.severity === 'error'
                    ? 'bg-rose-500/10 border-rose-400/40 text-rose-700 dark:text-rose-300'
                    : 'bg-amber-500/10 border-amber-400/40 text-amber-800 dark:text-amber-300'
                }`}
              >
                <span className="font-mono font-bold">Line {issue.line}:</span>
                <span>{issue.message}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Split Editor + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-h-[540px]">
        {/* Left: Raw .txt Editor */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
            <span>Markdown .txt Source</span>
            <span className="font-mono text-[11px] text-slate-400">
              {rawText.split('\n').length} lines
            </span>
          </div>
          <textarea
            ref={editorRef}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            spellCheck={false}
            className="flex-1 min-h-[480px] p-4 font-['JetBrains_Mono','Fira_Code',monospace] text-xs leading-relaxed bg-transparent resize-none focus:outline-none text-slate-800 dark:text-slate-100"
            placeholder="---&#10;title: My Course&#10;---"
          />
        </div>

        {/* Right: Live Lesson Preview */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-bold shrink-0">Live Preview</span>
            {flatLessons.length > 0 && (
              <select
                value={activePreviewLesson?.id || ''}
                onChange={(e) => setPreviewLessonId(e.target.value)}
                className="h-10 min-w-0 flex-1 sm:flex-none px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-base sm:text-xs font-medium sm:max-w-[260px] truncate"
              >
                {flatLessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.moduleTitle} — {l.title}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-5">
            {activePreviewLesson ? (
              <TextCourseMarkdown
                markdown={activePreviewLesson.content}
                isDark={
                  typeof document !== 'undefined' &&
                  document.documentElement.classList.contains('dark')
                }
              />
            ) : (
              <p className="text-xs text-slate-400">
                Add a <code># Module</code> and <code>## Lesson</code> to preview rendered content.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
