import { apiClient, type ApiResponse } from './apiClient';
import { collection, doc, getDoc, getDocs, limit as fsLimit, onSnapshot, query, setDoc, deleteDoc, updateDoc, where } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, firebaseAuth } from '@/lib/firebase';
import { DEFAULT_CAREER_OPENINGS } from './careersService';
import { firebaseStorage } from '@/lib/firebaseStorage';
import { adminWriteError, assertFirestoreReady, backupAdminRecord } from './adminDataSync';

const LOCAL_STORAGE_OPPORTUNITIES_KEY = 'kaizenq_custom_opportunities';
const LOCAL_STORAGE_DELETED_KEY = 'kaizenq_deleted_opportunities';
const LOCAL_STORAGE_APPLICATIONS_KEY = 'kaizenq_internship_applications_v2';
const LOCAL_STORAGE_ENROLLMENTS_KEY = 'kaizenq_internship_enrollments_v2';
const LOCAL_STORAGE_CERTIFICATES_KEY = 'kaizenq_internship_certificates_v2';

export function getDeletedOpportunityIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_DELETED_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function markOpportunityAsDeletedLocally(ids: string | string[]) {
  try {
    const idList = Array.isArray(ids) ? ids : [ids];
    const currentDeleted = new Set(getDeletedOpportunityIds());
    idList.forEach((id) => {
      if (id) currentDeleted.add(id);
    });
    localStorage.setItem(LOCAL_STORAGE_DELETED_KEY, JSON.stringify(Array.from(currentDeleted)));

    const existing = getLocalCustomOpportunities().filter((e) => !currentDeleted.has(e.id));
    localStorage.setItem(LOCAL_STORAGE_OPPORTUNITIES_KEY, JSON.stringify(existing));
  } catch (err) {
    console.warn('LocalStorage delete tracking notice:', err);
  }
}

export function unmarkOpportunityAsDeletedLocally(id: string) {
  try {
    const currentDeleted = new Set(getDeletedOpportunityIds());
    currentDeleted.delete(id);
    localStorage.setItem(LOCAL_STORAGE_DELETED_KEY, JSON.stringify(Array.from(currentDeleted)));
  } catch (err) {
    console.warn('LocalStorage undelete tracking notice:', err);
  }
}

function getLocalCustomOpportunities(): Internship[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_OPPORTUNITIES_KEY);
    const deletedIds = new Set(getDeletedOpportunityIds());
    const list: Internship[] = raw ? JSON.parse(raw) : [];
    return list.filter((e) => !deletedIds.has(e.id) && e.status !== 'DELETED' && !(e as any).isDeleted);
  } catch {
    return [];
  }
}

function saveCustomOpportunityLocally(op: Internship) {
  try {
    unmarkOpportunityAsDeletedLocally(op.id);
    const existing = getLocalCustomOpportunities();
    const index = existing.findIndex((e) => e.id === op.id);
    if (index >= 0) {
      existing[index] = { ...existing[index], ...op };
    } else {
      existing.unshift(op);
    }
    localStorage.setItem(LOCAL_STORAGE_OPPORTUNITIES_KEY, JSON.stringify(existing));
  } catch (err) {
    console.warn('LocalStorage save notice:', err);
  }
}

function readLocalArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalArray<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {}
}

async function getCurrentAuthIdentity(): Promise<{ uid?: string; email?: string; name?: string }> {
  try {
    if (firebaseAuth?.currentUser) {
      const fbUser = firebaseAuth.currentUser;
      return {
        uid: fbUser.uid,
        email: (fbUser.email || '').toLowerCase(),
        name: fbUser.displayName || fbUser.email?.split('@')[0],
      };
    }
  } catch {}
  try {
    const raw = localStorage.getItem('shaivika_user');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        uid: parsed.uid || parsed.id,
        email: (parsed.email || '').toLowerCase(),
        name: parsed.fullName || parsed.name,
      };
    }
  } catch {}
  return {};
}

function toStringField(val: any): string {
  if (Array.isArray(val)) return val.join(', ');
  return typeof val === 'string' ? val : val != null ? String(val) : '';
}

function toStringArray(val: any): string[] {
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function mapDbToInternship(row: any): Internship {
  return {
    id: row.id || row.slug,
    title: row.title || 'Engineering Internship',
    slug: row.slug || row.id,
    domain: row.domain || 'Full Stack',
    department: row.department || row.domain || 'Engineering',
    employmentType: row.employment_type || row.employmentType || 'INTERNSHIP',
    experienceLevel: row.experience_level || row.experienceLevel || 'ENTRY_LEVEL',
    internshipType: row.internship_type || row.internshipType || (row.mode ? String(row.mode).toUpperCase() : 'REMOTE'),
    duration: row.duration || '8 Weeks',
    location: row.location || row.mode || 'Remote, India',
    openings: Number(row.openings ?? 10),
    deadline: row.deadline || undefined,
    stipendType: row.stipend_type || row.stipendType || 'PERFORMANCE_BASED',
    stipendAmount: row.stipend_amount || row.stipendAmount || row.stipend || 'Performance-Based + Certificate',
    eligibility: row.eligibility || 'Engineering / CS Students & Graduates',
    requiredSkills: toStringField(row.required_skills ?? row.requiredSkills ?? row.skills),
    preferredSkills: toStringField(row.preferred_skills ?? row.preferredSkills),
    description: row.description || '',
    curriculum: toStringField(row.curriculum),
    responsibilities: toStringField(row.responsibilities),
    learningOutcomes: toStringField(row.learning_outcomes ?? row.learningOutcomes),
    mentorName: row.mentor_name || row.mentorName || 'KaizenQ Engineering Mentor',
    mentorTitle: row.mentor_title || row.mentorTitle || 'Senior Principal Engineer',
    status: String(row.status || (row.active === false ? 'DRAFT' : 'PUBLISHED')).toUpperCase(),
    thumbnail: row.thumbnail || row.thumbnail_url || row.cover_image || row.coverImage || undefined,
    thumbnailPublicId: row.thumbnail_public_id || row.thumbnailPublicId || undefined,
    isFeatured: Boolean(row.is_featured ?? row.isFeatured ?? true),
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    updatedAt: row.updated_at || row.updatedAt || new Date().toISOString(),
  };
}

function mapInternshipToDb(item: Partial<Internship> & { id: string }): Record<string, any> {
  const skillsArr = toStringArray(item.requiredSkills);
  return {
    id: item.id,
    slug: item.slug || item.id,
    title: item.title || 'Untitled Program',
    company: 'KaizenQ',
    domain: item.domain || 'Full Stack',
    department: item.department || item.domain || 'Engineering',
    employment_type: item.employmentType || 'INTERNSHIP',
    internship_type: item.internshipType || 'REMOTE',
    mode: item.internshipType === 'ONSITE' ? 'Onsite' : item.internshipType === 'HYBRID' ? 'Hybrid' : 'Remote',
    duration: item.duration || '8 Weeks',
    location: item.location || 'Remote, India',
    openings: Number(item.openings ?? 10),
    stipend_type: item.stipendType || 'PERFORMANCE_BASED',
    stipend_amount: item.stipendAmount || '',
    stipend: item.stipendAmount || 'Performance-Based + Certificate',
    eligibility: item.eligibility || 'Engineering / CS Students & Graduates',
    required_skills: skillsArr,
    preferred_skills: toStringArray(item.preferredSkills),
    skills: skillsArr,
    description: item.description || '',
    curriculum: toStringArray(item.curriculum),
    responsibilities: toStringArray(item.responsibilities),
    learning_outcomes: toStringArray(item.learningOutcomes),
    status: String(item.status || 'PUBLISHED').toUpperCase(),
    thumbnail: item.thumbnail || '',
    thumbnail_public_id: item.thumbnailPublicId || '',
    is_featured: Boolean(item.isFeatured),
    active: ['PUBLISHED', 'OPEN'].includes(String(item.status || 'PUBLISHED').toUpperCase()),
    deadline: item.deadline || null,
    is_deleted: String(item.status || '').toUpperCase() === 'DELETED',
    created_at: item.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function mapDbToApplication(row: any): InternshipApplication {
  return {
    id: row.id,
    applicationId: row.id,
    referenceNumber: row.reference_number || row.referenceNumber || `KZN-${String(row.id || '').slice(-6).toUpperCase()}`,
    internshipId: row.internship_id || row.internshipId,
    internshipTitle: row.internship_title || row.internshipTitle || 'Internship Track',
    domain: row.domain || 'Full Stack',
    userId: row.user_id || row.userId,
    fullName: row.full_name || row.fullName || 'Student',
    email: row.student_email || row.email || '',
    phone: row.phone || '',
    college: row.college || '',
    degree: row.degree || '',
    branch: row.branch || '',
    graduationYear: row.graduation_year || row.graduationYear || '',
    currentYear: row.current_year || row.currentYear || '',
    skills: row.skills || '',
    resumeUrl: row.resume_url || row.resumeUrl,
    githubUrl: row.github_url || row.githubUrl,
    linkedinUrl: row.linkedin_url || row.linkedinUrl,
    portfolioUrl: row.portfolio_url || row.portfolioUrl,
    statementOfPurpose: row.statement || row.statementOfPurpose || row.cover_note,
    coverLetter: row.cover_note || row.coverLetter,
    status: row.status || 'UNDER_REVIEW',
    adminNotes: row.admin_notes || row.adminNotes,
    withdrawalReason: row.withdrawal_reason || row.withdrawalReason,
    withdrawnAt: row.withdrawn_at || row.withdrawnAt,
    interview: row.interview || undefined,
    appliedAt: row.applied_at || row.created_at || row.appliedAt || new Date().toISOString(),
  };
}

function buildDefaultTasksForInternship(title: string, domain: string): EnrollmentTaskSubmission[] {
  return [
    {
      taskId: `task_${Date.now()}_1`,
      weekNumber: 1,
      title: 'Week 1: Environment Setup & Architecture Proposal',
      description: `Initialize repository, set up clean project structure for ${title}, and document architecture decisions.`,
      deliverables: 'GitHub repo link + README architecture summary',
      maxScore: 100,
      submissionStatus: 'PENDING',
    },
    {
      taskId: `task_${Date.now()}_2`,
      weekNumber: 2,
      title: `Week 2: Core ${domain} Module Implementation`,
      description: `Build the primary feature workflow, database integration, and unit verification tests.`,
      deliverables: 'Working PR / commit history + demo screenshots or preview link',
      maxScore: 100,
      submissionStatus: 'PENDING',
    },
    {
      taskId: `task_${Date.now()}_3`,
      weekNumber: 3,
      title: 'Week 3: Production Polish & Final Capstone Review',
      description: 'Complete deployment, performance checks, and submit final capstone deliverable.',
      deliverables: 'Live Demo URL + GitHub repository',
      maxScore: 100,
      submissionStatus: 'PENDING',
    },
  ];
}

function mapDbToEnrollment(row: any): InternshipEnrollment {
  const tasks = Array.isArray(row.tasks) ? row.tasks : Array.isArray(row.taskSubmissions) ? row.taskSubmissions : [];
  return {
    id: row.id,
    internshipId: row.internship_id || row.internshipId,
    internshipTitle: row.internship_title || row.internshipTitle || 'Internship Cohort',
    domain: row.domain || 'Full Stack',
    userId: row.user_id || row.userId || '',
    studentEmail: row.student_email || row.studentEmail || '',
    status: row.status || 'ACTIVE',
    startDate: row.start_date || row.startDate || row.created_at || new Date().toISOString(),
    endDate: row.end_date || row.endDate,
    progressPercentage: Number(row.progress_percentage ?? row.progressPercentage ?? 0),
    mentorNotes: row.mentor_notes || row.mentorNotes,
    taskSubmissions: tasks,
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
  } as InternshipEnrollment;
}

async function syncInternshipsJsonBucket(list: Internship[]) {
  if (!firebaseStorage) return;
  try {
    const clean = list.filter((i) => i.status !== 'DELETED' && !(i as any).isDeleted);
    const payload = JSON.stringify(clean, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    await uploadBytes(ref(firebaseStorage, 'courses-json/internships.json'), blob, {
      contentType: 'application/json',
    });
  } catch {}
}

export interface Internship {
  id: string;
  title: string;
  slug: string;
  domain: string;
  department?: string;
  employmentType?: 'INTERNSHIP' | 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | string;
  experienceLevel?: 'ENTRY_LEVEL' | 'MID_LEVEL' | 'SENIOR' | string;
  internshipType: 'REMOTE' | 'HYBRID' | 'ONSITE' | string;
  duration: string;
  location: string;
  openings: number;
  deadline?: string;
  stipendType: 'UNPAID' | 'PERFORMANCE_BASED' | 'FIXED' | 'NOT_DISCLOSED' | string;
  stipendAmount?: string;
  eligibility: string;
  requiredSkills: string;
  preferredSkills?: string;
  description: string;
  curriculum?: string;
  responsibilities?: string;
  learningOutcomes?: string;
  mentorName?: string;
  mentorTitle?: string;
  status: 'OPEN' | 'PUBLISHED' | 'CLOSED' | 'DRAFT' | 'ARCHIVED' | string;
  thumbnail?: string;
  thumbnailPublicId?: string;
  isFeatured: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface BulkActionResult {
  action?: string;
  processedCount: number;
  processedIds?: string[];
  failedIds: string[];
  message?: string;
}

export interface InternshipTask {
  id: string;
  weekNumber: number;
  title: string;
  description: string;
  deliverables?: string;
  maxScore: number;
  displayOrder: number;
}

export interface InternshipDetail extends Internship {
  tasks: InternshipTask[];
}

export interface InternshipApplication {
  id: string;
  applicationId?: string;
  referenceNumber?: string;
  internshipId: string;
  internshipTitle: string;
  position?: string;
  domain: string;
  department?: string;
  workMode?: string;
  userId?: string;
  fullName: string;
  email: string;
  phone: string;
  college?: string;
  degree?: string;
  branch?: string;
  currentYear?: string;
  graduationYear?: number;
  skills?: string;
  resumeUrl?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  statementOfPurpose?: string;
  coverLetter?: string;
  status: 'New' | 'Under Review' | 'Shortlisted' | 'Interview Scheduled' | 'Selected' | 'Rejected' | 'SUBMITTED' | 'UNDER_REVIEW' | 'SHORTLISTED' | 'INTERVIEW_SCHEDULED' | 'INTERVIEW' | 'SELECTED' | 'REJECTED' | 'WITHDRAWN' | string;
  adminNotes?: string;
  withdrawalReason?: string;
  withdrawnAt?: string;
  interview?: {
    id: string;
    applicationId: string;
    scheduledAt: string;
    meetingLink?: string;
    interviewerName?: string;
    roundName?: string;
    feedback?: string;
    status: string;
  };
  appliedAt: string;
}

export interface SubmitApplicationPayload {
  internshipId: string;
  fullName: string;
  email: string;
  phone: string;
  college: string;
  degree: string;
  branch: string;
  currentYear: string;
  graduationYear: number;
  skills: string;
  resumeUrl?: string;
  githubUrl?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  statementOfPurpose?: string;
}

export interface EnrollmentTaskSubmission {
  taskId: string;
  weekNumber: number;
  title: string;
  description: string;
  deliverables?: string;
  maxScore: number;
  submissionId?: string;
  repoUrl?: string;
  liveDemoUrl?: string;
  notes?: string;
  score?: number;
  feedback?: string;
  submissionStatus: 'PENDING' | 'SUBMITTED' | 'GRADED' | string;
  submittedAt?: string;
}

export interface InternshipEnrollment {
  id: string;
  internshipId: string;
  internshipTitle: string;
  domain: string;
  userId: string;
  studentEmail?: string;
  status: 'ACTIVE' | 'COMPLETED' | 'DROPPED';
  startDate: string;
  endDate?: string;
  completionDate?: string;
  progressPercentage: number;
  mentorNotes?: string;
  taskSubmissions: EnrollmentTaskSubmission[];
  createdAt: string;
}

export interface InternshipCertificate {
  id: string;
  enrollmentId: string;
  userId: string;
  certificateNumber: string;
  studentName: string;
  internshipTitle: string;
  domain: string;
  duration: string;
  issueDate: string;
  verificationHash: string;
  verificationUrl: string;
  pdfUrl?: string;
  status: 'VALID' | 'REVOKED';
  createdAt: string;
}

export interface InternshipAnalytics {
  totalInternships: number;
  totalOpportunities?: number;
  openInternships: number;
  publishedOpportunities?: number;
  draftInternships?: number;
  archivedInternships?: number;
  totalApplications: number;
  newApplications?: number;
  underReview: number;
  shortlisted: number;
  interviewScheduled?: number;
  selected: number;
  rejected?: number;
  activeEnrollments: number;
  completedEnrollments: number;
  applicationsByDomain: Record<string, number>;
  applicationsByDepartment?: Record<string, number>;
  applicationsByOpportunity?: Record<string, number>;
}

async function getFirestoreDeletedInternshipIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!db) return ids;
  try {
    const snap = await getDocs(collection(db, 'deleted_internships'));
    snap.docs.forEach((d) => ids.add(d.id));
  } catch {}
  return ids;
}

export const internshipService = {
  async getOpenInternships(params?: {
    search?: string;
    domain?: string;
    department?: string;
    employmentType?: string;
    internshipType?: string;
    featured?: boolean;
    page?: number;
    size?: number;
  }) {
    const deletedIds = new Set(getDeletedOpportunityIds());
    (await getFirestoreDeletedInternshipIds()).forEach((id) => deletedIds.add(id));
    const map = new Map<string, Internship>();

    DEFAULT_CAREER_OPENINGS.forEach((o) => {
      if (!deletedIds.has(o.id)) map.set(o.id, o);
    });

    // 1. Firebase Storage JSON fallback (`courses-json/internships.json`)
    try {
      if (firebaseStorage) {
        const url = await getDownloadURL(ref(firebaseStorage, 'courses-json/internships.json'));
        if (url) {
          const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`);
          if (res.ok) {
            const items = await res.json();
            if (Array.isArray(items)) {
              items.forEach((raw) => {
                const item = mapDbToInternship(raw);
                if (!deletedIds.has(item.id) && (item.status === 'PUBLISHED' || item.status === 'OPEN')) {
                  map.set(item.id, item);
                }
              });
            }
          }
        }
      }
    } catch {}

    // 2. Backend REST API (best-effort)
    try {
      const res = await apiClient.get<ApiResponse<{ content: Internship[]; totalElements: number; totalPages: number }>>('/careers', { params });
      if (res.data?.data?.content && Array.isArray(res.data.data.content)) {
        res.data.data.content.forEach((item) => {
          if (!deletedIds.has(item.id)) map.set(item.id, item);
        });
      }
    } catch {}

    // 3. Authoritative Cloud Firestore collection (`internships`)
    try {
      if (db) {
        const snap = await getDocs(collection(db, 'internships'));
        snap.docs.forEach((d) => {
          const row: any = d.data();
          const mapped = mapDbToInternship({ id: d.id, ...row });
          const status = String(mapped.status || '').toUpperCase();
          if (status === 'DELETED' || row.is_deleted === true) {
            // Tombstone: deleted on every device, catalogue cannot revive it.
            map.delete(mapped.id);
          } else if (!deletedIds.has(mapped.id) && (status === 'PUBLISHED' || status === 'OPEN')) {
            map.set(mapped.id, mapped);
          } else if (status === 'DRAFT' || status === 'ARCHIVED' || status === 'CLOSED') {
            map.delete(mapped.id);
          }
        });
      }
    } catch {}

    // 4. Local custom overrides (instant reflection after admin action)
    getLocalCustomOpportunities().forEach((o) => {
      if (!deletedIds.has(o.id) && (o.status === 'PUBLISHED' || o.status === 'OPEN')) {
        map.set(o.id, o);
      } else if (o.status === 'DRAFT' || o.status === 'ARCHIVED') {
        map.delete(o.id);
      }
    });

    let combined = Array.from(map.values());
    if (params?.search) {
      const q = params.search.toLowerCase();
      combined = combined.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.domain.toLowerCase().includes(q) ||
          i.requiredSkills.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q)
      );
    }
    if (params?.domain && params.domain !== 'ALL') {
      combined = combined.filter((i) => i.domain.toLowerCase() === params.domain!.toLowerCase());
    }
    if (params?.internshipType && params.internshipType !== 'ALL') {
      combined = combined.filter((i) => i.internshipType.toUpperCase() === params.internshipType!.toUpperCase());
    }
    if (params?.featured) {
      combined = combined.filter((i) => i.isFeatured);
    }

    return {
      content: combined,
      totalElements: combined.length,
      totalPages: 1,
    };
  },

  /**
   * Real-time: Admin posts/publishes/unpublishes/deletes an opening in
   * Firestore `internships`; student dashboard + public pages reload
   * automatically, no refresh needed.
   */
  subscribeOpenInternships(onChange: () => void): () => void {
    if (!db) return () => {};
    let seen = 0;
    const handler = () => { seen += 1; if (seen > 2) onChange(); };
    const unsubA = onSnapshot(collection(db, 'internships'), handler, () => {});
    const unsubB = onSnapshot(collection(db, 'deleted_internships'), handler, () => {});
    return () => { unsubA(); unsubB(); };
  },

  async getInternshipDetail(slugOrId: string): Promise<InternshipDetail> {
    const deletedIds = new Set(getDeletedOpportunityIds());
    if (deletedIds.has(slugOrId)) {
      throw new Error('Opportunity has been removed.');
    }

    try {
      const res = await apiClient.get<ApiResponse<InternshipDetail>>(`/careers/${slugOrId}`);
      if (res.data?.data && !deletedIds.has(res.data.data.id)) {
        return res.data.data;
      }
    } catch {}

    if (db) {
      try {
        const directSnap = await getDoc(doc(db, 'internships', slugOrId));
        if (directSnap.exists()) {
          const item = mapDbToInternship({ id: directSnap.id, ...directSnap.data() });
          return { ...item, tasks: [] };
        }
        const slugSnap = await getDocs(query(collection(db, 'internships'), where('slug', '==', slugOrId), fsLimit(1)));
        if (!slugSnap.empty) {
          const d = slugSnap.docs[0];
          const item = mapDbToInternship({ id: d.id, ...d.data() });
          return { ...item, tasks: [] };
        }
      } catch {}
    }

    const localList = getLocalCustomOpportunities().filter((o) => !deletedIds.has(o.id));
    const found =
      localList.find((o) => o.id === slugOrId || o.slug === slugOrId) ||
      DEFAULT_CAREER_OPENINGS.find((o) => !deletedIds.has(o.id) && (o.id === slugOrId || o.slug === slugOrId));

    if (found) {
      return { ...found, tasks: [] };
    }
    throw new Error('Opportunity not found');
  },

  async submitApplication(payload: SubmitApplicationPayload): Promise<InternshipApplication> {
    const auth = await getCurrentAuthIdentity();
    const { content: allInternships } = await this.getOpenInternships({ size: 100 });
    const matched = allInternships.find((i) => i.id === payload.internshipId || i.slug === payload.internshipId);

    const newApp: InternshipApplication = {
      id: `app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      referenceNumber: `KZN-${Date.now().toString().slice(-6)}`,
      internshipId: payload.internshipId,
      internshipTitle: matched?.title || 'KaizenQ Internship Track',
      domain: matched?.domain || 'Engineering',
      userId: auth.uid,
      fullName: payload.fullName,
      email: (payload.email || auth.email || '').toLowerCase(),
      phone: payload.phone,
      college: payload.college,
      degree: payload.degree,
      branch: payload.branch,
      currentYear: payload.currentYear,
      graduationYear: payload.graduationYear,
      skills: payload.skills,
      resumeUrl: payload.resumeUrl,
      githubUrl: payload.githubUrl,
      linkedinUrl: payload.linkedinUrl,
      portfolioUrl: payload.portfolioUrl,
      statementOfPurpose: payload.statementOfPurpose,
      status: 'UNDER_REVIEW',
      appliedAt: new Date().toISOString(),
    };

    let apiSaved = false;
    try {
      const res = await apiClient.post<ApiResponse<InternshipApplication>>('/careers/apply', payload);
      if (res.data?.data) {
        apiSaved = true;
        newApp.id = res.data.data.id || newApp.id;
        newApp.referenceNumber = res.data.data.referenceNumber || newApp.referenceNumber;
      }
    } catch {}

    // Persist to Cloud Firestore (`internship_applications`) — the same
    // collection Admin Internships and Admin CRM/ERP read in real time.
    // A failed save must never look like success: if neither the API nor
    // Firestore stored the applicant, throw so the student can retry
    // instead of Admin silently never seeing the application.
    let firestoreSaved = false;
    if (db) {
      try {
        const dbPayload = {
          id: newApp.id,
          internship_id: newApp.internshipId,
          internship_title: newApp.internshipTitle,
          domain: newApp.domain,
          user_id: auth.uid || null,
          student_email: newApp.email,
          full_name: newApp.fullName,
          phone: newApp.phone,
          college: newApp.college,
          degree: newApp.degree,
          branch: newApp.branch || '',
          graduation_year: newApp.graduationYear || '',
          current_year: newApp.currentYear,
          skills: newApp.skills || '',
          resume_url: newApp.resumeUrl || null,
          github_url: newApp.githubUrl || null,
          linkedin_url: newApp.linkedinUrl || null,
          portfolio_url: newApp.portfolioUrl || null,
          statement: newApp.statementOfPurpose || '',
          status: 'UNDER_REVIEW',
          reference_number: newApp.referenceNumber,
          applied_at: newApp.appliedAt,
        };
        await setDoc(doc(db, 'internship_applications', newApp.id), dbPayload, { merge: true });
        const saved = await getDoc(doc(db, 'internship_applications', newApp.id));
        if (!saved.exists() || (saved.data() as any).full_name !== newApp.fullName) {
          throw new Error('Application could not be verified in Firebase.');
        }
        firestoreSaved = true;
      } catch (fsErr) {
        console.warn('[InternshipService] Firestore application save notice:', fsErr);
      }
    }

    if (!apiSaved && !firestoreSaved) {
      throw new Error(
        'Your application could not be saved to KaizenQ Admin. Please check your connection and tap Apply again.'
      );
    }

    // Local copy is only a cache after a verified server/Firestore save.
    const existing = readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY);
    writeLocalArray(LOCAL_STORAGE_APPLICATIONS_KEY, [
      newApp,
      ...existing.filter((a) => a.id !== newApp.id),
    ]);
    return newApp;
  },

  async withdrawApplication(applicationId: string, reason?: string) {
    try {
      await apiClient.post(`/careers/applications/${applicationId}/withdraw`, { reason });
    } catch {}

    if (db) {
      try {
        await updateDoc(doc(db, 'internship_applications', applicationId), {
          status: 'WITHDRAWN',
          withdrawn_at: new Date().toISOString(),
          withdrawal_reason: reason || null,
          updated_at: new Date().toISOString(),
        });
      } catch {}
    }

    const existing = readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY);
    const updated = existing.map((a) =>
      a.id === applicationId
        ? { ...a, status: 'WITHDRAWN', withdrawnAt: new Date().toISOString(), withdrawalReason: reason }
        : a
    );
    writeLocalArray(LOCAL_STORAGE_APPLICATIONS_KEY, updated);
    return { success: true };
  },

  async getMyApplications(): Promise<InternshipApplication[]> {
    const auth = await getCurrentAuthIdentity();
    const map = new Map<string, InternshipApplication>();

    try {
      const res = await apiClient.get<ApiResponse<InternshipApplication[]>>('/careers/my-applications');
      if (Array.isArray(res.data?.data)) {
        res.data.data.forEach((a) => map.set(a.id, a));
      }
    } catch {}

    if (db && (auth.uid || auth.email)) {
      try {
        const snap = await getDocs(collection(db, 'internship_applications'));
        snap.docs.forEach((d) => {
          const row = { id: d.id, ...(d.data() as any) };
          const matches =
            (auth.uid && row.user_id === auth.uid) ||
            (auth.email && String(row.student_email || '').toLowerCase() === auth.email.toLowerCase());
          if (matches) map.set(row.id, mapDbToApplication(row));
        });
      } catch {}
    }

    // Merge current user's local applications
    readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY).forEach((a) => {
      const matchesUser =
        (auth.uid && a.userId === auth.uid) ||
        (auth.email && (a.email || '').toLowerCase() === auth.email.toLowerCase());
      if (matchesUser && !map.has(a.id)) {
        map.set(a.id, a);
      }
    });

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
    );
  },

  async getMyEnrollments(): Promise<InternshipEnrollment[]> {
    const auth = await getCurrentAuthIdentity();
    const map = new Map<string, InternshipEnrollment>();

    try {
      const res = await apiClient.get<ApiResponse<InternshipEnrollment[]>>('/careers/my-enrollments');
      if (Array.isArray(res.data?.data)) {
        res.data.data.forEach((e) => map.set(e.id, e));
      }
    } catch {}

    if (db && (auth.uid || auth.email)) {
      try {
        const snap = await getDocs(collection(db, 'internship_enrollments'));
        snap.docs.forEach((d) => {
          const row = { id: d.id, ...(d.data() as any) };
          const matches =
            (auth.uid && row.user_id === auth.uid) ||
            (auth.email && String(row.student_email || '').toLowerCase() === auth.email.toLowerCase());
          if (matches) map.set(row.id, mapDbToEnrollment(row));
        });
      } catch {}
    }

    readLocalArray<InternshipEnrollment>(LOCAL_STORAGE_ENROLLMENTS_KEY).forEach((e) => {
      const matchesUser =
        (auth.uid && e.userId === auth.uid) ||
        (auth.email && (e.studentEmail || '').toLowerCase() === auth.email.toLowerCase());
      if (matchesUser && !map.has(e.id)) {
        map.set(e.id, e);
      }
    });

    return Array.from(map.values());
  },

  async submitTask(taskId: string, payload: { enrollmentId: string; repoUrl?: string; liveDemoUrl?: string; notes?: string }) {
    try {
      const res = await apiClient.post<ApiResponse<EnrollmentTaskSubmission>>(`/careers/tasks/${taskId}/submit`, payload);
      if (res.data?.data) return res.data.data;
    } catch {}

    const allEnrollments = readLocalArray<InternshipEnrollment>(LOCAL_STORAGE_ENROLLMENTS_KEY);
    let updatedTasks: EnrollmentTaskSubmission[] = [];
    let progressPct = 0;

    if (db) {
      try {
        const enrRef = doc(db, 'internship_enrollments', payload.enrollmentId);
        const enrSnap = await getDoc(enrRef);
        const row = enrSnap.exists() ? (enrSnap.data() as any) : null;
        if (row && Array.isArray(row.tasks)) {
          updatedTasks = row.tasks.map((t: EnrollmentTaskSubmission) =>
            t.taskId === taskId
              ? {
                  ...t,
                  repoUrl: payload.repoUrl || t.repoUrl,
                  liveDemoUrl: payload.liveDemoUrl || t.liveDemoUrl,
                  notes: payload.notes || t.notes,
                  submissionStatus: 'SUBMITTED',
                  submittedAt: new Date().toISOString(),
                }
              : t
          );
          const doneCount = updatedTasks.filter((t) => t.submissionStatus !== 'PENDING').length;
          progressPct = updatedTasks.length ? Math.round((doneCount / updatedTasks.length) * 100) : 0;
          await updateDoc(enrRef, {
            tasks: updatedTasks,
            progress_percentage: progressPct,
            updated_at: new Date().toISOString(),
          });
        }
      } catch {}
    }

    const updatedLocal = allEnrollments.map((en) => {
      if (en.id !== payload.enrollmentId) return en;
      const tasks = en.taskSubmissions.map((t) =>
        t.taskId === taskId
          ? {
              ...t,
              repoUrl: payload.repoUrl || t.repoUrl,
              liveDemoUrl: payload.liveDemoUrl || t.liveDemoUrl,
              notes: payload.notes || t.notes,
              submissionStatus: 'SUBMITTED',
              submittedAt: new Date().toISOString(),
            }
          : t
      );
      const doneCount = tasks.filter((t) => t.submissionStatus !== 'PENDING').length;
      const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : en.progressPercentage;
      return { ...en, taskSubmissions: tasks, progressPercentage: pct };
    });
    writeLocalArray(LOCAL_STORAGE_ENROLLMENTS_KEY, updatedLocal);

    return updatedTasks.find((t) => t.taskId === taskId) || { taskId, submissionStatus: 'SUBMITTED' };
  },

  async getMyCertificates(): Promise<InternshipCertificate[]> {
    const auth = await getCurrentAuthIdentity();
    const map = new Map<string, InternshipCertificate>();

    try {
      const res = await apiClient.get<ApiResponse<InternshipCertificate[]>>('/careers/my-certificates');
      if (Array.isArray(res.data?.data)) {
        res.data.data.forEach((c) => map.set(c.id, c));
      }
    } catch {}

    if (db && (auth.uid || auth.email)) {
      try {
        const snap = await getDocs(collection(db, 'certificates'));
        snap.docs.forEach((d) => {
          const row = { id: d.id, ...(d.data() as any) };
          const matches =
            (auth.uid && row.user_id === auth.uid) ||
            (auth.email && String(row.student_email || '').toLowerCase() === auth.email.toLowerCase());
          if (!matches) return;
          const certCode = row.certificate_code || row.verification_id || d.id;
          map.set(d.id, {
            id: d.id,
            enrollmentId: row.course_id || d.id,
            userId: row.user_id || '',
            certificateNumber: certCode,
            studentName: row.student_name,
            internshipTitle: row.course_title,
            domain: 'KaizenQ Credential',
            duration: 'Verified Track',
            issueDate: row.issue_date || row.issued_at,
            verificationHash: certCode,
            verificationUrl: `${window.location.origin}/verify-certificate/${certCode}`,
            pdfUrl: row.pdf_url,
            status: row.verified === false ? 'REVOKED' : 'VALID',
            createdAt: row.issue_date || row.issued_at,
          });
        });
      } catch {}
    }

    readLocalArray<InternshipCertificate>(LOCAL_STORAGE_CERTIFICATES_KEY).forEach((c) => {
      if (!map.has(c.id)) map.set(c.id, c);
    });

    return Array.from(map.values());
  },

  async verifyCertificate(certificateNumber: string) {
    try {
      const res = await apiClient.get<ApiResponse<InternshipCertificate>>(`/careers/verify-certificate/${certificateNumber}`);
      if (res.data?.data) return res.data.data;
    } catch {}

    if (db) {
      const snap = await getDoc(doc(db, 'certificates', certificateNumber));
      const data = snap.exists() ? ({ id: snap.id, ...(snap.data() as any) }) : null;
      if (data) {
        return {
          id: data.id,
          enrollmentId: data.course_id || data.id,
          userId: data.user_id || '',
          certificateNumber: data.certificate_code || data.verification_id || data.id,
          studentName: data.student_name,
          internshipTitle: data.course_title,
          domain: 'KaizenQ Verified',
          duration: 'Verified',
          issueDate: data.issue_date || data.issued_at,
          verificationHash: data.certificate_code,
          verificationUrl: `${window.location.origin}/verify-certificate/${data.certificate_code}`,
          status: data.verified === false ? 'REVOKED' : 'VALID',
          createdAt: data.issue_date,
        } as InternshipCertificate;
      }
    }
    throw new Error('Certificate not found');
  },

  async adminGetInternships(_params?: { page?: number; size?: number }) {
    const deletedIds = new Set(getDeletedOpportunityIds());
    (await getFirestoreDeletedInternshipIds()).forEach((id) => deletedIds.add(id));
    const map = new Map<string, Internship>();

    DEFAULT_CAREER_OPENINGS.forEach((o) => {
      if (!deletedIds.has(o.id)) map.set(o.id, o);
    });

    try {
      const res = await apiClient.get<ApiResponse<{ content: Internship[]; totalElements: number; totalPages: number }>>(
        '/admin/careers/opportunities',
        { params: _params }
      );
      if (res.data?.data?.content && Array.isArray(res.data.data.content)) {
        res.data.data.content.forEach((o) => {
          if (!deletedIds.has(o.id) && o.status !== 'DELETED') map.set(o.id, o);
        });
      }
    } catch {}

    try {
      if (db) {
        const snap = await getDocs(collection(db, 'internships'));
        snap.docs.forEach((docSnap) => {
          const row: any = docSnap.data();
          const mapped = mapDbToInternship({ id: docSnap.id, ...row });
          if (String(mapped.status || '').toUpperCase() === 'DELETED' || row.is_deleted === true) {
            map.delete(mapped.id);
          } else if (!deletedIds.has(mapped.id)) {
            map.set(mapped.id, mapped);
          }
        });
      }
    } catch {}

    getLocalCustomOpportunities().forEach((o) => {
      if (!deletedIds.has(o.id) && o.status !== 'DELETED') map.set(o.id, o);
    });

    const combined = Array.from(map.values());
    return {
      content: combined,
      totalElements: combined.length,
      totalPages: 1,
    };
  },

  async adminGetInternshipById(id: string) {
    const deletedIds = new Set(getDeletedOpportunityIds());
    if (deletedIds.has(id)) {
      throw new Error('Opportunity has been removed.');
    }

    try {
      const res = await apiClient.get<ApiResponse<Internship>>(`/admin/careers/opportunities/${id}`);
      if (res.data?.data && !deletedIds.has(res.data.data.id)) {
        return res.data.data;
      }
    } catch {}

    if (db) {
      try {
        const snap = await getDoc(doc(db, 'internships', id));
        if (snap.exists() && !deletedIds.has(snap.id)) {
          return mapDbToInternship({ id: snap.id, ...snap.data() });
        }
      } catch {}
    }

    const localList = getLocalCustomOpportunities().filter((o) => !deletedIds.has(o.id));
    const foundLocal = localList.find((o) => o.id === id || o.slug === id);
    if (foundLocal) return foundLocal;

    const foundDefault = DEFAULT_CAREER_OPENINGS.find((o) => !deletedIds.has(o.id) && (o.id === id || o.slug === id));
    if (foundDefault) return foundDefault;

    throw new Error('Opportunity not found.');
  },

  /** Write one internship to Firestore and verify the read-back. Throws on failure. */
  async writeInternshipVerified(item: Internship, action: string): Promise<void> {
    assertFirestoreReady(db, action);
    try {
      await setDoc(doc(db!, 'internships', item.id), mapInternshipToDb(item), { merge: true });
      const saved = await getDoc(doc(db!, 'internships', item.id));
      if (!saved.exists()) throw new Error('Saved opening could not be read back from Firebase.');
      const row: any = saved.data();
      if (row.title !== item.title) throw new Error('Saved opening title does not match Firebase. Please reload and try again.');
      if (String(row.status || '').toUpperCase() !== String(item.status || '').toUpperCase()) {
        throw new Error('Saved opening status does not match Firebase. Please reload and try again.');
      }
    } catch (err) {
      throw adminWriteError(action, err);
    }
  },

  /**
   * Present-data sync: store the published catalogue openings in Firestore
   * so Admin, student and public counts are the same number everywhere.
   * Create-missing only — an edited opening or a delete tombstone is
   * never overwritten, and nothing is deleted or invented.
   */
  async syncCatalogInternshipsToFirebase(): Promise<{ synced: number; unchanged: number; failed: string[] }> {
    assertFirestoreReady(db, 'Syncing internships to Firebase');
    const result = { synced: 0, unchanged: 0, failed: [] as string[] };
    const tombstoned = await getFirestoreDeletedInternshipIds();
    for (const opening of DEFAULT_CAREER_OPENINGS as Internship[]) {
      if (tombstoned.has(opening.id)) { result.unchanged += 1; continue; }
      try {
        const snap = await getDoc(doc(db!, 'internships', opening.id));
        if (snap.exists()) { result.unchanged += 1; continue; }
        await this.writeInternshipVerified(
          { ...opening, status: opening.status || 'PUBLISHED' },
          'Syncing internships to Firebase'
        );
        result.synced += 1;
      } catch (e) {
        console.warn('[InternshipService] Could not store opening', opening.id, e);
        result.failed.push(String(opening.title || opening.id));
      }
    }
    return result;
  },

  /** Undo an internship delete from its backup record. */
  async adminRestoreInternship(backup: Internship): Promise<Internship> {
    const restored: Internship = {
      ...backup,
      status: String(backup.status || 'PUBLISHED').toUpperCase() === 'DELETED' ? 'PUBLISHED' : backup.status,
      updatedAt: new Date().toISOString(),
    };
    await this.writeInternshipVerified(restored, 'Restoring the opening');
    if (db) { try { await deleteDoc(doc(db, 'deleted_internships', restored.id)); } catch {} }
    unmarkOpportunityAsDeletedLocally(restored.id);
    saveCustomOpportunityLocally(restored);
    return restored;
  },

  async adminCreateInternship(payload: Partial<Internship>) {
    const generatedId = `intern-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const slug =
      payload.slug ||
      (payload.title || 'internship')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') + `-${Date.now().toString(36).slice(-4)}`;

    const newItem: Internship = {
      id: payload.id || generatedId,
      slug,
      title: payload.title || 'Untitled Program',
      domain: payload.domain || 'Full Stack',
      department: payload.department || payload.domain || 'Engineering',
      employmentType: payload.employmentType || 'INTERNSHIP',
      experienceLevel: payload.experienceLevel || 'ENTRY_LEVEL',
      internshipType: payload.internshipType || 'REMOTE',
      duration: payload.duration || '8 Weeks',
      location: payload.location || 'Remote, India',
      openings: Number(payload.openings ?? 10),
      stipendType: payload.stipendType || 'PERFORMANCE_BASED',
      stipendAmount: payload.stipendAmount || '',
      eligibility: payload.eligibility || 'Open to all students and fresh graduates',
      requiredSkills: payload.requiredSkills || 'Git, Problem Solving',
      preferredSkills: payload.preferredSkills || '',
      description: payload.description || '',
      curriculum: payload.curriculum || '',
      responsibilities: payload.responsibilities || '',
      learningOutcomes: payload.learningOutcomes || '',
      status: payload.status || 'PUBLISHED',
      thumbnail: payload.thumbnail || '',
      thumbnailPublicId: payload.thumbnailPublicId || '',
      isFeatured: Boolean(payload.isFeatured),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deadline: payload.deadline,
    };

    try {
      const res = await apiClient.post<ApiResponse<Internship>>('/admin/careers/opportunities', newItem);
      if (res.data?.data) {
        newItem.id = res.data.data.id || newItem.id;
      }
    } catch {}

    await this.writeInternshipVerified(newItem, 'Creating the opening');
    saveCustomOpportunityLocally(newItem);
    const all = await this.adminGetInternships({ size: 200 });
    void syncInternshipsJsonBucket(all.content);
    return newItem;
  },

  async adminUpdateInternship(id: string, payload: Partial<Internship>) {
    let existing: Partial<Internship> = {};
    try {
      existing = await this.adminGetInternshipById(id);
    } catch {}

    const updatedItem: Internship = {
      ...mapDbToInternship({ id }),
      ...existing,
      ...payload,
      id,
      updatedAt: new Date().toISOString(),
    };

    if ((existing as Internship)?.id) backupAdminRecord('internship', id, existing);
    await this.writeInternshipVerified(updatedItem, 'Saving the opening');

    try {
      await apiClient.put<ApiResponse<Internship>>(`/admin/careers/opportunities/${id}`, updatedItem);
    } catch {}

    saveCustomOpportunityLocally(updatedItem);
    const all = await this.adminGetInternships({ size: 200 });
    void syncInternshipsJsonBucket(all.content);
    return updatedItem;
  },

  async adminPatchInternshipStatus(id: string, status: string) {
    return this.adminUpdateInternship(id, { status });
  },

  async adminDeleteInternship(id: string) {
    let existing: Internship | null = null;
    try { existing = await this.adminGetInternshipById(id); } catch {}
    if (existing) backupAdminRecord('internship', id, existing);

    // Manoj 30 Dec 2026: Admin delete must delete in Firebase also.
    // Hard-delete the Firestore `internships/{id}` document and verify it
    // is gone. A small tombstone in `deleted_internships/{id}` (id only,
    // no visible copy) stops the built-in catalogue / sync from ever
    // resurrecting it on student/public pages. Undo restores from the
    // backup taken above and removes the tombstone.
    assertFirestoreReady(db, 'Deleting the opening');
    try {
      await setDoc(doc(db!, 'deleted_internships', id), {
        id, deleted_at: new Date().toISOString(),
      });
      await deleteDoc(doc(db!, 'internships', id));
      const gone = await getDoc(doc(db!, 'internships', id));
      if (gone.exists()) throw new Error('Opening still exists in Firebase after delete.');
    } catch (err) {
      throw adminWriteError('Deleting the opening', err);
    }

    markOpportunityAsDeletedLocally(id);
    try {
      await apiClient.delete(`/admin/careers/opportunities/${id}`);
    } catch {}

    const all = await this.adminGetInternships({ size: 200 });
    void syncInternshipsJsonBucket(all.content);
    return true;
  },

  async adminBulkActionInternships(
    action: 'publish' | 'unpublish' | 'archive' | 'delete' | 'feature' | 'unfeature',
    ids: string[]
  ): Promise<BulkActionResult> {
    if (!ids || ids.length === 0) return { processedCount: 0, failedIds: [], message: 'No opportunities selected' };

    const failedIds: string[] = [];
    const processedIds: string[] = [];
    for (const id of ids) {
      try {
      if (action === 'delete') {
        await this.adminDeleteInternship(id);
      } else {
        const patch: Partial<Internship> = {};
        if (action === 'publish') patch.status = 'PUBLISHED';
        else if (action === 'unpublish') patch.status = 'DRAFT';
        else if (action === 'archive') patch.status = 'ARCHIVED';
        else if (action === 'feature') patch.isFeatured = true;
        else if (action === 'unfeature') patch.isFeatured = false;
        await this.adminUpdateInternship(id, patch);
      }
      processedIds.push(id);
      } catch {
        failedIds.push(id);
      }
    }
    if (processedIds.length === 0) {
      throw new Error(`Bulk ${action} failed for all ${ids.length} opening(s). Nothing was changed.`);
    }
    return {
      action,
      processedCount: processedIds.length,
      processedIds,
      failedIds,
      message: failedIds.length
        ? `${action} done for ${processedIds.length} opening(s); ${failedIds.length} failed and were left unchanged.`
        : `Executed ${action} on ${processedIds.length} item(s).`,
    };
  },

  async adminGetApplications(params?: { internshipId?: string; status?: string; search?: string; page?: number; size?: number }) {
    const map = new Map<string, InternshipApplication>();

    try {
      const res = await apiClient.get<ApiResponse<{ content: InternshipApplication[]; totalElements: number; totalPages: number }>>(
        '/admin/careers/applications',
        { params }
      );
      if (res.data?.data?.content && Array.isArray(res.data.data.content)) {
        res.data.data.content.forEach((a) => map.set(a.id, a));
      }
    } catch {}

    if (db) {
      try {
        const snap = await getDocs(collection(db, 'internship_applications'));
        snap.docs.forEach((d) => map.set(d.id, mapDbToApplication({ id: d.id, ...d.data() })));
      } catch {}
    }

    // Admin applicants come only from the API / Firestore
    // `internship_applications` — never this browser's local cache,
    // so Admin counts match real student applications.
    let list = Array.from(map.values()).sort(
      (a, b) => new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
    );

    if (params?.internshipId) {
      list = list.filter((a) => a.internshipId === params.internshipId);
    }
    if (params?.status && params.status !== 'ALL') {
      list = list.filter((a) => String(a.status).toUpperCase() === params.status!.toUpperCase());
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      list = list.filter(
        (a) =>
          (a.fullName || '').toLowerCase().includes(q) ||
          (a.email || '').toLowerCase().includes(q) ||
          (a.internshipTitle || '').toLowerCase().includes(q) ||
          (a.referenceNumber || '').toLowerCase().includes(q)
      );
    }

    return {
      content: list,
      totalElements: list.length,
      totalPages: 1,
    };
  },

  async adminUpdateApplicationStatus(id: string, status: string, adminNotes?: string, sendStatusEmail?: boolean) {
    try {
      await apiClient.patch<ApiResponse<InternshipApplication>>(`/admin/careers/applications/${id}/status`, {
        status,
        adminNotes,
        sendStatusEmail: sendStatusEmail ?? false,
      });
    } catch {}

    assertFirestoreReady(db, 'Updating the application');
    try {
      await setDoc(doc(db!, 'internship_applications', id), {
        status,
        ...(adminNotes !== undefined ? { admin_notes: adminNotes } : {}),
        updated_at: new Date().toISOString(),
      }, { merge: true });
      const saved = await getDoc(doc(db!, 'internship_applications', id));
      if (!saved.exists() || (saved.data() as any).status !== status) {
        throw new Error('Application status could not be verified in Firebase.');
      }
    } catch (err) {
      throw adminWriteError('Updating the application', err);
    }

    const existing = readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY);
    const updated = existing.map((a) =>
      a.id === id ? { ...a, status, ...(adminNotes !== undefined ? { adminNotes } : {}) } : a
    );
    writeLocalArray(LOCAL_STORAGE_APPLICATIONS_KEY, updated);

    if (status === 'SELECTED') {
      await this.adminEnrollStudent(id).catch(() => {});
    }
    return updated.find((a) => a.id === id) || ({ id, status } as InternshipApplication);
  },

  async adminSyncApplicationsWithGoogleSheets() {
    try {
      const res = await apiClient.post<ApiResponse<{ syncedCount: number; message: string }>>('/admin/careers/applications/sync-sheets');
      return res.data.data || { syncedCount: 0, message: 'Synchronized applications successfully.' };
    } catch {
      const apps = await this.adminGetApplications({ size: 200 });
      return { syncedCount: apps.totalElements, message: `Loaded ${apps.totalElements} Firestore records.` };
    }
  },

  async adminScheduleInterview(id: string, payload: { scheduledAt: string; meetingLink?: string; interviewerName?: string; roundName?: string }) {
    const interviewObj = {
      id: `int_${Date.now().toString(36)}`,
      applicationId: id,
      scheduledAt: payload.scheduledAt,
      meetingLink: payload.meetingLink || '',
      interviewerName: payload.interviewerName || 'Engineering Mentor',
      roundName: payload.roundName || 'Technical Discussion',
      status: 'SCHEDULED',
    };

    try {
      const res = await apiClient.post<ApiResponse<InternshipApplication>>(`/admin/careers/applications/${id}/interview`, payload);
      if (res.data?.data) return res.data.data;
    } catch {}

    assertFirestoreReady(db, 'Scheduling the interview');
    try {
      await setDoc(doc(db!, 'internship_applications', id), {
        status: 'INTERVIEW_SCHEDULED',
        interview: interviewObj,
        updated_at: new Date().toISOString(),
      }, { merge: true });
      const saved = await getDoc(doc(db!, 'internship_applications', id));
      if (!saved.exists() || (saved.data() as any).status !== 'INTERVIEW_SCHEDULED') {
        throw new Error('Interview schedule could not be verified in Firebase.');
      }
    } catch (err) {
      throw adminWriteError('Scheduling the interview', err);
    }

    const existing = readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY);
    const updated = existing.map((a) =>
      a.id === id ? { ...a, status: 'INTERVIEW_SCHEDULED', interview: interviewObj } : a
    );
    writeLocalArray(LOCAL_STORAGE_APPLICATIONS_KEY, updated);
    return updated.find((a) => a.id === id) || ({ id, status: 'INTERVIEW_SCHEDULED', interview: interviewObj } as InternshipApplication);
  },

  async adminEnrollStudent(applicationId: string): Promise<InternshipEnrollment> {
    try {
      const res = await apiClient.post<ApiResponse<InternshipEnrollment>>(`/admin/careers/enroll/${applicationId}`);
      if (res.data?.data) return res.data.data;
    } catch {}

    const apps = await this.adminGetApplications({ size: 200 });
    const app = apps.content.find((a) => a.id === applicationId || a.applicationId === applicationId);
    if (!app) {
      throw new Error('Application not found for enrollment.');
    }

    const tasks = buildDefaultTasksForInternship(app.internshipTitle, app.domain);
    const newEnrollment: InternshipEnrollment = {
      id: `enr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      internshipId: app.internshipId,
      internshipTitle: app.internshipTitle,
      domain: app.domain,
      userId: app.userId || '',
      studentEmail: app.email,
      status: 'ACTIVE',
      startDate: new Date().toISOString(),
      progressPercentage: 0,
      taskSubmissions: tasks,
      createdAt: new Date().toISOString(),
    };

    assertFirestoreReady(db, 'Enrolling the student');
    {
      try {
        const existingSnap = await getDocs(
          query(collection(db, 'internship_enrollments'), where('application_id', '==', applicationId), fsLimit(1))
        );
        if (!existingSnap.empty) {
          const d = existingSnap.docs[0];
          return mapDbToEnrollment({ id: d.id, ...d.data() });
        }

        await setDoc(doc(db, 'internship_enrollments', newEnrollment.id), {
          id: newEnrollment.id,
          application_id: applicationId,
          internship_id: newEnrollment.internshipId,
          internship_title: newEnrollment.internshipTitle,
          domain: newEnrollment.domain,
          user_id: app.userId || null,
          student_email: app.email.toLowerCase(),
          student_name: app.fullName,
          mentor_name: 'KaizenQ Engineering Mentor',
          start_date: newEnrollment.startDate,
          status: 'ACTIVE',
          progress_percentage: 0,
          tasks,
          created_at: new Date().toISOString(),
        });

        await updateDoc(doc(db, 'internship_applications', applicationId), {
          status: 'SELECTED',
          updated_at: new Date().toISOString(),
        });
      } catch (err) {
        throw adminWriteError('Enrolling the student', err);
      }
    }

    const existingApps = readLocalArray<InternshipApplication>(LOCAL_STORAGE_APPLICATIONS_KEY);
    writeLocalArray(
      LOCAL_STORAGE_APPLICATIONS_KEY,
      existingApps.map((a) => (a.id === applicationId ? { ...a, status: 'SELECTED' } : a))
    );

    const existingEnrollments = readLocalArray<InternshipEnrollment>(LOCAL_STORAGE_ENROLLMENTS_KEY);
    writeLocalArray(LOCAL_STORAGE_ENROLLMENTS_KEY, [
      newEnrollment,
      ...existingEnrollments.filter((e) => e.id !== newEnrollment.id),
    ]);

    return newEnrollment;
  },

  async adminCompleteEnrollment(enrollmentId: string) {
    try {
      const res = await apiClient.post<ApiResponse<InternshipEnrollment>>(`/admin/careers/enrollments/${enrollmentId}/complete`);
      if (res.data?.data) return res.data.data;
    } catch {}

    const certCode = `KZN-INT-${Date.now().toString(36).toUpperCase()}`;
    if (db) {
      try {
        const enrRef = doc(db, 'internship_enrollments', enrollmentId);
        await updateDoc(enrRef, {
          status: 'COMPLETED',
          progress_percentage: 100,
          certificate_id: certCode,
          updated_at: new Date().toISOString(),
        });
        const enrSnap = await getDoc(enrRef);
        const row = enrSnap.exists() ? (enrSnap.data() as any) : null;

        if (row) {
          await setDoc(
            doc(db, 'certificates', certCode),
            {
              certificate_code: certCode,
              verification_id: certCode,
              user_id: row.user_id || null,
              student_name: row.student_name || row.student_email?.split('@')[0] || 'Student',
              student_email: row.student_email,
              course_id: row.internship_id,
              course_title: row.internship_title,
              verified: true,
              issue_date: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      } catch {}
    }

    const existingEnrollments = readLocalArray<InternshipEnrollment>(LOCAL_STORAGE_ENROLLMENTS_KEY);
    const updated = existingEnrollments.map((e) =>
      e.id === enrollmentId ? { ...e, status: 'COMPLETED' as const, progressPercentage: 100 } : e
    );
    writeLocalArray(LOCAL_STORAGE_ENROLLMENTS_KEY, updated);
    return updated.find((e) => e.id === enrollmentId) || ({ id: enrollmentId, status: 'COMPLETED', progressPercentage: 100 } as InternshipEnrollment);
  },

  async adminGetAnalytics(): Promise<InternshipAnalytics> {
    try {
      const res = await apiClient.get<ApiResponse<InternshipAnalytics>>('/admin/careers/analytics');
      if (res.data?.data) return res.data.data;
    } catch {}

    const [{ content: programs }, { content: apps }] = await Promise.all([
      this.adminGetInternships({ size: 200 }),
      this.adminGetApplications({ size: 500 }),
    ]);

    const applicationsByDomain: Record<string, number> = {};
    let underReview = 0;
    let shortlisted = 0;
    let interviewScheduled = 0;
    let selected = 0;
    let rejected = 0;

    apps.forEach((a) => {
      applicationsByDomain[a.domain || 'Engineering'] = (applicationsByDomain[a.domain || 'Engineering'] || 0) + 1;
      const st = String(a.status || '').toUpperCase();
      if (st === 'SHORTLISTED') shortlisted++;
      else if (st === 'INTERVIEW_SCHEDULED' || st === 'INTERVIEW') interviewScheduled++;
      else if (st === 'SELECTED') selected++;
      else if (st === 'REJECTED') rejected++;
      else if (st !== 'WITHDRAWN') underReview++;
    });

    const openCount = programs.filter((p) => p.status === 'PUBLISHED' || p.status === 'OPEN').length;
    const draftCount = programs.filter((p) => p.status === 'DRAFT').length;
    const archivedCount = programs.filter((p) => p.status === 'ARCHIVED').length;

    return {
      totalInternships: programs.length,
      totalOpportunities: programs.length,
      openInternships: openCount,
      publishedOpportunities: openCount,
      draftInternships: draftCount,
      archivedInternships: archivedCount,
      totalApplications: apps.length,
      underReview,
      shortlisted,
      interviewScheduled,
      selected,
      rejected,
      activeEnrollments: selected,
      completedEnrollments: 0,
      applicationsByDomain,
    };
  },

  async adminExportApplicationsCsv(internshipId?: string, status?: string) {
    const apps = await this.adminGetApplications({ internshipId, status, size: 1000 });
    const headers = ['Reference', 'Full Name', 'Email', 'Phone', 'Role', 'Domain', 'Status', 'Applied At'];
    const escapeCsv = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = apps.content.map((a) =>
      [a.referenceNumber, a.fullName, a.email, a.phone, a.internshipTitle, a.domain, a.status, a.appliedAt]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaizenq_applicant_directory_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  },
};
