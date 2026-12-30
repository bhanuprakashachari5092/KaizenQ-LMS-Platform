import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Edit,
  Eye,
  FileText,
  Globe,
  MoreVertical,
  Trash2,
} from 'lucide-react';
import type { UnifiedCourseRow } from './CourseWizardModal';

interface CourseTableProps {
  courses: UnifiedCourseRow[];
  onEdit: (course: UnifiedCourseRow) => void;
  onPreview: (course: UnifiedCourseRow) => void;
  onTogglePublish: (course: UnifiedCourseRow) => void;
  onDuplicate: (course: UnifiedCourseRow) => void;
  onDelete: (course: UnifiedCourseRow) => void;
}

function formatDate(raw: string): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const CourseTable: React.FC<CourseTableProps> = ({
  courses,
  onEdit,
  onPreview,
  onTogglePublish,
  onDuplicate,
  onDelete,
}) => {
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenuKey(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuKey(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const renderMenu = (course: UnifiedCourseRow, keyId: string) => {
    const isPublished = course.status === 'Published';
    if (openMenuKey !== keyId) return null;

    return (
      <div
        role="menu"
        className="absolute right-0 top-full mt-1.5 z-30 w-44 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-xs"
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenMenuKey(null);
            onPreview(course);
          }}
          className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-[#0284c7]" />
          <span>Preview</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenMenuKey(null);
            onTogglePublish(course);
          }}
          className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
        >
          {isPublished ? (
            <>
              <FileText className="w-3.5 h-3.5 text-amber-500" />
              <span>Unpublish</span>
            </>
          ) : (
            <>
              <Globe className="w-3.5 h-3.5 text-emerald-500" />
              <span>Publish</span>
            </>
          )}
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenMenuKey(null);
            onDuplicate(course);
          }}
          className="w-full px-3.5 py-2 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5 text-slate-500" />
          <span>Duplicate</span>
        </button>

        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setOpenMenuKey(null);
            onDelete(course);
          }}
          className="w-full px-3.5 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-2 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete</span>
        </button>
      </div>
    );
  };

  return (
    <div ref={containerRef}>
      {/* Desktop Table (borderless, no outer container) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[760px] text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th className="py-3 pr-4">Name</th>
              <th className="py-3 px-4">Lessons</th>
              <th className="py-3 px-4">Price</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Last Updated</th>
              <th className="py-3 pl-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-sm">
            {courses.map((course) => {
              const rowKey = `${course.source}_${course.id}`;
              const isPublished = course.status === 'Published';

              return (
                <tr
                  key={rowKey}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3 min-w-0">
                      {course.thumbnail ? (
                        <img src={course.thumbnail} alt="" loading="lazy" className="h-11 w-16 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-700" />
                      ) : (
                        <span className="h-11 w-16 shrink-0 rounded-lg bg-gradient-to-br from-sky-500 to-violet-600" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white line-clamp-1">
                      {course.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">{course.category || 'General'}</span>
                      {course.level && <span className="px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 font-semibold">{course.level}</span>}
                      {course.source === 'text' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-[#0284c7] text-[10px] font-bold">
                          .txt
                        </span>
                      )}
                    </div>
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {course.lessonsCount > 0 ? `${course.lessonsCount} lessons` : '—'}
                  </td>

                  <td className="py-3.5 px-4 text-sm font-extrabold text-slate-900 dark:text-white">
                    {(course.price ?? 0) > 0 ? `₹${(course.price ?? 0).toLocaleString('en-IN')}` : 'Free'}
                  </td>

                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isPublished
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {course.status}
                    </span>
                  </td>

                  <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                    {formatDate(course.updatedAt)}
                  </td>

                  <td className="py-3.5 px-5 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5 relative">
                      <button
                        type="button"
                        onClick={() => onEdit(course)}
                        className="h-8 px-3 rounded-lg bg-[#0284c7]/10 hover:bg-[#0284c7]/20 text-[#0284c7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        aria-label={`More actions for ${course.title}`}
                        aria-expanded={openMenuKey === `d_${rowKey}`}
                        onClick={() =>
                          setOpenMenuKey((prev) =>
                            prev === `d_${rowKey}` ? null : `d_${rowKey}`
                          )
                        }
                        className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {renderMenu(course, `d_${rowKey}`)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {courses.map((course) => {
          const rowKey = `${course.source}_${course.id}`;
          const isPublished = course.status === 'Published';

          return (
            <article
              key={rowKey}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs"
            >
              {course.thumbnail && <img src={course.thumbnail} alt="" loading="lazy" className="h-32 w-full rounded-xl object-cover" />}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white line-clamp-2">
                    {course.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {course.category || 'General'}{course.level ? ` · ${course.level}` : ''}
                    {course.source === 'text' ? ' · .txt' : ''} · {(course.price ?? 0) > 0 ? `₹${(course.price ?? 0).toLocaleString('en-IN')}` : 'Free'}
                  </p>
                </div>

                <span
                  className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isPublished
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {course.status}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>{course.lessonsCount > 0 ? `${course.lessonsCount} lessons` : '— lessons'}</span>
                <span>Updated {formatDate(course.updatedAt)}</span>
              </div>

              <div className="flex items-center justify-end gap-2 relative pt-1">
                <button
                  type="button"
                  onClick={() => onEdit(course)}
                  className="flex-1 h-9 px-3 rounded-xl bg-[#0284c7]/10 hover:bg-[#0284c7]/20 text-[#0284c7] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  aria-label={`More actions for ${course.title}`}
                  aria-expanded={openMenuKey === `m_${rowKey}`}
                  onClick={() =>
                    setOpenMenuKey((prev) =>
                      prev === `m_${rowKey}` ? null : `m_${rowKey}`
                    )
                  }
                  className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {renderMenu(course, `m_${rowKey}`)}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default React.memo(CourseTable);
