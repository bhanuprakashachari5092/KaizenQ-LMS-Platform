import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { 
  FileText, 
  Printer, 
  Save, 
  Sparkles, 
  Plus, 
  Trash2, 
  Briefcase, 
  GraduationCap, 
  Wand2,
  LayoutTemplate,
  FolderGit2,
  Check,
  CheckCircle2,
  Camera,
  Upload,
  Image,
  X,
  Award
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { API_BASE_URL } from '@/config/api';
import { CertificateService } from '@/services/achievementService';
import { toast } from 'sonner';
import { CheckoutModal } from './CheckoutModal';
import { ResumeAtsPanel } from './ResumeAtsPanel';
import { normalizeCertifications, dedupeCertifications, normalizeCertificationLink, type CertificationItem } from '@/services/certifications';
import { 
  RESUME_TEMPLATES_CONFIG, 
  ResumeTemplateRenderer 
} from './resume-templates/ResumeTemplates';
import type { 
  TemplateId, 
  ResumeData, 
  ExperienceItem, 
  EducationItem, 
  ProjectItem 
} from './resume-templates/ResumeTemplates';

export interface ResumeBuilderProps {
  mode?: 'edit' | 'preview';
}

export const ResumeBuilder: React.FC<ResumeBuilderProps> = ({ mode = 'edit' }) => {
  const { user, userProfile } = useAuth();
  const userId = userProfile?.uid || user?.uid || '';

  const getStorageKey = (key: string) => {
    return userId ? `shaivika_resume_${userId}_${key}` : `shaivika_resume_${key}`;
  };

  const [fullName, setFullName] = useState(() =>
    (userProfile as any)?.fullName || userProfile?.name || user?.displayName || (user?.email ? user.email.split('@')[0] : '')
  );

  const [email, setEmail] = useState(() =>
    userProfile?.email || user?.email || ''
  );

  const [phone, setPhone] = useState(() => userProfile?.phone || '');
  const [location, setLocation] = useState(() => (userProfile as any)?.location || ''); // never invent a location
  const [jobTitle, setJobTitle] = useState(() => userProfile?.headline || '');
  const [website, setWebsite] = useState('');
  const [github, setGithub] = useState(() =>
    (userProfile as any)?.githubUrl ||
    (userProfile?.githubUsername ? `https://github.com/${userProfile.githubUsername}` : '')
  );
  const [linkedin, setLinkedin] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string>(() => {
    return (
      userProfile?.photoURL ||
      user?.photoURL ||
      ''
    );
  });
  const [showPhoto, setShowPhoto] = useState<boolean>(true);
  const [templateFilter, setTemplateFilter] = useState<'all' | 'photo' | 'ats'>('all');
  const [summary, setSummary] = useState('');

  const [skills, setSkills] = useState<string[]>([]);

  const [newSkill, setNewSkill] = useState('');

  const [experience, setExperience] = useState<ExperienceItem[]>([]);

  const [education, setEducation] = useState<EducationItem[]>([]);

  const [projects, setProjects] = useState<ProjectItem[]>([]);

  const [certifications, setCertifications] = useState<CertificationItem[]>([]);
  const [template, setTemplate] = useState<TemplateId>('overleaf_classic');

  const [newRole, setNewRole] = useState({ role: '', company: '', duration: '', desc: '' });
  const [newEd, setNewEd] = useState({ degree: '', school: '', duration: '' });
  const [newProj, setNewProj] = useState({ name: '', tech: '', link: '', desc: '' });
  const [newCert, setNewCert] = useState({ name: '', issuer: '', date: '', credentialId: '', link: '' });
  const [isSaving, setIsSaving] = useState(false);
  const [isImportingResume, setIsImportingResume] = useState(false);
  const [importedResumeName, setImportedResumeName] = useState('');
  const [importedResumeSummary, setImportedResumeSummary] = useState('');
  const resumeFileRef = useRef<HTMLInputElement>(null);
  const [showVipModal, setShowVipModal] = useState(false);
  const [isVipUnlocked] = useState<boolean>(() =>
    localStorage.getItem('shaivika_vip_unlocked') === 'true' || userProfile?.role === 'admin'
  );

  // Load from user-scoped storage and cloud backend for the active user
  useEffect(() => {
    if (!userId) return;

    // 1. Initial hydration from user-scoped local storage
    const scopedName = localStorage.getItem(getStorageKey('fullname'));
    setFullName(scopedName || (userProfile as any)?.fullName || userProfile?.name || user?.displayName || (user?.email ? user.email.split('@')[0] : ''));

    const scopedEmail = localStorage.getItem(getStorageKey('email'));
    setEmail(scopedEmail || userProfile?.email || user?.email || '');

    const scopedPhone = localStorage.getItem(getStorageKey('phone'));
    if (scopedPhone) setPhone(scopedPhone);
    else if (userProfile?.phone) setPhone(userProfile.phone);

    const scopedLoc = localStorage.getItem(getStorageKey('location'));
    if (scopedLoc) setLocation(scopedLoc);
    else if ((userProfile as any)?.location) setLocation((userProfile as any).location);

    const scopedTitle = localStorage.getItem(getStorageKey('title'));
    if (scopedTitle) setJobTitle(scopedTitle);
    else if (userProfile?.headline) setJobTitle(userProfile.headline);

    const scopedWebsite = localStorage.getItem(getStorageKey('website'));
    if (scopedWebsite) setWebsite(scopedWebsite);
    else if ((userProfile as any)?.portfolio) setWebsite((userProfile as any).portfolio);

    const scopedGithub = localStorage.getItem(getStorageKey('github'));
    if (scopedGithub) setGithub(scopedGithub);
    else if ((userProfile as any)?.githubUrl) setGithub((userProfile as any).githubUrl);
    else if (userProfile?.githubUsername) setGithub(`https://github.com/${userProfile.githubUsername}`);
    // Never guess a GitHub URL from the email prefix — invented links
    // inflate the ATS score with a profile that may not be the student's.

    const scopedLinkedin = localStorage.getItem(getStorageKey('linkedin'));
    if (scopedLinkedin) setLinkedin(scopedLinkedin);
    else if ((userProfile as any)?.linkedinUrl) setLinkedin((userProfile as any).linkedinUrl);
    else if ((userProfile as any)?.linkedin) setLinkedin((userProfile as any).linkedin);

    const scopedSummary = localStorage.getItem(getStorageKey('summary'));
    if (scopedSummary) setSummary(scopedSummary);
    else if ((userProfile as any)?.bio) setSummary((userProfile as any).bio);

    const scopedSkills = localStorage.getItem(getStorageKey('skills'));
    if (scopedSkills) {
      try { setSkills(JSON.parse(scopedSkills)); } catch {}
    } else {
      // Real profile skills/frameworks only — never invented defaults.
      const profileSkills = [
        ...(((userProfile as any)?.skills as any[]) || []),
        ...(((userProfile as any)?.frameworks as any[]) || []),
      ].filter((x: any) => typeof x === 'string' && x.trim());
      if (profileSkills.length > 0) setSkills(Array.from(new Set(profileSkills)));
    }

    const scopedExp = localStorage.getItem(getStorageKey('experience'));
    if (scopedExp) {
      try { setExperience(JSON.parse(scopedExp)); } catch {}
    }

    const scopedEd = localStorage.getItem(getStorageKey('education'));
    let draftEd: any[] = [];
    if (scopedEd) {
      try { draftEd = JSON.parse(scopedEd); } catch {}
    }
    if (Array.isArray(draftEd) && draftEd.length > 0) setEducation(draftEd);
    else if ((userProfile as any)?.college || (userProfile as any)?.branch) {
      setEducation([{
        degree: (userProfile as any).branch || '',
        school: (userProfile as any).college || '',
        duration: [(userProfile as any).year, (userProfile as any).semester].filter(Boolean).join(' '),
      }]);
    }

    const scopedProj = localStorage.getItem(getStorageKey('projects'));
    if (scopedProj) {
      try { setProjects(JSON.parse(scopedProj)); } catch {}
    }

    const scopedCert = localStorage.getItem(getStorageKey('certifications'));
    if (scopedCert) {
      try { setCertifications(normalizeCertifications(JSON.parse(scopedCert))); } catch {}
    }

    const scopedTpl = localStorage.getItem(getStorageKey('template')) as TemplateId;
    if (scopedTpl && RESUME_TEMPLATES_CONFIG.some(t => t.id === scopedTpl)) {
      setTemplate(scopedTpl);
    }

    const scopedPhoto = localStorage.getItem(getStorageKey('photo'));
    if (scopedPhoto) setPhotoUrl(scopedPhoto);

    const scopedShowPhoto = localStorage.getItem(getStorageKey('show_photo'));
    if (scopedShowPhoto !== null) setShowPhoto(scopedShowPhoto === 'true');

    // 2. Authoritative backend resume fetch for this active user
    fetch(`${API_BASE_URL}/resume/me?studentId=${userId}`)
      .then(res => res.json())
      .then(json => {
        if (json.success && json.data) {
          const d = json.data;
          if (d.fullName) setFullName(d.fullName);
          if (d.email) setEmail(d.email);
          if (d.phone) setPhone(d.phone);
          if (d.location) setLocation(d.location);
          if (d.title) setJobTitle(d.title);
          if (d.website) setWebsite(d.website);
          if (d.github) setGithub(d.github);
          if (d.linkedin) setLinkedin(d.linkedin);
          if (d.summary) setSummary(d.summary);
          if (d.photoUrl) setPhotoUrl(d.photoUrl);
          if (typeof d.showPhoto === 'boolean') setShowPhoto(d.showPhoto);
          if (Array.isArray(d.skills) && d.skills.length > 0) setSkills(d.skills);
          if (Array.isArray(d.experience) && d.experience.length > 0) setExperience(d.experience);
          if (Array.isArray(d.education) && d.education.length > 0) setEducation(d.education);
          if (Array.isArray(d.projects) && d.projects.length > 0) setProjects(d.projects);
          if (Array.isArray(d.certifications) && d.certifications.length > 0) setCertifications(normalizeCertifications(d.certifications));
          if (d.template && RESUME_TEMPLATES_CONFIG.some(t => t.id === d.template)) {
            setTemplate(d.template as TemplateId);
          }
        }
      })
      .catch(() => {});
  }, [userId, userProfile, user?.email, user?.displayName]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image size must be less than 5MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setPhotoUrl(result);
        localStorage.setItem(getStorageKey('photo'), result);
        toast.success('Resume portrait photo uploaded!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setIsSaving(true);
    // 1. User-scoped LocalStorage
    localStorage.setItem(getStorageKey('fullname'), fullName);
    localStorage.setItem(getStorageKey('email'), email);
    localStorage.setItem(getStorageKey('phone'), phone);
    localStorage.setItem(getStorageKey('location'), location);
    localStorage.setItem(getStorageKey('title'), jobTitle);
    localStorage.setItem(getStorageKey('website'), website);
    localStorage.setItem(getStorageKey('github'), github);
    localStorage.setItem(getStorageKey('linkedin'), linkedin);
    localStorage.setItem(getStorageKey('summary'), summary);
    localStorage.setItem(getStorageKey('skills'), JSON.stringify(skills));
    localStorage.setItem(getStorageKey('experience'), JSON.stringify(experience));
    localStorage.setItem(getStorageKey('education'), JSON.stringify(education));
    localStorage.setItem(getStorageKey('projects'), JSON.stringify(projects));
    localStorage.setItem(getStorageKey('certifications'), JSON.stringify(certifications));
    localStorage.setItem(getStorageKey('template'), template);
    localStorage.setItem(getStorageKey('photo'), photoUrl);
    localStorage.setItem(getStorageKey('show_photo'), String(showPhoto));

    // 2. Database API
    try {
      let token: string | null = null;
      if (user) {
        try {
          token = await user.getIdToken();
        } catch {}
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      await fetch(`${API_BASE_URL}/resume/me`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          studentId: userId,
          fullName,
          email,
          phone,
          location,
          title: jobTitle,
          website,
          github,
          linkedin,
          summary,
          skills,
          experience,
          education,
          projects,
          certifications,
          template,
          photoUrl,
          showPhoto,
        }),
      });

      toast.success('💾 Resume draft saved to cloud database & local workspace!');
    } catch {
      toast.success('💾 Resume saved locally.');
    } finally {
      setIsSaving(false);
    }
  };


  // Add / upload an existing resume (PDF) -> parse in browser -> autofill
  // every builder field so ATS score + ML job roles update immediately.
  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsImportingResume(true);
    try {
      const { importResumeFile, importedCounts } = await import('@/services/resumeImport');
      const r = await importResumeFile(file);
      if (r.fullName) { setFullName(r.fullName); localStorage.setItem(getStorageKey('fullname'), r.fullName); }
      if (r.jobTitle) { setJobTitle(r.jobTitle); localStorage.setItem(getStorageKey('title'), r.jobTitle); }
      if (r.email) { setEmail(r.email); localStorage.setItem(getStorageKey('email'), r.email); }
      if (r.phone) { setPhone(r.phone); localStorage.setItem(getStorageKey('phone'), r.phone); }
      if (r.location) { setLocation(r.location); localStorage.setItem(getStorageKey('location'), r.location); }
      if (r.website) { setWebsite(r.website); localStorage.setItem(getStorageKey('website'), r.website); }
      if (r.github) { setGithub(r.github); localStorage.setItem(getStorageKey('github'), r.github); }
      if (r.linkedin) { setLinkedin(r.linkedin); localStorage.setItem(getStorageKey('linkedin'), r.linkedin); }
      if (r.summary) { setSummary(r.summary); localStorage.setItem(getStorageKey('summary'), r.summary); }
      if (r.skills.length) { setSkills(r.skills); localStorage.setItem(getStorageKey('skills'), JSON.stringify(r.skills)); }
      if (r.experience.length) { setExperience(r.experience); localStorage.setItem(getStorageKey('experience'), JSON.stringify(r.experience)); }
      if (r.education.length) { setEducation(r.education); localStorage.setItem(getStorageKey('education'), JSON.stringify(r.education)); }
      if (r.projects.length) { setProjects(r.projects); localStorage.setItem(getStorageKey('projects'), JSON.stringify(r.projects)); }
      if (r.certifications.length) { const mergedCerts = dedupeCertifications([...certifications, ...r.certifications]); setCertifications(mergedCerts); localStorage.setItem(getStorageKey('certifications'), JSON.stringify(mergedCerts)); }
      setImportedResumeName(file.name);
      setImportedResumeSummary(importedCounts(r));
      toast.success(`Resume added: ${importedCounts(r)}. ATS score and job roles updated below.`);
    } catch (err: any) {
      toast.error(err?.message || 'Could not read this resume file. Please upload a text PDF.');
    } finally {
      setIsImportingResume(false);
    }
  };

  const handleAutoImport = () => {
    const certService = new CertificateService();
    const realCerts = certService.getCertificates(userId);
    let imported = 0;
    
    if (realCerts.length > 0) {
      const importedCerts: CertificationItem[] = realCerts.map(c => ({
        name: c.courseTitle,
        issuer: 'KaizenQ LMS',
        credentialId: c.verificationId,
        verified: true,
      }));
      const mergedCerts = dedupeCertifications([...certifications, ...importedCerts]);
      setCertifications(mergedCerts);
      imported += importedCerts.length;
      localStorage.setItem(getStorageKey('certifications'), JSON.stringify(mergedCerts));
    }

    // Pull skills from portfolio if available
    try {
      const pSkillsRaw = localStorage.getItem(`shaivika_portfolio_${userId}_skills`) || localStorage.getItem('shaivika_portfolio_skills');
      if (pSkillsRaw) {
        const pSkills = JSON.parse(pSkillsRaw);
        if (Array.isArray(pSkills) && pSkills.length > 0) {
          const mergedSkills = Array.from(new Set([...skills, ...pSkills]));
          setSkills(mergedSkills);
          imported += pSkills.length;
          localStorage.setItem(getStorageKey('skills'), JSON.stringify(mergedSkills));
        }
      }
    } catch {}

    if (imported > 0) toast.success('Auto-imported your verified certificates & skills into the resume.');
    else toast.info('Nothing to auto-import yet. Add your skills and projects in Resume Settings.');
  };

  const handleAddSkill = () => {
    if (newSkill.trim() && !skills.includes(newSkill.trim())) {
      const updated = [...skills, newSkill.trim()];
      setSkills(updated);
      setNewSkill('');
      localStorage.setItem(getStorageKey('skills'), JSON.stringify(updated));
    }
  };

  const handleRemoveSkill = (index: number) => {
    const updated = skills.filter((_, i) => i !== index);
    setSkills(updated);
    localStorage.setItem(getStorageKey('skills'), JSON.stringify(updated));
  };

  const handleAddExperience = () => {
    if (newRole.role && newRole.company) {
      const updated = [...experience, newRole];
      setExperience(updated);
      setNewRole({ role: '', company: '', duration: '', desc: '' });
      localStorage.setItem(getStorageKey('experience'), JSON.stringify(updated));
    }
  };

  const handleRemoveExperience = (index: number) => {
    const updated = experience.filter((_, i) => i !== index);
    setExperience(updated);
    localStorage.setItem(getStorageKey('experience'), JSON.stringify(updated));
  };

  const handleAddEducation = () => {
    if (newEd.degree && newEd.school) {
      const updated = [...education, newEd];
      setEducation(updated);
      setNewEd({ degree: '', school: '', duration: '' });
      localStorage.setItem(getStorageKey('education'), JSON.stringify(updated));
    }
  };

  const handleRemoveEducation = (index: number) => {
    const updated = education.filter((_, i) => i !== index);
    setEducation(updated);
    localStorage.setItem(getStorageKey('education'), JSON.stringify(updated));
  };

  const handleAddProject = () => {
    if (newProj.name) {
      const updated = [...projects, newProj];
      setProjects(updated);
      setNewProj({ name: '', tech: '', link: '', desc: '' });
      localStorage.setItem(getStorageKey('projects'), JSON.stringify(updated));
    }
  };

  const handleRemoveProject = (index: number) => {
    const updated = projects.filter((_, i) => i !== index);
    setProjects(updated);
    localStorage.setItem(getStorageKey('projects'), JSON.stringify(updated));
  };

  const persistCertifications = (updated: CertificationItem[]) => {
    setCertifications(updated);
    localStorage.setItem(getStorageKey('certifications'), JSON.stringify(updated));
  };

  const handleAddCertification = () => {
    if (!newCert.name.trim()) {
      toast.error('Add the certification name first. Issuer, date, credential ID and link are optional.');
      return;
    }
    const item: CertificationItem = {
      name: newCert.name.trim(),
      ...(newCert.issuer.trim() ? { issuer: newCert.issuer.trim() } : {}),
      ...(newCert.date.trim() ? { date: newCert.date.trim() } : {}),
      ...(newCert.credentialId.trim() ? { credentialId: newCert.credentialId.trim() } : {}),
      ...(newCert.link.trim() ? { link: normalizeCertificationLink(newCert.link) } : {}),
    };
    persistCertifications(dedupeCertifications([...certifications, item]));
    setNewCert({ name: '', issuer: '', date: '', credentialId: '', link: '' });
    toast.success('Certification added. It now shows in preview, PDF export and ATS evidence.');
  };

  const handleUpdateCertification = (index: number, field: keyof CertificationItem, value: string) => {
    const updated = certifications.map((c, i) =>
      i === index ? { ...c, [field]: field === 'link' ? normalizeCertificationLink(value) : value } : c,
    );
    persistCertifications(updated);
  };

  const handleRemoveCertification = (index: number) => {
    persistCertifications(certifications.filter((_, i) => i !== index));
  };

  const handleSelectTemplate = (id: TemplateId) => {
    setTemplate(id);
    localStorage.setItem(getStorageKey('template'), id);
    toast.success(`Applied template: ${RESUME_TEMPLATES_CONFIG.find(t => t.id === id)?.name}`);
  };

  const handlePrint = () => {
    window.print();
  };

  const resumeData: ResumeData = {
    fullName,
    jobTitle,
    email,
    phone,
    location,
    website,
    github,
    linkedin,
    summary,
    skills,
    experience,
    education,
    projects,
    certifications,
    photoUrl,
    showPhoto,
  };

  return (
    <div className="space-y-8 font-sans text-slate-800 dark:text-zinc-100 animate-in fade-in duration-300">
      {/* Print styles injected directly for clean document export */}
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #shaivika-printable-resume, #shaivika-printable-resume * {
            visibility: visible;
          }
          #shaivika-printable-resume {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            padding: 0 !important;
            margin: 0 !important;
            background: white !important;
            color: black !important;
            border: none !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Top Banner Header */}
      <div className="no-print p-6 rounded-3xl border border-sky-100 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <FileText className="w-6 h-6 text-indigo-500" />
            <span>{mode === 'preview' ? 'Your Resume Preview' : 'Interactive Resume Builder'}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
            {mode === 'preview'
              ? 'View and download your resume as PDF. To edit details, open Resume Settings.'
              : 'Build and export print-perfect ATS & LaTeX developer resumes with Shaivika verified credentials.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {mode === 'edit' ? (
            <>
              <button
                onClick={handleAutoImport}
                className="px-3.5 py-2 text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl flex items-center gap-1.5 transition-all cursor-pointer hover:bg-amber-100"
                title="Auto-import verified certificates and skills"
              >
                <Wand2 className="w-4 h-4 text-amber-500" />
                <span>Auto-Import Credentials</span>
              </button>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="px-4 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl flex items-center gap-2 transition-all cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save Draft'}</span>
              </button>
            </>
          ) : (
            <Link
              to="/settings?section=resume"
              className="px-4 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 rounded-xl flex items-center gap-2 transition-all"
            >
              <span>Edit in Settings</span>
            </Link>
          )}
          <button
            onClick={handlePrint}
            className="px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl flex items-center gap-2 shadow-xs hover:shadow-md transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print / PDF Export</span>
          </button>
        </div>
      </div>

      {skills.length === 0 && projects.length === 0 && experience.length === 0 && (
        <div className="no-print p-4 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 space-y-2">
          <p className="font-bold">Your resume is empty, so the ATS score is low and no job roles can match yet.</p>
          <p>Add your real skills, projects and experience in Resume Settings — the score and ML job-role matching update automatically from what you add. Nothing is invented for you.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={() => resumeFileRef.current?.click()} className="px-3.5 py-2 text-xs font-bold bg-indigo-600 text-white border border-indigo-600 rounded-xl cursor-pointer">
              Upload Resume (PDF)
            </button>
            <button type="button" onClick={handleAutoImport} className="px-3.5 py-2 text-xs font-bold bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 rounded-xl cursor-pointer">
              Auto-Import My Certificates &amp; Skills
            </button>
            <Link to="/settings?section=resume" className="px-3.5 py-2 text-xs font-bold bg-white dark:bg-zinc-800 border border-amber-300 dark:border-amber-700 rounded-xl">
              Add Skills &amp; Projects
            </Link>
            <Link to="/profile" className="px-3.5 py-2 text-xs font-bold bg-white dark:bg-zinc-800 border border-amber-300 dark:border-amber-700 rounded-xl">
              Complete Profile
            </Link>
          </div>
        </div>
      )}


      {/* Add / upload existing resume — fills ATS Checker automatically */}
      <div className="no-print p-5 rounded-3xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-zinc-900 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Upload className="w-4 h-4 text-indigo-500" /> Add Your Resume
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-1">
              Already have a resume? Upload the PDF — we read it in your browser and fill your
              skills, projects, experience and education automatically. Your ATS score and
              ML job-role matching update instantly below. Nothing is uploaded to a server.
            </p>
          </div>
          <button
            type="button"
            onClick={() => resumeFileRef.current?.click()}
            disabled={isImportingResume}
            className="shrink-0 px-5 py-3 text-sm font-black bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-2xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{isImportingResume ? 'Reading resume...' : 'Upload Resume (PDF)'}</span>
          </button>
          <input
            ref={resumeFileRef}
            type="file"
            accept=".pdf,.txt,.md,application/pdf"
            className="hidden"
            aria-label="Upload resume PDF"
            onChange={handleResumeUpload}
          />
        </div>
        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
          Steps: 1) Tap <strong>Upload Resume (PDF)</strong> &nbsp;2) Choose your resume file (max 5 MB)
          &nbsp;3) Check the filled details and ATS score below, then tap <strong>Save Draft</strong>.
          Word (.docx) files: first save/export as PDF, then upload.
        </p>
        {importedResumeName && (
          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            Added: {importedResumeName}{importedResumeSummary ? ` — ${importedResumeSummary}` : ''}
          </p>
        )}
      </div>

      <ResumeAtsPanel resume={resumeData} />

      {/* Visual Template Switcher Bar */}
      {mode === 'edit' && (
      <div className="no-print p-5 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="w-4 h-4 text-indigo-500" />
            <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Choose Resume Layout & Style
            </span>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setTemplateFilter('all')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                templateFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({RESUME_TEMPLATES_CONFIG.length})
            </button>
            <button
              type="button"
              onClick={() => setTemplateFilter('photo')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                templateFilter === 'photo'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              📷 Photo-Ready (2)
            </button>
            <button
              type="button"
              onClick={() => setTemplateFilter('ats')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                templateFilter === 'ats'
                  ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              ⚡ Pure ATS No-Photo (3)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {RESUME_TEMPLATES_CONFIG
            .filter((t) => {
              if (templateFilter === 'photo') return t.hasPhoto;
              if (templateFilter === 'ats') return !t.hasPhoto && t.badge.includes('ATS');
              return true;
            })
            .map((t) => {
              const isSelected = template === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => handleSelectTemplate(t.id)}
                  className={`relative p-3 text-left rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                    isSelected
                      ? 'border-indigo-600 dark:border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40 shadow-sm ring-2 ring-indigo-500/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[9px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                        {t.badge}
                      </span>
                      {isSelected && (
                        <span className="w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                      {t.name}
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1.5 leading-snug">
                    {t.tagline}
                  </div>
                </button>
              );
            })}
        </div>
      </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Form Editor (5 cols on lg, only in edit mode) */}
        {mode === 'edit' && (
        <div className="no-print lg:col-span-5 space-y-6">
          {/* Contact Details Editor */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <span>Personal & Contact Info</span>
            </h3>

            {/* Candidate Photo Headshot Uploader */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Profile Photo Headshot</span>
                </span>
                <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPhoto}
                    onChange={(e) => setShowPhoto(e.target.checked)}
                    className="w-3.5 h-3.5 rounded-sm accent-indigo-600 cursor-pointer"
                  />
                  <span>Show in Photo Templates</span>
                </label>
              </div>

              <div className="flex items-center gap-4">
                <div className="relative w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                  {photoUrl ? (
                    <img loading="lazy" decoding="async" src={photoUrl} alt={fullName} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xl font-black text-indigo-400">
                      {(fullName || 'H').charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                    </label>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoUrl('');
                          localStorage.removeItem(getStorageKey('photo'));
                          toast.info('Removed photo headshot.');
                        }}
                        className="px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                    Rendered in <strong>Canva Modern Photo</strong> and <strong>Executive Headshot</strong>. Pure ATS templates automatically exclude photos for 100% automated parsing.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Job / Target Title</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Phone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">Location</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">GitHub URL</label>
                <input
                  type="text"
                  value={github}
                  onChange={(e) => setGithub(e.target.value)}
                  placeholder="https://github.com/username"
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase block mb-1">LinkedIn URL</label>
                <input
                  type="text"
                  value={linkedin}
                  onChange={(e) => setLinkedin(e.target.value)}
                  placeholder="https://linkedin.com/in/username"
                  className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
            </div>
          </div>

          {/* Summary Section */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-500" />
              <span>Professional Summary</span>
            </h3>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full h-24 p-3.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none transition-all resize-none font-medium leading-relaxed text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              placeholder="Tell recruiters about your core competencies..."
            />
          </div>

          {/* Core Technical Skills */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
              Skills Checklist
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddSkill()}
                placeholder="Add new skill (e.g. Docker)..."
                className="flex-1 p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                onClick={handleAddSkill}
                className="px-3 py-2.5 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-bold cursor-pointer hover:bg-indigo-100"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {skills.map((skill, index) => (
                <span
                  key={index}
                  className="px-2.5 py-1 text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <span>{skill}</span>
                  <button onClick={() => handleRemoveSkill(index)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Work Experience */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-emerald-500" />
              <span>Professional Experience</span>
            </h3>

            {/* List of existing experience */}
            {experience.length > 0 && (
              <div className="space-y-2">
                {experience.map((exp, i) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between items-start gap-2">
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{exp.role}</div>
                      <div className="text-[11px] text-slate-500">{exp.company} • {exp.duration}</div>
                    </div>
                    <button onClick={() => handleRemoveExperience(i)} className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
              <input
                type="text"
                placeholder="Role Title (e.g. Systems Engineer)"
                value={newRole.role}
                onChange={(e) => setNewRole({ ...newRole, role: e.target.value })}
                className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Company"
                  value={newRole.company}
                  onChange={(e) => setNewRole({ ...newRole, company: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <input
                  type="text"
                  placeholder="Duration (e.g. 2025 - Present)"
                  value={newRole.duration}
                  onChange={(e) => setNewRole({ ...newRole, duration: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
              <textarea
                placeholder="Key accomplishments (use new lines for bullet points)..."
                value={newRole.desc}
                onChange={(e) => setNewRole({ ...newRole, desc: e.target.value })}
                className="w-full h-16 p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl resize-none focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                onClick={handleAddExperience}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Position</span>
              </button>
            </div>
          </div>

          {/* Featured Projects */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-purple-500" />
              <span>Key Projects & Portfolio</span>
            </h3>

            {projects.length > 0 && (
              <div className="space-y-2">
                {projects.map((proj, i) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between items-start gap-2">
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{proj.name}</div>
                      <div className="text-[11px] text-slate-500">{proj.tech}</div>
                    </div>
                    <button onClick={() => handleRemoveProject(i)} className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
              <input
                type="text"
                placeholder="Project Name (e.g. Distributed Cache Engine)"
                value={newProj.name}
                onChange={(e) => setNewProj({ ...newProj, name: e.target.value })}
                className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Tech Stack (e.g. Go, Redis, Docker)"
                  value={newProj.tech}
                  onChange={(e) => setNewProj({ ...newProj, tech: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <input
                  type="text"
                  placeholder="Project / Repo Link"
                  value={newProj.link}
                  onChange={(e) => setNewProj({ ...newProj, link: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
              <textarea
                placeholder="Brief project description and achievements..."
                value={newProj.desc}
                onChange={(e) => setNewProj({ ...newProj, desc: e.target.value })}
                className="w-full h-16 p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl resize-none focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                onClick={handleAddProject}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Project</span>
              </button>
            </div>
          </div>

          {/* Education timeline */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-cyan-500" />
              <span>Academic Education</span>
            </h3>

            {education.length > 0 && (
              <div className="space-y-2">
                {education.map((ed, i) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 flex justify-between items-start gap-2">
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">{ed.degree}</div>
                      <div className="text-[11px] text-slate-500">{ed.school} • {ed.duration}</div>
                    </div>
                    <button onClick={() => handleRemoveEducation(i)} className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
              <input
                type="text"
                placeholder="Degree Course (e.g. B.Tech Computer Science)"
                value={newEd.degree}
                onChange={(e) => setNewEd({ ...newEd, degree: e.target.value })}
                className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="School / University"
                  value={newEd.school}
                  onChange={(e) => setNewEd({ ...newEd, school: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <input
                  type="text"
                  placeholder="Duration (e.g. 2023 - 2027)"
                  value={newEd.duration}
                  onChange={(e) => setNewEd({ ...newEd, duration: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
              <button
                onClick={handleAddEducation}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Education Entry</span>
              </button>
            </div>
          </div>
          {/* Certifications & Accreditation — user add / edit / remove */}
          <div className="p-6 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-500" />
              <span>Certifications &amp; Accreditation</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Add your own certificates here. Name is required; issuer, date, credential ID and link are optional.
              They show in the live preview, Print / PDF export and ATS evidence.
            </p>

            {certifications.length > 0 && (
              <div className="space-y-3">
                {certifications.map((cert, i) => (
                  <div key={i} className="p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex justify-between items-start gap-2">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {cert.name}
                        {cert.verified && (
                          <span className="ml-2 text-[9px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">KaizenQ Verified</span>
                        )}
                      </div>
                      <button type="button" aria-label={`Remove ${cert.name}`} onClick={() => handleRemoveCertification(i)} className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input type="text" aria-label="Certification name" placeholder="Certification name *" value={cert.name}
                        onChange={(e) => handleUpdateCertification(i, 'name', e.target.value)}
                        className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
                      <input type="text" aria-label="Issuer" placeholder="Issuer (e.g. Google, Microsoft)" value={cert.issuer || ''}
                        onChange={(e) => handleUpdateCertification(i, 'issuer', e.target.value)}
                        className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
                      <input type="text" aria-label="Date" placeholder="Date (e.g. Dec 2026)" value={cert.date || ''}
                        onChange={(e) => handleUpdateCertification(i, 'date', e.target.value)}
                        className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
                      <input type="text" aria-label="Credential ID" placeholder="Credential ID (optional)" value={cert.credentialId || ''}
                        onChange={(e) => handleUpdateCertification(i, 'credentialId', e.target.value)}
                        className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
                      <input type="text" aria-label="Credential link" placeholder="Credential link (optional)" value={cert.link || ''}
                        onChange={(e) => handleUpdateCertification(i, 'link', e.target.value)}
                        className="sm:col-span-2 p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800">
              <input type="text" aria-label="New certification name" placeholder="Certification name * (e.g. Google Data Analytics)"
                value={newCert.name} onChange={(e) => setNewCert({ ...newCert, name: e.target.value })}
                className="w-full p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="text" aria-label="New certification issuer" placeholder="Issuer (e.g. Coursera / Google)"
                  value={newCert.issuer} onChange={(e) => setNewCert({ ...newCert, issuer: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400" />
                <input type="text" aria-label="New certification date" placeholder="Date (e.g. Dec 2026)"
                  value={newCert.date} onChange={(e) => setNewCert({ ...newCert, date: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400" />
                <input type="text" aria-label="New credential ID" placeholder="Credential ID (optional)"
                  value={newCert.credentialId} onChange={(e) => setNewCert({ ...newCert, credentialId: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400" />
                <input type="text" aria-label="New credential link" placeholder="Credential link (optional)"
                  value={newCert.link} onChange={(e) => setNewCert({ ...newCert, link: e.target.value })}
                  className="p-2.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400" />
              </div>
              <button type="button" onClick={handleAddCertification}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Add Certification</span>
              </button>
            </div>
          </div>
        </div>
        )}

        {/* Right Column: Live Printable Preview (7 cols on lg) */}
        <div className={mode === 'preview' ? 'lg:col-span-12 max-w-4xl mx-auto w-full' : 'lg:col-span-7 sticky top-6'}>
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Live Printable Preview ({RESUME_TEMPLATES_CONFIG.find(t => t.id === template)?.name})
            </span>
            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              <span>A4 / Letter Print Ready</span>
            </span>
          </div>

          <div 
            id="shaivika-printable-resume" 
            className="rounded-3xl border border-slate-200 dark:border-zinc-800 bg-white shadow-2xl overflow-hidden min-h-[750px]"
          >
            <ResumeTemplateRenderer templateId={template} data={resumeData} />
          </div>
        </div>
      </div>

      <CheckoutModal
        isOpen={showVipModal}
        onClose={() => setShowVipModal(false)}
        courses={[{ id: 'vip_pass_3m', title: 'VIP 3-Month All-Access Pro Pass' }]}
        totalPrice={1299}
      />
    </div>
  );
};
