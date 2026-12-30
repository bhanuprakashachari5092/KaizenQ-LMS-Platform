import React from 'react';
import {
  MapPin,
  Clock,
  Users,
  Sparkles,
  ArrowRight,
  DollarSign,
} from 'lucide-react';
import type { Internship } from '@/services/internshipService';
import { getInternshipCover } from './internshipCovers';

interface InternshipCardProps {
  internship: Internship;
  onApply: (internship: Internship) => void;
  onViewDetails: (internship: Internship) => void;
}


export const InternshipCard: React.FC<InternshipCardProps> = ({
  internship,
  onApply,
  onViewDetails,
}) => {
  const isRemote = internship.internshipType?.toUpperCase() === 'REMOTE';
  const isHybrid = internship.internshipType?.toUpperCase() === 'HYBRID';

  return (
    <article className="kq-intern-card">
      <div className="kq-intern-cover">
        <img
          className="kq-intern-bg"
          src={getInternshipCover(internship)}
          alt={`${internship.title} internship cover`}
          loading="lazy"
          decoding="async"
        />
        <div className="kq-intern-badges">
        <div className="kq-intern-chip-row">
          <span className="kq-intern-chip bg-slate-950/75 text-white border-white/20">
            {internship.domain}
          </span>
          <span
            className={`kq-intern-chip ${
              isRemote
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-400/40'
                : isHybrid
                ? 'bg-amber-950/80 text-amber-300 border-amber-400/40'
                : 'bg-purple-950/80 text-purple-300 border-purple-400/40'
            }`}
          >
            {internship.internshipType}
          </span>
        </div>

        {internship.isFeatured && (
          <span className="kq-intern-chip kq-intern-chip-featured">
            <Sparkles className="w-3 h-3" />
            Featured
          </span>
        )}
        </div>
      </div>

      <div className="kq-intern-content">
        <div>
          <h3 className="kq-intern-title line-clamp-2">{internship.title}</h3>

          <div className="kq-intern-details space-y-2.5 mt-3">
            <p className="text-xs text-slate-200 line-clamp-2 leading-relaxed m-0">
              {internship.description ||
                'Structured enterprise-grade project deliverables and technical mentorship.'}
            </p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                {internship.duration}
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-sky-400" />
                {internship.openings} openings
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-rose-400" />
                {internship.location || 'Remote'}
              </span>
              <span className="inline-flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                {internship.stipendAmount || 'Performance Stipend'}
              </span>
            </div>
          </div>
        </div>

        <div className="kq-intern-actions pt-1">
          <button
            type="button"
            onClick={() => onApply(internship)}
            className="kq-intern-btn"
          >
            <span>Apply Now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onViewDetails(internship)}
            className="kq-intern-btn-ghost"
          >
            Details
          </button>
        </div>
      </div>
    </article>
  );
};
