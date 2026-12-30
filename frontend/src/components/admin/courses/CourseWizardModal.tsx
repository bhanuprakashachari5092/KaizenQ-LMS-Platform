import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Globe,
  ImagePlus,
  Loader2,
  Save,
  Upload,
  UploadCloud,
  X,
  ExternalLink,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CourseItem } from '@/contexts/CourseContext';
import { parseTextCourse } from '@/utils/textCourseParser';
import { SAMPLE_TEXT_COURSE } from '@/data/sampleTextCourse';
import { TextCourseMarkdown } from '@/components/textCourses/TextCourseMarkdown';
import { textCourseService, type TextCourseRecord } from '@/services/textCourseService';
import { getCourseCover } from '@/components/courses/courseCovers';

export type UnifiedCourseSource = 'catalog' | 'text';

export interface UnifiedCourseRow {
  id: string;
  source: UnifiedCourseSource;
  title: string;
  description?: string;
  category?: string;
  level?: string;
  instructor?: string;
  duration?: string;
  thumbnail?: string;
  price?: number;
  status: 'Published' | 'Draft';
  lessonsCount: number;
  updatedAt: string;
  catalogCourse?: CourseItem;
  textCourse?: TextCourseRecord;
}

interface CourseWizardModalProps {
  isOpen: boolean;
  editingCourse: UnifiedCourseRow | null;
  userId?: string;
  defaultInstructor?: string;
  onClose: () => void;
  onSaveCatalogCourse: (
    payload: Partial<CourseItem>,
    existingId?: string | number
  ) => Promise<void>;
  onSavedTextCourse: () => Promise<void>;
}

const MAX_TXT_BYTES = 2 * 1024 * 1024;
const STEPS = [
  { id: 1, label: 'Details' },
  { id: 2, label: 'Content' },
  { id: 3, label: 'Publish' },
] as const;

function buildDefaultRawText(meta: {
  title: string;
  description: string;
  level: string;
  thumbnail: string;
}): string {
  return [
    '---',
    `title: ${meta.title || 'Untitled Course'}`,
    `description: ${meta.description || 'Course overview and learning goals.'}`,
    `level: ${meta.level || 'Beginner'}`,
    `thumbnail: ${meta.thumbnail || ''}`,
    '---',
    '',
    '# Module 1: Getting Started',
    '',
    '## Lesson 1: Introduction',
    'Write your lesson content here in Markdown.',
    '',
  ].join('\n');
}

function syncFrontMatter(
  rawText: string,
  meta: { title: string; description: string; level: string; thumbnail: string }
): string {
  const fmRegex = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;
  const block = [
    '---',
    `title: ${meta.title.trim() || 'Untitled Course'}`,
    `description: ${meta.description.trim() || ''}`,
    `level: ${meta.level.trim() || 'Beginner'}`,
    `thumbnail: ${meta.thumbnail.trim() || ''}`,
    '---',
    '',
  ].join('\n');

  if (fmRegex.test(rawText)) {
    return rawText.replace(fmRegex, block);
  }
  return `${block}${rawText}`;
}

export const CourseWizardModal: React.FC<CourseWizardModalProps> = ({
  isOpen,
  editingCourse,
  userId,
  defaultInstructor = 'KaizenQ Team',
  onClose,
  onSaveCatalogCourse,
  onSavedTextCourse,
}) => {
  const navigate = useNavigate();
  const txtInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [lastImageUrl, setLastImageUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Step 1: Details
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Programming');
  const [level, setLevel] = useState('Beginner');
  const [instructor, setInstructor] = useState(defaultInstructor);
  const [duration, setDuration] = useState('4 Weeks');
  const [thumbnail, setThumbnail] = useState('');
  const [price, setPrice] = useState('0');

  // Step 2: Content (.txt Markdown)
  const [rawText, setRawText] = useState(SAMPLE_TEXT_COURSE);
  const [previewLessonId, setPreviewLessonId] = useState('');

  // Step 3: Publish
  const [targetStatus, setTargetStatus] = useState<'Draft' | 'Published'>('Published');

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setLastImageUrl('');
    setCopiedUrl(false);

    if (!editingCourse) {
      setTitle('');
      setDescription('');
      setCategory('Programming');
      setLevel('Beginner');
      setInstructor(defaultInstructor);
      setDuration('4 Weeks');
      setThumbnail('');
      setPrice('0');
      setRawText(
        buildDefaultRawText({
          title: 'New Course',
          description: 'Course overview and learning goals.',
          level: 'Beginner',
          thumbnail: '',
        })
      );
      setTargetStatus('Published');
      return;
    }

    setTitle(editingCourse.title || '');
    setDescription(editingCourse.description || '');
    setCategory(editingCourse.category || 'Programming');
    setLevel(editingCourse.level || 'Beginner');
    setInstructor(editingCourse.instructor || defaultInstructor);
    setDuration(editingCourse.duration || '4 Weeks');
    setThumbnail(editingCourse.thumbnail || '');
    setPrice(String(editingCourse.price ?? 0));
    setTargetStatus(editingCourse.status || 'Draft');

    if (editingCourse.textCourse?.rawText) {
      setRawText(editingCourse.textCourse.rawText);
    } else {
      setRawText(
        buildDefaultRawText({
          title: editingCourse.title || '',
          description: editingCourse.description || '',
          level: editingCourse.level || 'Beginner',
          thumbnail: editingCourse.thumbnail || '',
        })
      );
    }
  }, [isOpen, editingCourse, defaultInstructor]);

  const effectiveRawText = useMemo(
    () =>
      syncFrontMatter(rawText, {
        title: title || 'Untitled Course',
        description,
        level,
        thumbnail,
      }),
    [rawText, title, description, level, thumbnail]
  );

  const parsed = useMemo(() => parseTextCourse(effectiveRawText), [effectiveRawText]);
  const flatLessons = useMemo(
    () =>
      parsed.modules.flatMap((m) =>
        m.lessons.map((l) => ({ ...l, moduleTitle: m.title }))
      ),
    [parsed]
  );
  const activePreviewLesson = useMemo(
    () => flatLessons.find((l) => l.id === previewLessonId) || flatLessons[0] || null,
    [flatLessons, previewLessonId]
  );

  if (!isOpen) return null;

  const isCatalogEdit = editingCourse?.source === 'catalog';
  const isTextMode = !editingCourse || editingCourse.source === 'text';

  const handleTxtUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isTxt =
      file.name.toLowerCase().endsWith('.txt') ||
      file.type === 'text/plain' ||
      file.type === '';
    if (!isTxt) {
      toast.error('Please upload a UTF-8 .txt file.');
      return;
    }
    if (file.size > MAX_TXT_BYTES) {
      toast.error('File exceeds the 2 MB limit.');
      return;
    }

    try {
      const content = await file.text();
      setRawText(content);
      const nextParsed = parseTextCourse(content);
      if (nextParsed.meta.title && !title.trim()) {
        setTitle(nextParsed.meta.title);
      }
      if (nextParsed.meta.description && !description.trim()) {
        setDescription(nextParsed.meta.description);
      }
      if (nextParsed.meta.level) {
        setLevel(nextParsed.meta.level);
      }
      if (nextParsed.meta.thumbnail && !thumbnail.trim()) {
        setThumbnail(nextParsed.meta.thumbnail);
      }
      toast.success(`Loaded "${file.name}".`);
    } catch {
      toast.error('Unable to read the .txt file as UTF-8.');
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
      setThumbnail(url);
      toast.success('Thumbnail uploaded and set. Save to publish it live.');
    } catch (err: any) {
      toast.error(err?.message || 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleCopyImage = async (markdownFormat: boolean) => {
    if (!lastImageUrl) return;
    const text = markdownFormat ? `![Course image](${lastImageUrl})` : lastImageUrl;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(true);
      toast.success(markdownFormat ? 'Copied Markdown image snippet.' : 'Copied image URL.');
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      toast.error('Failed to copy to clipboard.');
    }
  };

  const jumpToLine = (line: number) => {
    setStep(2);
    requestAnimationFrame(() => {
      const ta = editorRef.current;
      if (!ta) return;
      const lines = ta.value.split('\n');
      let pos = 0;
      for (let i = 0; i < Math.min(line - 1, lines.length); i++) {
        pos += lines[i].length + 1;
      }
      ta.focus();
      ta.setSelectionRange(pos, pos + (lines[line - 1]?.length || 0));
    });
  };

  const handleSave = async (statusToSave: 'Draft' | 'Published') => {
    if (!title.trim()) {
      toast.error('Please enter a course title in Details.');
      setStep(1);
      return;
    }

    if (isTextMode && statusToSave === 'Published' && !parsed.isValid) {
      toast.error('Fix the content validation errors before publishing.');
      setStep(3);
      return;
    }

    setSaving(true);
    try {
      if (isCatalogEdit && editingCourse?.catalogCourse) {
        await onSaveCatalogCourse(
          {
            title: title.trim(),
            description: description.trim(),
            category: category.trim() || 'Programming',
            level: level.trim() || 'Beginner',
            instructor: instructor.trim() || defaultInstructor,
            duration: duration.trim() || 'Self-paced',
            thumbnail: thumbnail.trim(),
            price: Math.max(0, Number(price) || 0),
            status: statusToSave,
          },
          editingCourse.catalogCourse.id
        );
      } else {
        await textCourseService.saveCourse({
          id: editingCourse?.textCourse?.id,
          rawText: effectiveRawText,
          status: statusToSave,
          createdBy: userId,
        });
        await onSavedTextCourse();
      }

      toast.success(
        statusToSave === 'Published'
          ? `"${title.trim()}" published successfully.`
          : `"${title.trim()}" saved as draft.`
      );
      onClose();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save course.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-wizard-title"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header + 3-Step Indicator */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="course-wizard-title" className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {editingCourse ? `Edit Course: ${editingCourse.title}` : 'Add Course'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete the 3 steps below or save as a draft at any time.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <nav className="flex items-center gap-1.5" aria-label="Course steps">
              {STEPS.map((s) => {
                const active = step === s.id;
                const done = step > s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStep(s.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0284c7] text-white'
                        : done
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-[#0284c7]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-black/15 dark:bg-white/15 inline-flex items-center justify-center text-[10px]">
                      {done ? <Check className="w-2.5 h-2.5" /> : s.id}
                    </span>
                    <span className="hidden sm:inline">{s.label}</span>
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {step === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Course Name *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Python Fundamentals"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief summary of what students will learn..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Level
                </label>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                  <option value="All Levels">All Levels</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Category
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Programming, Web Development, AI..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                />
              </div>

              {isCatalogEdit && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      Instructor
                    </label>
                    <input
                      type="text"
                      value={instructor}
                      onChange={(e) => setInstructor(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        Duration
                      </label>
                      <input
                        type="text"
                        value={duration}
                        onChange={(e) => setDuration(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                        Price (INR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Thumbnail URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={thumbnail}
                    onChange={(e) => setThumbnail(e.target.value)}
                    placeholder="https://... or upload an image in Step 2"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0284c7]"
                  />
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {uploadingImage ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ImagePlus className="w-4 h-4 text-[#0284c7]" />
                    )}
                    <span>Upload</span>
                  </button>
                </div>
                {(() => {
                  const curated = getCourseCover({ slug: (editingCourse as any)?.slug || editingCourse?.id, title, thumbnail: '' });
                  const effective = thumbnail.trim() || curated || '';
                  return effective ? (
                    <div className="mt-3 space-y-2">
                      <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700">
                        <img src={effective} alt="Course thumbnail preview" className="w-full h-40 object-cover" loading="lazy" decoding="async" />
                        <span className="absolute top-3 left-3 bg-slate-900/80 text-white px-2.5 py-1 rounded-full text-[10px] font-bold">
                          {thumbnail.trim() ? 'Your uploaded thumbnail' : 'Curated KaizenQ thumbnail'}
                        </span>
                      </div>
                      {thumbnail.trim() && (
                        <div className="flex flex-wrap gap-2">
                          <button type="button" onClick={() => setThumbnail('')} className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer">Remove thumbnail</button>
                          <button type="button" onClick={() => setThumbnail('')} className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer">Reset to curated</button>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-400 font-medium">PNG, JPG or WebP, max 2MB here. Upload replaces the current thumbnail; remove/reset brings back the curated one. Save to publish live.</p>
                    </div>
                  ) : null;
                })()}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {isCatalogEdit && editingCourse?.catalogCourse && (
                <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 dark:text-slate-200">
                    This catalog course uses the module-tree curriculum ({editingCourse.lessonsCount} lessons).
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`/admin/courses/${editingCourse.catalogCourse!.id}/edit`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Module Builder</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/admin/courses/bulk-import');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UploadCloud className="w-3.5 h-3.5 text-[#0284c7]" />
                      <span>Bulk Import</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Content Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => txtInputRef.current?.click()}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#0284c7]" />
                    <span>Upload .txt</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {uploadingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-[#0284c7]" />
                    )}
                    <span>Upload Image</span>
                  </button>
                  {!editingCourse && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate('/admin/courses/bulk-import');
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UploadCloud className="w-3.5 h-3.5 text-[#0284c7]" />
                      <span>Bulk Import</span>
                    </button>
                  )}
                </div>

                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {parsed.modules.length} module(s) · {flatLessons.length} lesson(s)
                </span>
              </div>

              {lastImageUrl && (
                <div className="p-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono text-sky-700 dark:text-sky-300 max-w-md">
                    {lastImageUrl}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyImage(false)}
                      className="px-2.5 py-1 rounded-lg bg-[#0284c7] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>Copy URL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyImage(true)}
                      className="px-2.5 py-1 rounded-lg border border-sky-500/40 font-semibold cursor-pointer"
                    >
                      Copy ![alt](url)
                    </button>
                  </div>
                </div>
              )}

              {/* Split Editor + Live Preview */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#0284c7]" />
                      Markdown (.txt)
                    </span>
                    <span className="text-slate-400 font-normal">UTF-8</span>
                  </div>
                  <textarea
                    ref={editorRef}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    spellCheck={false}
                    className="w-full h-80 p-3.5 font-mono text-xs leading-6 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
                  <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 text-xs font-bold">
                    <span>Live Preview</span>
                    {flatLessons.length > 0 && (
                      <select
                        value={activePreviewLesson?.id || ''}
                        onChange={(e) => setPreviewLessonId(e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                      >
                        {flatLessons.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.moduleTitle} / {l.title}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="h-80 overflow-y-auto p-4 bg-white dark:bg-slate-950">
                    {activePreviewLesson ? (
                      <TextCourseMarkdown
                        markdown={activePreviewLesson.content}
                        isDark={document.documentElement.classList.contains('dark')}
                      />
                    ) : (
                      <p className="text-xs text-slate-400">
                        Add a `# Module` and `## Lesson` heading to preview content.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 bg-slate-50/70 dark:bg-slate-950/50">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Course Summary
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block">Name</span>
                    <span className="font-bold text-slate-900 dark:text-white">{title || 'Untitled'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Level</span>
                    <span className="font-bold text-slate-900 dark:text-white">{level}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Lessons</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {isCatalogEdit ? editingCourse?.lessonsCount ?? 0 : flatLessons.length}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Format</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {isCatalogEdit ? 'Catalog Course' : 'Text (.txt)'}
                    </span>
                  </div>
                </div>
              </div>

              {isTextMode && (
                <div
                  className={`rounded-xl border p-4 space-y-2 ${
                    parsed.isValid
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-rose-500/30 bg-rose-500/5'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    {parsed.isValid ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Validation passed — ready to publish.
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-rose-500" />
                        <span className="text-rose-600 dark:text-rose-400">
                          {parsed.issues.filter((i) => i.severity === 'error').length} validation error(s) found:
                        </span>
                      </>
                    )}
                  </div>
                  {parsed.issues.length > 0 && (
                    <ul className="space-y-1">
                      {parsed.issues.map((issue, idx) => (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() => jumpToLine(issue.line)}
                            className="text-xs text-left hover:underline text-rose-600 dark:text-rose-300 cursor-pointer"
                          >
                            Line {issue.line}: {issue.message} (click to edit)
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Target Status:
                </span>
                {(['Published', 'Draft'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setTargetStatus(st)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                      targetStatus === st
                        ? 'bg-[#0284c7] border-[#0284c7] text-white'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={txtInputRef}
          type="file"
          accept=".txt,text/plain"
          onChange={handleTxtUpload}
          className="hidden"
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleImageUpload}
          className="hidden"
        />

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-950/60">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Draft')}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save as Draft</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(targetStatus)}
                className="px-4 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Globe className="w-3.5 h-3.5" />
                )}
                <span>{targetStatus === 'Published' ? 'Publish Course' : 'Save Draft'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
