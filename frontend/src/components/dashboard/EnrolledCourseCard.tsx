import React from 'react';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/buttonStyles';
import { CourseCover } from '@/components/courses/CourseCover';
import type { CourseResume } from '@/utils/courseResume';

export const EnrolledCourseCard: React.FC<{ course: any; resume: CourseResume }> = ({ course, resume }) => {
  const done = resume.progress >= 100;
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start gap-4">
        <CourseCover course={course} compact className="h-16 w-24 shrink-0 rounded-xl" />
        <div className="min-w-0 space-y-1">
          <h3 className="font-heading font-bold text-base leading-snug text-slate-900 dark:text-white">{course.title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 truncate">
            {done ? 'Completed' : `Module ${resume.moduleNumber}: ${resume.lastTopic}`}
          </p>
          {resume.timeLabel && (
            <p className="inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-400">
              <Clock className="w-4 h-4" /> {resume.timeLabel}
            </p>
          )}
        </div>
      </div>
      <div className="mt-auto flex items-center gap-3">
        <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full ${done ? 'bg-emerald-500' : 'bg-indigo-600 dark:bg-indigo-500'}`}
            style={{ width: `${resume.progress}%` }}
          />
        </div>
        <span className="text-sm font-semibold text-slate-900 dark:text-white">{resume.progress}%</span>
        <Link
          to={`/course/${course.slug || course.id}`}
          aria-label={`${done ? 'Review' : 'Continue'} ${course.title}`}
          className={buttonClasses('secondary', 'sm')}
        >
          {done ? 'Review' : 'Continue'}
        </Link>
      </div>
    </Card>
  );
};
