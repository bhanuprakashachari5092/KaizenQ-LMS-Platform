import React, { useState } from 'react';
import { getCourseCover, getCourseLabel, getCourseVisual, type CourseLike } from './courseVisuals';

/**
 * Branded course thumbnail: the course's own picture (or designed cover),
 * with its subject icon, short title and category overlaid the same way on
 * every course, so a thumbnail always says which course it belongs to.
 * `compact` keeps only the icon badge for small thumbs (dashboard, marquee).
 */
export const CourseCover: React.FC<{
  course: CourseLike;
  className?: string;
  compact?: boolean;
}> = ({ course, className = 'h-44 w-full', compact = false }) => {
  const cover = getCourseCover(course);
  const [failed, setFailed] = useState<string | null>(null);
  const { gradient, Icon } = getCourseVisual(course);
  const showPicture = cover && failed !== cover;
  return (
    <span className={`relative block overflow-hidden bg-linear-to-br ${gradient} ${className}`}>
      {showPicture ? (
        <img
          src={cover}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(cover)}
          className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
        />
      ) : (
        <>
          <span aria-hidden="true" className="absolute -right-10 -top-14 h-44 w-44 rounded-full bg-white/10" />
          <span aria-hidden="true" className="absolute -bottom-16 -left-8 h-40 w-40 rounded-full bg-black/15" />
          <Icon aria-hidden="true" className="absolute inset-0 m-auto h-1/2 w-1/2 text-white/25" strokeWidth={1.25} />
        </>
      )}
      {/* Readability band behind the title, same on photo and designed covers. */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-slate-950/85 via-slate-950/35 to-transparent"
      />
      {!compact && course.category && (
        <span className="absolute left-3 top-3 max-w-[70%] truncate rounded-full bg-slate-950/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
          {course.category}
        </span>
      )}
      {!compact && (
        <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-extrabold tracking-wide text-indigo-700">
          KaizenQ
        </span>
      )}
      <span className={`absolute inset-x-0 bottom-0 flex items-end gap-2.5 ${compact ? 'p-2' : 'p-3.5'}`}>
        <span
          className={`flex shrink-0 items-center justify-center rounded-xl bg-white text-indigo-700 shadow-md ${
            compact ? 'h-7 w-7' : 'h-10 w-10'
          }`}
        >
          <Icon aria-hidden="true" className={compact ? 'h-4 w-4' : 'h-[22px] w-[22px]'} strokeWidth={2} />
        </span>
        {!compact && (
          <span className="min-w-0 pb-0.5 text-[15px] font-bold leading-tight text-white line-clamp-2">
            {getCourseLabel(course)}
          </span>
        )}
      </span>
    </span>
  );
};
