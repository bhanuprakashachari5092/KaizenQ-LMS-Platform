import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useCourses, type CourseItem } from '@/contexts/CourseContext';
import { textCourseService, type TextCourseRecord } from '@/services/textCourseService';
import { courseService } from '@/services/courseService';
import CourseTable from '@/components/admin/courses/CourseTable';
import EmptyCourses from '@/components/admin/courses/EmptyCourses';
import CourseDeleteModal from '@/components/admin/courses/CourseDeleteModal';
import {
  CourseWizardModal,
  type UnifiedCourseRow,
} from '@/components/admin/courses/CourseWizardModal';
import { AICourseGeneratorModal } from '@/components/admin/courses/AICourseGeneratorModal';

type StatusTab = 'All' | 'Published' | 'Draft';

export const Courses: React.FC = () => {
  const { user, userProfile } = useAuth();
  const { courses, addCourse, updateCourse, toggleCourseStatus, deleteCourse, refreshCourses } =
    useCourses();

  const [textCourses, setTextCourses] = useState<TextCourseRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Search, Tabs & Filter Popover State
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeTab, setActiveTab] = useState<StatusTab>('All');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedLevel, setSelectedLevel] = useState('All');
  const [selectedSort, setSelectedSort] = useState('Newest');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);

  // Wizard, AI Generator & Delete Modal State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [aiGeneratorOpen, setAiGeneratorOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<UnifiedCourseRow | null>(null);
  const [courseToDelete, setCourseToDelete] = useState<UnifiedCourseRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadAllCourses = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [txtList] = await Promise.all([
        textCourseService.listCourses(true),
        refreshCourses ? refreshCourses() : Promise.resolve(),
      ]);
      setTextCourses(txtList);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load courses.');
    } finally {
      setIsLoading(false);
    }
  }, [refreshCourses]);

  useEffect(() => {
    void loadAllCourses();
  }, [loadAllCourses]);

  // Keep Firebase in step with the bundled catalog: when an admin opens
  // Course Management, sync all catalog courses (incl. newly shipped ones)
  // to Firestore + Storage once per session.
  const firebaseSyncDone = useRef(false);
  useEffect(() => {
    if (firebaseSyncDone.current || userProfile?.role !== 'admin') return;
    firebaseSyncDone.current = true;
    void courseService
      .syncAllCatalogToFirebase()
      .then(({ synced, failed }) => {
        if (synced > 0) toast.success(`${synced} ${synced === 1 ? 'course' : 'courses'} stored in Firebase.`);
        if (failed.length > 0) {
          const names = failed.slice(0, 3).join(', ') + (failed.length > 3 ? ` and ${failed.length - 3} more` : '');
          toast.error(`Could not store in Firebase: ${names}`);
        }
      })
      .catch(() => toast.error('Courses could not be stored in Firebase. Check admin permissions.'));
  }, [userProfile?.role]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Merge catalog & .txt courses into unified rows
  const allRows = useMemo<UnifiedCourseRow[]>(() => {
    const catalogRows: UnifiedCourseRow[] = courses.map((c) => {
      const moduleLessons = Array.isArray(c.modules)
        ? c.modules.reduce((sum, m) => sum + (m.lessons?.length || 0), 0)
        : 0;
      return {
        id: String(c.id),
        source: 'catalog',
        title: c.title,
        description: c.description || c.shortDescription || '',
        category: c.category || 'General',
        level: c.level || 'All Levels',
        instructor: typeof c.instructor === 'string' ? c.instructor : 'KaizenQ Team',
        duration: c.duration || '',
        thumbnail: c.thumbnail || c.thumbnailUrl || '',
        price: c.price ?? 0,
        status: c.status === 'Published' ? 'Published' : 'Draft',
        lessonsCount: c.totalLessons || moduleLessons || 0,
        updatedAt: c.updatedAt || c.createdAt || c.created || '',
        catalogCourse: c,
      };
    });

    const textRows: UnifiedCourseRow[] = textCourses.map((t) => ({
      id: t.id,
      source: 'text',
      title: t.title,
      description: t.description || '',
      category: 'Text Course (.txt)',
      level: t.level || 'Beginner',
      instructor: 'KaizenQ Team',
      duration: 'Self-paced',
      thumbnail: t.thumbnail || '',
      price: 0,
      status: t.status === 'Published' ? 'Published' : 'Draft',
      lessonsCount: t.totalLessons || 0,
      updatedAt: t.updatedAt || t.createdAt || '',
      textCourse: t,
    }));

    return [...textRows, ...catalogRows];
  }, [courses, textCourses]);

  // Instructor isolation
  const roleScopedRows = useMemo(() => {
    if (userProfile?.role !== 'instructor') return allRows;
    const instName = (userProfile.name || userProfile.fullName || '').toLowerCase();
    const instUid = userProfile.uid;
    return allRows.filter((row) => {
      if (row.source === 'text') {
        return !row.textCourse?.createdBy || row.textCourse.createdBy === instUid;
      }
      const courseInst = (row.instructor || '').toLowerCase();
      return (
        (row.catalogCourse as any)?.instructorId === instUid ||
        (instName && courseInst.includes(instName))
      );
    });
  }, [allRows, userProfile]);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(roleScopedRows.map((c) => c.category).filter((c): c is string => Boolean(c)))
      ),
    [roleScopedRows]
  );

  const levels = useMemo(
    () =>
      Array.from(
        new Set(roleScopedRows.map((c) => c.level).filter((l): l is string => Boolean(l)))
      ),
    [roleScopedRows]
  );

  const tabCounts = useMemo(
    () => ({
      All: roleScopedRows.length,
      Published: roleScopedRows.filter((r) => r.status === 'Published').length,
      Draft: roleScopedRows.filter((r) => r.status === 'Draft').length,
    }),
    [roleScopedRows]
  );


  const catalogStats = useMemo(() => ({
    total: roleScopedRows.length,
    published: roleScopedRows.filter((r) => r.status === 'Published').length,
    drafts: roleScopedRows.filter((r) => r.status === 'Draft').length,
    lessons: roleScopedRows.reduce((sum, r) => sum + (r.lessonsCount || 0), 0),
    value: roleScopedRows.reduce((sum, r) => sum + (r.price || 0), 0),
  }), [roleScopedRows]);

  const filteredAndSorted = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = roleScopedRows.filter((row) => {
      if (activeTab !== 'All' && row.status !== activeTab) return false;
      if (selectedCategory !== 'All' && row.category !== selectedCategory) return false;
      if (selectedLevel !== 'All' && row.level !== selectedLevel) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        (row.category || '').toLowerCase().includes(q) ||
        (row.instructor || '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (selectedSort === 'Title A-Z') return a.title.localeCompare(b.title);
      const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return selectedSort === 'Oldest' ? tA - tB : tB - tA;
    });
  }, [roleScopedRows, activeTab, selectedCategory, selectedLevel, selectedSort, debouncedSearch]);

  const hasActiveFilters =
    Boolean(debouncedSearch.trim()) ||
    activeTab !== 'All' ||
    selectedCategory !== 'All' ||
    selectedLevel !== 'All';

  // Action Handlers
  const handleAddCourse = () => {
    setEditingCourse(null);
    setWizardOpen(true);
  };

  const handleEdit = (row: UnifiedCourseRow) => {
    setEditingCourse(row);
    setWizardOpen(true);
  };

  const handlePreview = (row: UnifiedCourseRow) => {
    const url =
      row.source === 'text' ? `/dashboard/text-courses/${row.id}` : `/courses/${row.id}`;
    window.open(url, '_blank');
  };

  const handleTogglePublish = async (row: UnifiedCourseRow) => {
    const nextStatus: 'Published' | 'Draft' = row.status === 'Published' ? 'Draft' : 'Published';
    try {
      if (row.source === 'text' && row.textCourse) {
        await textCourseService.saveCourse({
          id: row.textCourse.id,
          rawText: row.textCourse.rawText,
          status: nextStatus,
          createdBy: row.textCourse.createdBy || user?.uid,
        });
        await loadAllCourses();
      } else if (row.catalogCourse) {
        await toggleCourseStatus(row.catalogCourse.id);
      }
      toast.success(`"${row.title}" is now ${nextStatus}.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update course status.');
    }
  };

  const handleDuplicate = async (row: UnifiedCourseRow) => {
    try {
      if (row.source === 'text' && row.textCourse) {
        const clonedRaw = row.textCourse.rawText.replace(
          /^title:\s*(.+)$/m,
          (_, t) => `title: ${t.trim()} (Copy)`
        );
        await textCourseService.saveCourse({
          rawText: clonedRaw,
          status: 'Draft',
          createdBy: user?.uid,
        });
        await loadAllCourses();
      } else if (row.catalogCourse) {
        const { id: _ignoreId, ...rest } = row.catalogCourse;
        await addCourse({
          ...rest,
          title: `${row.title} (Copy)`,
          status: 'Draft',
        });
      }
      toast.success(`Duplicated "${row.title}" as a draft.`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to duplicate course.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!courseToDelete) return;
    setIsDeleting(true);
    try {
      if (courseToDelete.source === 'text') {
        await textCourseService.deleteCourse(courseToDelete.id);
        await loadAllCourses();
      } else if (courseToDelete.catalogCourse) {
        const backup = courseToDelete.catalogCourse;
        await deleteCourse(backup.id);
        toast.success(`Deleted "${courseToDelete.title}".`, {
          action: {
            label: 'Undo',
            onClick: () => {
              void courseService
                .restoreCourse(backup as any)
                .then(() => { toast.success(`Restored "${backup.title}".`); void loadAllCourses(); })
                .catch((e: any) => toast.error(e?.message || 'Could not restore the course.'));
            },
          },
        });
        setCourseToDelete(null);
        return;
      }
      toast.success(`Deleted "${courseToDelete.title}".`);
      setCourseToDelete(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete course.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveCatalogCourse = async (
    payload: Partial<CourseItem>,
    existingId?: string | number
  ) => {
    if (existingId !== undefined) {
      await updateCourse(existingId, payload);
    } else {
      await addCourse(payload);
    }
  };

  return (
    <div className="max-w-7xl mx-auto pb-10 space-y-4 text-slate-900 dark:text-slate-100">
      {/* Header: Title + One Primary "+ Add Course" Button */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Course Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage published tracks, drafts, and .txt course content in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {userProfile?.role === 'admin' && (
            <button
              type="button"
              onClick={() => setAiGeneratorOpen(true)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0284c7] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Sparkles className="w-4 h-4 text-[#0284c7]" />
              <span>Generate with AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAddCourse}
            className="px-4 py-2.5 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Course</span>
          </button>
        </div>
      </header>


      {/* Catalog stats: one quiet strip instead of five competing cards */}
      <section aria-label="Catalog statistics" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
        {[
          { label: 'Courses', value: catalogStats.total },
          { label: 'Published', value: catalogStats.published },
          { label: 'Drafts', value: catalogStats.drafts },
          { label: 'Lessons', value: catalogStats.lessons },
          { label: 'Catalog value', value: `\u20B9${catalogStats.value.toLocaleString('en-IN')}` },
        ].map((stat) => (
          <span key={stat.label} className="inline-flex items-baseline gap-1.5">
            <span className="text-base font-extrabold text-slate-900 dark:text-white">{stat.value}</span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{stat.label}</span>
          </span>
        ))}
      </section>

      {/* Search Box + Status Tabs + Compact Filter/Sort Popover */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Status Tabs */}
        <div
          role="tablist"
          aria-label="Course status filter"
          className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start"
        >
          {(['All', 'Published', 'Draft'] as const).map((tab) => {
            const active = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`px-3.5 py-2.5 min-h-[40px] rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-[#0284c7] shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab}</span>
                <span className="text-[11px] opacity-75">({tabCounts[tab]})</span>
              </button>
            );
          })}
        </div>

        {/* Search + Filter/Sort */}
        <div className="flex items-center gap-2 flex-1 md:max-w-md justify-end">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search courses..."
              aria-label="Search courses"
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0284c7]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="relative" ref={filterRef}>
            <button
              type="button"
              onClick={() => setFilterOpen((o) => !o)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                selectedCategory !== 'All' || selectedLevel !== 'All'
                  ? 'border-[#0284c7] text-[#0284c7] bg-sky-50/50 dark:bg-sky-950/30'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Filter</span>
            </button>

            {filterOpen && (
              <div className="absolute right-0 top-full mt-2 z-30 w-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 space-y-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                    Category
                  </label>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full px-2.5 py-2.5 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  >
                    <option value="All">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                    Level
                  </label>
                  <select
                    value={selectedLevel}
                    onChange={(e) => setSelectedLevel(e.target.value)}
                    className="w-full px-2.5 py-2.5 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  >
                    <option value="All">All Levels</option>
                    {levels.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                    Sort by
                  </label>
                  <select
                    value={selectedSort}
                    onChange={(e) => setSelectedSort(e.target.value)}
                    className="w-full px-2.5 py-2.5 min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-base sm:text-sm"
                  >
                    <option value="Newest">Last Updated (Newest)</option>
                    <option value="Oldest">Last Updated (Oldest)</option>
                    <option value="Title A-Z">Name (A–Z)</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Error State */}
      {loadError && (
        <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadAllCourses()}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton State */}
      {isLoading ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse"
            />
          ))}
        </div>
      ) : roleScopedRows.length === 0 ? (
        <EmptyCourses onCreateCourse={handleAddCourse} />
      ) : filteredAndSorted.length === 0 ? (
        <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50/50 dark:bg-slate-900/40">
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
            No courses match your current search or filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveTab('All');
                setSelectedCategory('All');
                setSelectedLevel('All');
              }}
              className="text-xs font-bold text-[#0284c7] hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <CourseTable
          courses={filteredAndSorted}
          onEdit={handleEdit}
          onPreview={handlePreview}
          onTogglePublish={handleTogglePublish}
          onDuplicate={handleDuplicate}
          onDelete={setCourseToDelete}
        />
      )}

      {/* 3-Step Add / Edit Wizard */}
      <CourseWizardModal
        isOpen={wizardOpen}
        editingCourse={editingCourse}
        userId={user?.uid}
        defaultInstructor={userProfile?.name || userProfile?.fullName || 'KaizenQ Team'}
        onClose={() => setWizardOpen(false)}
        onSaveCatalogCourse={handleSaveCatalogCourse}
        onSavedTextCourse={loadAllCourses}
      />

      {/* AI Course Generator Modal (Admin Only) */}
      {userProfile?.role === 'admin' && (
        <AICourseGeneratorModal
          isOpen={aiGeneratorOpen}
          userId={user?.uid}
          onClose={() => setAiGeneratorOpen(false)}
          onSavedDraft={loadAllCourses}
        />
      )}

      {/* Delete Confirmation Modal */}
      <CourseDeleteModal
        isOpen={Boolean(courseToDelete)}
        course={
          courseToDelete
            ? ({
                id: courseToDelete.id,
                title: courseToDelete.title,
                status: courseToDelete.status,
              } as CourseItem)
            : null
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => setCourseToDelete(null)}
        isDeleting={isDeleting}
      />
    </div>
  );
};

export default Courses;
