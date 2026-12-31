import { courseTimeService } from '@/services/courseTimeService';
import { formatMinutes, parseDurationMinutes } from '@/utils/courseTime';
import { courseService, clampProgressPercent, resolveCourseSlug } from '@/services/courseService';
import { courseAliasKeys, readCompletedLocal } from '@/utils/progressTracking';

export interface CourseResume {
  /** 0-100 */
  progress: number;
  moduleNumber: number;
  lastTopic: string;
  /** Milliseconds, 0 when the course has not been opened on this device. */
  lastOpened: number;
  /** "2 h 10 min of 24 hours"; empty when the course has no planned time. */
  timeLabel: string;
}

/**
 * Where a learner stopped in a course. The highest trustworthy progress wins:
 * a 0% checkpoint must not hide 50% saved on the server, and stale unit ids
 * must not push the bar past 100%.
 */
export function getCourseResume(course: any, userId: string): CourseResume {
  // Checkpoint is keyed by canonical slug in the player; read every alias
  // and keep the highest, so this card matches player/dashboard progress.
  const aliases = courseAliasKeys(resolveCourseSlug(String(course.slug || course.id)), course.slug, course.id);
  let checkpoint: any = null;
  for (const alias of aliases) {
    const cp = courseService.getCourseCheckpoint(alias, userId);
    if (cp && (!checkpoint || cp.progressPercent > checkpoint.progressPercent)) checkpoint = cp;
  }
  let progress = Math.max(
    clampProgressPercent(checkpoint?.progressPercent),
    clampProgressPercent(course.progress)
  );

  try {
    const completedLocal = readCompletedLocal(userId, aliases);
    if (completedLocal.length > 0) {
      const unitIds = new Set<string>();
      (course.modules || []).forEach((m: any) => {
        (m.lessons || []).forEach((l: any) => unitIds.add(String(l.id)));
        (m.topics || []).forEach((t: any) => {
          (t.learningUnits || t.units || t.lessons || []).forEach((u: any) => unitIds.add(String(u.id)));
        });
      });
      const done = [...new Set([...completedLocal, ...((checkpoint?.completedSubtopics || []) as unknown[]).map(String)])].filter((id) => unitIds.has(id));
      if (unitIds.size > 0) {
        progress = Math.max(progress, clampProgressPercent((done.length / unitIds.size) * 100));
      }
    }
  } catch {
    // Unreadable local progress: keep the server or checkpoint value.
  }

  const planned = parseDurationMinutes(course.duration);
  // Same key the classroom records under.
  const spent = courseTimeService.getCourseActiveSeconds(userId, resolveCourseSlug(course.slug || course.id));

  // Study time was not recorded before, so do not claim "0 min" for someone
  // who is already part-way through.
  let timeLabel = '';
  if (planned > 0) {
    timeLabel = spent >= 60 ? `${formatMinutes(spent / 60)} of ${formatMinutes(planned)}` : `Plan ${formatMinutes(planned)}`;
  }

  return {
    timeLabel,
    progress,
    moduleNumber: checkpoint ? checkpoint.lastModuleIdx + 1 : 1,
    lastTopic: checkpoint?.lastSubtopicTitle || 'Module overview',
    lastOpened: Date.parse(checkpoint?.lastUpdated || '') || 0,
  };
}
