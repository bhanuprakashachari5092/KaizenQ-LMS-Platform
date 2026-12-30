import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  FileText,
  Briefcase,
  UserCheck,
  Tag,
  Receipt,
  GraduationCap,
  ClipboardList,
  Users,
  Upload,
} from 'lucide-react';
import { AiInterviewerIcon } from '@/components/common/AiInterviewerIcon';

export interface AdminIsoNavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

const DEFAULT_ADMIN_ITEMS: AdminIsoNavItem[] = [
  { name: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard },
  { name: 'CRM / ERP', href: '/admin/crm', icon: Users },
  { name: 'Courses', href: '/admin/courses', icon: BookOpen },
  { name: 'Content', href: '/admin/course-content', icon: FileText },
  { name: 'Internships', href: '/admin/careers', icon: Briefcase },
  { name: 'Students', href: '/admin/students', icon: UserCheck },
  { name: 'AI Interviewer', href: '/admin/ai-interviewer', icon: AiInterviewerIcon },
  { name: 'Coupons', href: '/admin/coupons', icon: Tag },
  { name: 'Transactions', href: '/admin/transactions', icon: Receipt },
  { name: 'Enrollments', href: '/admin/enrollments', icon: GraduationCap },
  { name: 'Assessments', href: '/admin/assessments', icon: ClipboardList },
  { name: 'AI Tutor Usage', href: '/admin/tutor-usage', icon: ClipboardList },
  { name: 'Users', href: '/admin/users', icon: Users },
  { name: 'Cohorts', href: '/admin/cohorts', icon: Users },
  { name: 'Text Courses', href: '/admin/text-courses', icon: FileText },
  { name: 'Bulk Import', href: '/admin/courses/bulk-import', icon: Upload },
];

interface AdminIsometricMenuProps {
  items?: AdminIsoNavItem[];
  isItemActive: (href: string) => boolean;
  onNavigate?: () => void;
}

export const AdminIsometricMenu: React.FC<AdminIsometricMenuProps> = ({
  items = DEFAULT_ADMIN_ITEMS,
  isItemActive,
  onNavigate,
}) => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [isDimmed, setIsDimmed] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);
  const idleTimerRef = useRef<number | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);

  const resetAutoCloseTimer = React.useCallback(() => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    if (!isOpen) return;
    autoCloseTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 4000);
  }, [isOpen]);

  const resetIdleTimer = React.useCallback(() => {
    setIsDimmed(false);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setIsDimmed(true);
    }, 3000);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setIsDimmed(false);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      resetAutoCloseTimer();
      return () => {
        if (autoCloseTimerRef.current !== null) {
          window.clearTimeout(autoCloseTimerRef.current);
          autoCloseTimerRef.current = null;
        }
      };
    }
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    resetIdleTimer();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [isOpen, resetIdleTimer, resetAutoCloseTimer]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const activeIdx = Math.max(
    0,
    items.findIndex((item) => isItemActive(item.href))
  );
  const count = items.length || 1;
  const activeAngleDeg = (360 / count) * activeIdx - 90;
  const currentItem = items[activeIdx];

  const handleToggleKnob = () => {
    setIsOpen((prev) => !prev);
  };

  const handleSelect = (href: string) => {
    navigate(href);
    onNavigate?.();
    setIsOpen(false);
  };

  const handleInteraction = () => {
    resetIdleTimer();
    if (isOpen) {
      resetAutoCloseTimer();
    }
  };

  return (
    <div
      ref={dockRef}
      className={`kq-rotary-dock ${isDimmed && !isOpen ? 'is-dimmed' : ''}`}
      onMouseEnter={handleInteraction}
      onMouseMove={handleInteraction}
      onFocus={handleInteraction}
      onTouchStart={handleInteraction}
      aria-label="Admin Rotary Navigation"
    >
      <div
        className={`kq-rotary-selector ${isOpen ? 'active' : ''}`}
        style={
          {
            '--angle': `${isOpen ? activeAngleDeg : -90}deg`,
          } as React.CSSProperties
        }
      >
        <button
          type="button"
          onClick={handleToggleKnob}
          className="kq-rotary-knob"
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Close admin menu' : 'Open admin menu'}
          title={isOpen ? 'Close Admin Menu' : `Admin Menu (${currentItem?.name || 'Dashboard'})`}
        >
          {currentItem && (
            <span
              className="kq-rotary-center-icon"
              style={{ transform: `rotate(${-(isOpen ? activeAngleDeg : -90) - 90}deg)` }}
            >
              <currentItem.icon className="w-5 h-5" />
            </span>
          )}
          <span className="sr-only">Toggle Admin Menu</span>
        </button>

        <ul>
          {items.map((item, idx) => {
            const Icon = item.icon;
            const selected = idx === activeIdx;
            const itemDeg = (360 / count) * idx;

            return (
              <li
                key={item.href}
                className={selected ? 'is-selected' : ''}
                style={
                  {
                    '--item-deg': `${itemDeg}deg`,
                    '--item-delay': `${idx * 0.04}s`,
                  } as React.CSSProperties
                }
              >
                <button
                  type="button"
                  onClick={() => handleSelect(item.href)}
                  title={item.name}
                  aria-label={item.badge ? `${item.name} (${item.badge} new)` : item.name}
                  aria-current={selected ? 'page' : undefined}
                  className="kq-rotary-item-btn"
                >
                  <span
                    className="kq-rotary-icon-wrap relative"
                    style={{ transform: `rotate(${-itemDeg}deg)` }}
                  >
                    <Icon className="w-5 h-5" />
                    {!!item.badge && item.badge > 0 && (
                      <span className="absolute -top-2 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center ring-2 ring-white">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </span>
                </button>
                <span
                  className="kq-rotary-tooltip"
                  style={{ transform: `rotate(${-itemDeg}deg)` }}
                >
                  {item.name}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};
