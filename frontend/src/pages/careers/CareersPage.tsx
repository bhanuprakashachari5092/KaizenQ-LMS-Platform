import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, Search, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Lottie } from 'lottie-react';
import { useAuth } from '@/contexts/AuthContext';
import { InternshipCard } from '@/components/careers/InternshipCard';
import { InternshipApplyModal } from '@/components/careers/InternshipApplyModal';
import { InternshipDetailModal } from '@/components/careers/InternshipDetailModal';
import { internshipService, getDeletedOpportunityIds, type Internship, type InternshipDetail } from '@/services/internshipService';
import { DEFAULT_CAREER_OPENINGS } from '@/services/careersService';
import { SEOHead } from '@/components/seo/SEOHead';
import { CoFounderSchema, OrganizationSchema } from '@/components/seo/StructuredData';

const JOB_TYPE_TABS = [
  { id: 'ALL', label: 'All Openings' },
  { id: 'INTERNSHIP', label: 'Internships' },
  { id: 'FULL_TIME', label: 'Full-time' },
  { id: 'PART_TIME', label: 'Part-time' },
  { id: 'REMOTE', label: 'Remote Only' },
];

const DOMAIN_CATEGORIES = [
  'ALL',
  'Full Stack Web Development',
  'Frontend Development',
  'Artificial Intelligence & Machine Learning',
  'Data Science',
  'Cloud Computing & DevOps',
  'UI/UX Design',
  'QA / Testing',
  'Cybersecurity',
];

const DEPARTMENTS = [
  'ALL',
  'Engineering',
  'AI & Machine Learning',
  'Data Science',
  'Cloud & Infrastructure',
  'Product & Design',
  'Quality Engineering',
  'Information Security',
];

const WORK_MODES = ['ALL', 'REMOTE', 'HYBRID', 'ONSITE'];

export const CareersPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [internships, setInternships] = useState<Internship[]>(() => {
    const deletedIds = new Set(getDeletedOpportunityIds());
    return DEFAULT_CAREER_OPENINGS.filter((o) => !deletedIds.has(o.id));
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [activeTab, setActiveTab] = useState('ALL');
  const [selectedDomain, setSelectedDomain] = useState('ALL');
  const [selectedDepartment, setSelectedDepartment] = useState('ALL');
  const [selectedMode, setSelectedMode] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [heroLottieData, setHeroLottieData] = useState<object | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    let active = true;
    fetch('https://lottie.host/144e7632-5220-4516-98a3-89240818ea3e/9sffeqOtYv.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setHeroLottieData(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Modals state
  const [selectedInternshipForApply, setSelectedInternshipForApply] = useState<Internship | null>(null);
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);

  const [selectedInternshipDetail, setSelectedInternshipDetail] = useState<InternshipDetail | Internship | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);

  // Load opportunities dynamically from backend (published only)
  const loadInternships = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await internshipService.getOpenInternships({
        domain: selectedDomain !== 'ALL' ? selectedDomain : undefined,
        department: selectedDepartment !== 'ALL' ? selectedDepartment : undefined,
        employmentType: activeTab !== 'ALL' && activeTab !== 'REMOTE' ? activeTab : undefined,
        internshipType: activeTab === 'REMOTE' ? 'REMOTE' : selectedMode !== 'ALL' ? selectedMode : undefined,
        search: searchQuery.trim() || undefined,
        size: 50,
      });

      if (data && Array.isArray(data.content)) {
        setInternships(data.content);
      }
    } catch (err: any) {
      console.warn('Backend /careers offline or unreachable, activating fallback openings:', err);
      const deletedIds = new Set(getDeletedOpportunityIds());
      setInternships(DEFAULT_CAREER_OPENINGS.filter((o) => !deletedIds.has(o.id)));
      setError(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInternships();
  }, [activeTab, selectedDomain, selectedDepartment, selectedMode]);

  useEffect(() => {
    // Admin posts/publishes an internship -> display updates automatically.
    const unsub = internshipService.subscribeOpenInternships(() => { void loadInternships(); });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadInternships();
  };

  const handleOpenApply = (intern: Internship | null) => {
    if (!user) {
      toast.info('Please sign in to apply for this internship.');
      navigate('/auth/login?redirect=%2Fcareers');
      return;
    }
    setSelectedInternshipForApply(intern);
    setIsApplyModalOpen(true);
  };

  const handleOpenDetail = async (intern: Internship) => {
    try {
      const detail = await internshipService.getInternshipDetail(intern.slug || intern.id);
      setSelectedInternshipDetail(detail || intern);
    } catch {
      setSelectedInternshipDetail(intern);
    }
    setIsDetailModalOpen(true);
  };

  const scrollToOpenings = () => {
    const el = document.getElementById('openings-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleResetFilters = () => {
    setActiveTab('ALL');
    setSelectedDomain('ALL');
    setSelectedDepartment('ALL');
    setSelectedMode('ALL');
    setSearchQuery('');
  };

  return (
    <div className="space-y-6">
      <SEOHead
        title="Internships & Careers — KaizenQ | Shaivika IT Technologies"
        description="Explore internships and engineering roles at KaizenQ under Shaivika IT Technologies."
        keywords="KaizenQ Internships, Shaivika IT Technologies Careers, Internships"
      />
      <OrganizationSchema />
      <CoFounderSchema />

      {/* Hero Section with Larger Lottie Animation & Glassmorphic Card */}
      <section id="internships-hero" className="kq-glass-card rounded-2xl p-5 sm:p-7 flex flex-col-reverse md:flex-row items-center justify-between gap-4">
        <div className="space-y-2.5 text-center md:text-left">
          <h1 className="font-heading text-3xl sm:text-4xl lg:text-[2.6rem] font-extrabold tracking-tight leading-[1.12] text-slate-950 dark:text-white">
            Internships{' '}
            <span className="kq-gradient-text">
              &amp; Careers
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
            Build production code with engineering mentors and earn verifiable experience credentials
          </p>
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => handleOpenApply(null)}
              className="kq-btn-glow w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full text-white text-xs font-bold cursor-pointer shrink-0"
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span>General Application</span>
            </button>
          </div>
        </div>

        {heroLottieData && (
          <div className="shrink-0 w-64 h-64 sm:w-80 sm:h-80 md:w-96 md:h-96 -my-4 flex items-center justify-center">
            <Lottie
              src={heroLottieData}
              loop
              autoplay
              aria-label="Internships and Careers Animation"
              className="w-full h-full"
            />
          </div>
        )}
      </section>

      {/* Filter Row 1: Segmented Tabs + Search */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:inline-flex sm:p-1 sm:rounded-full sm:bg-slate-100 sm:dark:bg-slate-900 sm:border sm:border-slate-200 sm:dark:border-slate-800 sm:w-fit max-w-full">
            {JOB_TYPE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border sm:border-0 ${
                  activeTab === tab.id
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white dark:bg-slate-900 sm:bg-transparent border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
                {tab.id === 'ALL' ? ` (${internships.length})` : ''}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search internships by role, track, or skill..."
              className="w-full h-9 pl-9 pr-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-hidden focus:border-indigo-500"
            />
          </form>
        </div>

        {/* Filter Row 2: Pill Dropdowns */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          <select
            value={selectedDomain}
            onChange={(e) => setSelectedDomain(e.target.value)}
            aria-label="Filter by domain"
            className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
          >
            {DOMAIN_CATEGORIES.map((d) => (
              <option key={d} value={d}>
                {d === 'ALL' ? 'Domain: All Domains' : d}
              </option>
            ))}
          </select>

          <select
            value={selectedDepartment}
            onChange={(e) => setSelectedDepartment(e.target.value)}
            aria-label="Filter by department"
            className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
          >
            {DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {dept === 'ALL' ? 'Department: All' : dept}
              </option>
            ))}
          </select>

          <select
            value={selectedMode}
            onChange={(e) => setSelectedMode(e.target.value)}
            aria-label="Filter by work mode"
            className="w-full sm:w-auto min-w-0 h-8 px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-hidden focus:border-indigo-500 cursor-pointer truncate"
          >
            {WORK_MODES.map((m) => (
              <option key={m} value={m}>
                {m === 'ALL' ? 'Work Mode: All' : m}
              </option>
            ))}
          </select>

          {(activeTab !== 'ALL' || selectedDomain !== 'ALL' || selectedDepartment !== 'ALL' || selectedMode !== 'ALL' || searchQuery.trim().length > 0) && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="w-full sm:w-auto h-8 px-3 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Listings Grid / Empty State */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <div className="h-4 w-24 bg-slate-100 dark:bg-slate-800 rounded" />
              <div className="h-5 w-3/4 bg-slate-100 dark:bg-slate-800 rounded" />
              <div className="h-12 w-full bg-slate-100 dark:bg-slate-800 rounded" />
            </div>
          ))}
        </div>
      ) : internships.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-16 px-6 text-center space-y-3">
          <Briefcase className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">No openings found matching your criteria</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Try adjusting your domain, department, or work mode filters, or submit a general application.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Reset Filters
            </button>
            <button
              type="button"
              onClick={() => handleOpenApply(null)}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
            >
              General Application
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {internships.map((internship) => (
            <InternshipCard
              key={internship.id}
              internship={internship}
              onApply={handleOpenApply}
              onViewDetails={handleOpenDetail}
            />
          ))}
        </div>
      )}

      {/* Academic & Recruitment Transparency Notice */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-500 dark:text-slate-400 space-y-1">
        <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span>Academic &amp; Recruitment Transparency Notice</span>
        </div>
        <p className="leading-relaxed">
          KaizenQ internship programs focus on structured engineering practice and real code reviews. Completion certificates are issued strictly upon completing milestone deliverables and rubric evaluations.
        </p>
      </div>

      {/* ─── MODALS ─── */}
      <InternshipApplyModal
        internship={selectedInternshipForApply}
        isOpen={isApplyModalOpen}
        onClose={() => {
          setIsApplyModalOpen(false);
          setSelectedInternshipForApply(null);
        }}
        onSuccess={() => loadInternships()}
      />

      <InternshipDetailModal
        internship={selectedInternshipDetail}
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedInternshipDetail(null);
        }}
        onApply={(intern) => {
          setIsDetailModalOpen(false);
          handleOpenApply(intern);
        }}
      />
    </div>
  );
};
