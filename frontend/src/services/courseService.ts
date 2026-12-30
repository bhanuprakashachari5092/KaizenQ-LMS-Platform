import type { ICourse, CreateCourseDTO, UpdateCourseDTO, CourseFilterOptions, CoursePaginationResult, CourseLevel, CourseStatus, IVideoProgress } from '../../../shared/types/course';
import { normalizeCourseData, auditCourseData, normalizeCourseModulesForDisplay } from './courseNormalizer';
import { sanitizeJsonPayload } from '../utils/adminDataSanitizer';
import { processCanonicalLessonContent } from '../utils/lessonNormalizer';
import { compareCourseContent, courseRichness, outlineModules, packModules, partDocId, splitModules, unpackModules } from './courseStorage';
export type { ICourse };
import { API_BASE_URL, API_CONFIGURED } from '../config/api';
import { collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, firebaseAuth } from '../lib/firebase';
import { firebaseStorage } from '@/lib/firebaseStorage';
import { adminWriteError, assertFirestoreReady, backupAdminRecord } from './adminDataSync';

export const DEFAULT_COURSE_PRICES: Record<string, number> = {
  'c-programming-course-id': 199,
  'c-programming': 199,
  'git-github-mastery': 199,
  'git-github-mastery-course-id': 199,
  'git-github': 199,
  'git-and-github': 199,
  'git-and-github-mastery': 199,
  'linux-systems-administration-mastery': 399,
  'course_linux_101': 399,
  '1': 199,
  'dbms-beginner-to-advanced': 299,
  'database-management-system': 299,
  'kubernetes-complete-course': 499,
  'kubernetes-complete-course-beginner-to-advanced': 499,
  'react-js-complete-course': 299,
  'python-through-oops': 299,
  'python-through-oops-course-id': 299,
  'java-through-oops': 299,
  'java-through-oops-course-id': 299,
  'web-development': 299,
  'web-development-fundamentals': 299,
  'data-structures-and-algorithms': 299,
  'dsa': 299,
  'javascript-mastery': 299,
  'javascript': 299,
  'nodejs-backend-development': 299,
  'nodejs': 299,
  'typescript': 299,
  'typescript-complete-course': 299,
  'nextjs': 299,
  'nextjs-full-stack-development': 299,
  'docker': 299,
  'docker-complete-course': 299,
  'aws': 299,
  'aws-cloud-practitioner-to-developer': 299,
};


// Firestore contains duplicate/legacy course docs (e.g. three empty
// "Generative AI" docs course_my1* with slug
// generative-ai-from-fundamentals-to-real-world-applications, 0 modules).
// The bundled JSON is canonical; map every legacy id/slug to it so the
// player never opens an empty duplicate.
export const COURSE_SLUG_ALIASES: Record<string, string> = {
  'generative-ai-from-fundamentals-to-real-world-applications': 'generative-ai-agentic-ai',
  'generative-ai': 'generative-ai-agentic-ai',
  'course_my1o0opi': 'generative-ai-agentic-ai',
  'course_my1or8sg': 'generative-ai-agentic-ai',
  'course_my1orhz5': 'generative-ai-agentic-ai',
  'dbms-beginner-to-advanced': 'database-management-system',
  'dbms': 'database-management-system',
};
export const resolveCourseSlug = (idOrSlug: string): string =>
  COURSE_SLUG_ALIASES[String(idOrSlug || '').trim().toLowerCase()] || String(idOrSlug || '').trim();
const normTitle = (t: any) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const fetchJsonCourseIndex = async (): Promise<ICourse[]> => {
  // Merge the bundled index with the Firebase Storage index so newly shipped
  // courses appear even before an admin syncs them to Firebase, and courses
  // added through Course Management (synced to Storage) keep showing too.
  const bySlug = new Map<string, any>();
  const addAll = (raw: any[]) => {
    for (const c of raw) {
      const key = String(c?.slug || c?.id || '').toLowerCase();
      if (key) bySlug.set(key, { ...bySlug.get(key), ...c, status: c.status || 'published' });
    }
  };
  try {
    const res = await fetch('/courses-json/index.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      addAll(Array.isArray(data) ? data : data?.courses || []);
    }
  } catch {}
  if (firebaseStorage) {
    try {
      const url = await getDownloadURL(ref(firebaseStorage, 'courses-json/index.json'));
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        addAll(Array.isArray(data) ? data : data?.courses || []);
      }
    } catch {}
  }
  return [...bySlug.values()];
};

/** Turn a stored `courses` document back into a full course, loading its parts when it was split. */
const readStoredCourse = async (data: any): Promise<any> => {
  if (!data || !db) return data;
  const store = db;
  const parts = Number(data.content_parts) || 0;
  if (!parts) return { ...data, modules: unpackModules(data.modules) };
  try {
    const snaps = await Promise.all(
      Array.from({ length: parts }, (_, i) => getDoc(doc(store, 'courses', partDocId(String(data.id), i))))
    );
    // Every part must come from the same save, or lessons could be mixed up.
    if (snaps.every((part) => part.exists() && part.data().content_key === data.content_key)) {
      return { ...data, modules: unpackModules(snaps.flatMap((part) => part.data()?.modules || [])) };
    }
  } catch (e) {
    console.warn('[CourseService] Could not load the lesson parts of', data.id, e);
  }
  return { ...data, content_incomplete: true };
};

const fetchJsonCourseBySlug = async (idOrSlug: string): Promise<any | null> => {
  try {
    const rawKey = resolveCourseSlug(String(idOrSlug).trim());
    const indexList = await fetchJsonCourseIndex();
    const matched = indexList.find(
      (c: any) =>
        String(c.id).toLowerCase() === rawKey.toLowerCase() ||
        String(c.slug).toLowerCase() === rawKey.toLowerCase() ||
        resolveCourseSlug(String(c.slug || '')) === rawKey.toLowerCase() ||
        (rawKey === '1' && c.id === 'course_linux_101')
    );

    const resolvedSlug = matched?.slug || rawKey;
    const jsonUrlPath = (matched as any)?.jsonUrl || `/courses-json/${resolvedSlug}.json`;
    const fileName = jsonUrlPath.split('/').pop() || `${resolvedSlug}.json`;
    let bucketUrl: string | null = null;
    if (firebaseStorage) {
      try {
        bucketUrl = await getDownloadURL(ref(firebaseStorage, `courses-json/${fileName}`));
      } catch {}
    }

    const candidates = [
      bucketUrl,
      jsonUrlPath,
      `/courses-json/${resolvedSlug}.json`,
      `/courses-json/${rawKey}.json`,
    ].filter(Boolean) as string[];

    let primary: any = null;
    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          // SPA fallback returns index.html (200) for unknown slugs; only
          // accept real course JSON with modules.
          if (data && Array.isArray(data.modules)) { primary = data; break; }
        }
      } catch {}
    }
    if (!primary) return null;
    // A stale Storage copy (synced before quiz questions shipped) must not
    // hide bundled assessment questions: fill missing quizQuestions by
    // module/lesson position from the bundled JSON.
    try {
      const bundledRes = await fetch(`/courses-json/${resolvedSlug}.json`, { cache: 'no-cache' });
      if (bundledRes.ok) {
        const bundled = await bundledRes.json();
        if (compareCourseContent(bundled, primary) > 0) primary = bundled;
        else mergeMissingQuizQuestions(primary, bundled);
      }
    } catch {}
    return primary;
  } catch {}
  return null;
};


/** Fill quizQuestions missing in `target` modules/lessons from `source`
 * (same module/lesson order). Never overwrites existing questions. */
function mergeMissingQuizQuestions(target: any, source: any): void {
  const tMods = Array.isArray(target?.modules) ? target.modules : [];
  const sMods = Array.isArray(source?.modules) ? source.modules : [];
  tMods.forEach((tm: any, mi: number) => {
    const sm = sMods[mi];
    if (!sm) return;
    const tLessons = tm.lessons || tm.topics?.flatMap((t: any) => t.learningUnits || t.lessons || []) || [];
    const sLessons = sm.lessons || sm.topics?.flatMap((t: any) => t.learningUnits || t.lessons || []) || [];
    const sQuiz = sLessons.find((l: any) => Array.isArray(l?.quizQuestions) && l.quizQuestions.length > 0)?.quizQuestions;
    tLessons.forEach((tl: any, li: number) => {
      if (Array.isArray(tl?.quizQuestions) && tl.quizQuestions.length > 0) return;
      const fromSame = sLessons[li]?.quizQuestions;
      if (Array.isArray(fromSame) && fromSame.length > 0) tl.quizQuestions = fromSame;
      else if (sQuiz && /quiz/i.test(tl?.title || '')) tl.quizQuestions = sQuiz;
    });
  });
}

export const DEFAULT_COURSES: ICourse[] = [
  {
    id: 'course_linux_101',
    title: 'Linux Systems & Administration Mastery',
    slug: 'linux-systems-administration-mastery',
    shortDescription: 'Enterprise curriculum covering Linux Architecture, Kernel Mechanics, Permissions, Systemd, Bash Scripting, and SSH Security.',
    description: `Welcome to Linux Systems & Administration Mastery! Linux powers modern cloud infrastructure, supercomputers, and enterprise AI clusters. In this comprehensive production-ready track, you will explore Linux Kernel mechanics, master file system hierarchy standards (FHS), manage systemd background daemons, automate workflows via Bash scripts, and harden network security using SSH and host firewalls.`,
    thumbnail: '/assets/images/linux_course_thumbnail.webp',
    banner: '/assets/images/linux_os_architecture.webp',
    category: 'Linux & Systems',
    level: 'all_levels',
    duration: '32 hrs',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizenq',
      name: 'KaizenQ Systems Team',
      role: 'Linux Systems Architect & LMS Specialist',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Linux CLI', 'Kernel Mechanics', 'Systemd Services', 'POSIX & ACL Permissions', 'Bash Automation', 'SSH & Firewall Security'],
    prerequisites: ['Basic computer literacy', 'Terminal awareness is helpful but not required'],
    learningOutcomes: [
      'Understand Monolithic Kernel architecture, LKMs, and System Call execution',
      'Manage User & Group security permissions using octal notation and ACLs',
      'Control system daemons using systemctl and inspect binary logs with journalctl',
      'Write modular Bash automation scripts with control loops and position arguments',
      'Harden remote SSH daemons and configure UFW firewall rules',
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['linux', 'sysadmin', 'bash', 'kernel', 'devops', 'security'],
    enrollmentCount: 3,
    rating: 5.0,
    ratingCount: 145,
    syllabus: [
      {
        id: 'm1',
        title: '🟢 Module 1: Linux Architecture, Kernel & CLI Fundamentals',
        description: 'OS Fundamentals, Kernel Mechanics (LKMs, Syscalls), Directory Navigation, Text Editors (Vim/Nano), and I/O Pipelines.',
        duration: '6 hrs 30 mins',
        lessonsCount: 5,
      },
      {
        id: 'm2',
        title: '🟡 Module 2: File System Hierarchy, Permissions & Ownership',
        description: 'Filesystem Hierarchy Standard (FHS), User & Group Administration, Octal Permission Matrix, and ACL Security.',
        duration: '8 hrs 15 mins',
        lessonsCount: 4,
      },
      {
        id: 'm3',
        title: '🔵 Module 3: Process Management, Log Analysis & Real-World Command Challenges',
        description: 'Resource 7 (Linux Log Analysis Dataset: system.log, auth.log, apache.log, nginx.log, access.log, error.log) & Resource 8 (Real-World Command Challenges: largest file, failed logins, email extraction, error filtering & reports).',
        duration: '9 hrs 45 mins',
        lessonsCount: 5,
      },
      {
        id: 'm4',
        title: '🔴 Module 4: Bash Scripting, Networking & Security Hardening',
        description: 'Bash Script Control Structures, IP Networking Diagnostics, SSH Cryptographic Keys, and Host Firewall Hardening.',
        duration: '7 hrs 30 mins',
        lessonsCount: 4,
      },
    ],
    createdAt: new Date('2026-01-15').toISOString(),
    updatedAt: new Date('2026-02-10').toISOString(),
  },
  {
    id: 'git-github-mastery',
    title: 'Git & GitHub Mastery',
    slug: 'git-github-mastery',
    shortDescription: 'Learn Git & GitHub from beginner to professional, including version control, branching, pull requests, and CI/CD.',
    description: 'Learn Git & GitHub from beginner to professional, including version control, branching, pull requests, GitHub Actions, CI/CD, Codespaces, and Copilot.',
    thumbnail: '/assets/images/github_course_banner.webp',
    banner: '/assets/images/github_course_banner.webp',
    category: 'Development Tools',
    level: 'all_levels',
    duration: '20 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Git CLI', 'Version Control', 'GitHub Actions', 'Codespaces', 'Semantic Versioning'],
    prerequisites: ['Basic computer literacy'],
    learningOutcomes: [
      'Master version control concepts and the local Git commit cycle',
      'Create pull requests and manage collaborative branching strategies',
      'Build continuous integration pipelines using GitHub Actions',
      'Manage issues, milestones, and Kanban boards with GitHub Projects'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['git', 'github', 'devops', 'version-control'],
    enrollmentCount: 180,
    rating: 5.0,
    ratingCount: 180,
    syllabus: [
      { id: 'git-mod-1', title: 'Module 1: Introduction to Version Control, Git & GitHub', description: 'Introduction to Version Control, Git & GitHub', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-2', title: 'Module 2: Installing Git and Initial Configuration', description: 'Installing Git and Initial Configuration', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-3', title: 'Module 3: Git Repository Fundamentals', description: 'Git Repository Fundamentals', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-4', title: 'Module 4: Basic Git Commands', description: 'Basic Git Commands', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-5', title: 'Module 5: Branching and Merging', description: 'Branching and Merging', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-6', title: 'Module 6: GitHub Basics', description: 'GitHub Basics', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-7', title: 'Module 7: Remote Repository Management', description: 'Remote Repository Management', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-8', title: 'Module 8: Git Collaboration', description: 'Git Collaboration', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-9', title: 'Module 9: Advanced Git Commands', description: 'Advanced Git Commands', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-10', title: 'Module 10: Git Internals', description: 'Git Internals', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-11', title: 'Module 11: GitHub Features', description: 'GitHub Features', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-12', title: 'Module 12: Git Best Practices', description: 'Git Best Practices', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-13', title: 'Module 13: Real-World Git Workflow', description: 'Real-World Git Workflow', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-14', title: 'Module 14: Git & GitHub Projects', description: 'Git & GitHub Projects', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-15', title: 'Module 15: Git & GitHub Interview Preparation', description: 'Git & GitHub Interview Preparation', duration: '1 Hour', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-01-20').toISOString(),
    updatedAt: new Date('2026-02-15').toISOString(),
  },
  {
    id: 'database-management-system',
    title: 'Database Management System (DBMS): Beginner to Advanced',
    slug: 'database-management-system',
    shortDescription: 'Learn Database Management System from fundamentals to advanced concepts including SQL, normalization, transactions, database design, optimization, and real-world projects.',
    description: 'Learn Database Management System from fundamentals to advanced concepts including SQL, normalization, transactions, database design, optimization, and real-world projects.',
    thumbnail: '/assets/images/dbms_course_thumbnail.webp',
    banner: '/assets/images/dbms_course_thumbnail.webp',
    category: 'Database',
    level: 'all_levels',
    duration: '25 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen-Q Academy',
      role: 'Database Systems Specialists',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Database Design', 'SQL Queries', 'Relational Model', 'Normalization (1NF-BCNF)', 'Transactions & ACID', 'Database Security'],
    prerequisites: ['Basic computer literacy'],
    learningOutcomes: [
      'Understand relational database design and normalization rules',
      'Write efficient SQL queries including joins, aggregations, and subqueries',
      'Handle database transactions and ACID properties',
      'Build real-world database projects from scratch'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['database', 'dbms', 'sql', 'normalization', 'acid'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 120,
    syllabus: [
      { id: 'dbms-mod-1', title: 'Module 1 - Database Fundamentals', description: 'Fundamentals of databases, DBMS vs File System, advantages, and database types.', duration: '4 Hours', lessonsCount: 8 },
      { id: 'dbms-mod-2', title: 'Module 2 - Relational Database Concepts', description: 'Tables, keys, constraints, ER model and diagram.', duration: '4 Hours', lessonsCount: 7 },
      { id: 'dbms-mod-3', title: 'Module 3 - SQL Fundamentals', description: 'DDL, DML, and core query syntax.', duration: '4 Hours', lessonsCount: 10 },
      { id: 'dbms-mod-4', title: 'Module 4 - Advanced SQL', description: 'Joins, aggregations, subqueries, views, and indexes.', duration: '4 Hours', lessonsCount: 9 },
      { id: 'dbms-mod-5', title: 'Module 5 - Database Design', description: 'Functional dependencies, normalization, transactions, concurrency, and security.', duration: '5 Hours', lessonsCount: 8 },
      { id: 'dbms-mod-6', title: 'Module 6 - Real World Database Project', description: 'Creating production databases for real-world scenarios and final assessment.', duration: '4 Hours', lessonsCount: 6 }
    ],
    modules: [],
    createdAt: new Date('2026-03-01').toISOString(),
    updatedAt: new Date('2026-03-05').toISOString(),
  },
  {
    id: 'kubernetes-complete-course-beginner-to-advanced',
    title: 'Kubernetes Complete Course – Beginner to Advanced',
    slug: 'kubernetes-complete-course-beginner-to-advanced',
    shortDescription: 'Learn Kubernetes from the fundamentals to production-level deployment through practical, hands-on learning.',
    description: 'Learn Kubernetes from the fundamentals to production-level deployment through practical, hands-on learning. Understand Kubernetes architecture, Pods, Deployments, Services, Networking, Storage, Security, Scheduling, Helm, CI/CD, and real-world application deployment.',
    thumbnail: 'https://images.unsplash.com/photo-1667372393119-3d4c48d07fc9?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1667372393119-3d4c48d07fc9?auto=format&fit=crop&w=800&q=80',
    category: 'DevOps / Cloud / Containers',
    level: 'all_levels',
    duration: '30 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen-Q Academy',
      role: 'DevOps & Cloud Engineers',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Kubernetes', 'Docker', 'kubectl', 'Minikube', 'Helm', 'CI/CD'],
    prerequisites: ['Basic Linux commands', 'Basic Docker knowledge', 'Basic networking concepts', 'Basic YAML knowledge'],
    learningOutcomes: [
      'Understand Kubernetes architecture and core worker components',
      'Deploy and scale applications using Pods, ReplicaSets, and Deployments',
      'Expose applications with ClusterIP, NodePort, LoadBalancer Services and Ingress',
      'Manage persistent storage with PersistentVolumes and Claims',
      'Secure clusters using ServiceAccounts, RBAC, and Security Contexts',
      'Deploy microservices in cloud Kubernetes clusters using CI/CD and Helm'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['kubernetes', 'k8s', 'devops', 'docker', 'containers', 'helm'],
    enrollmentCount: 0,
    rating: 5.0,
    syllabus: [
      { id: 'k8s-mod-1', title: 'Module 1: Introduction to Kubernetes', description: 'Learn container orchestration fundamentals, why Kubernetes is used, Docker vs Kubernetes, and high-level concepts.', duration: '2.5 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-2', title: 'Module 2: Kubernetes Architecture', description: 'Deep dive into Kubernetes architecture, Master (Control Plane) and Worker Node components: API Server, etcd, Kubelet, and Kube-proxy.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-3', title: 'Module 3: Installing Kubernetes', description: 'Learn how to set up local cluster environments using Minikube, install kubectl, and verify cluster communication.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-4', title: 'Module 4: Pods – The Smallest Unit', description: 'Learn Pod concepts, manifests in YAML, multi-container pods, pod lifecycle, logs, and port-forwarding.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-5', title: 'Module 5: Kubernetes Services & Networking', description: 'Exposing applications using Services: ClusterIP, NodePort, LoadBalancer, and Ingress routing rules.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-6', title: 'Module 6: Kubernetes Storage', description: 'Understand Volumes, PersistentVolumes (PV), PersistentVolumeClaims (PVC), and StorageClasses.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-7', title: 'Module 7: Configuration Management', description: 'Inject configurations using ConfigMaps, Secrets, Environment Variables, and Volume Mounts.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-8', title: 'Module 8: Advanced Workloads', description: 'Manage production workloads: ReplicaSets, Deployments, Rolling Updates, Rollbacks, DaemonSets, StatefulSets, and Jobs.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-9', title: 'Module 9: Kubernetes Security', description: 'Secure applications using ServiceAccounts, Role-Based Access Control (RBAC), and SecurityContexts.', duration: '3.5 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-10', title: 'Module 10: Monitoring & Logging', description: 'Observe application performance using Prometheus, Grafana, and gather container metrics and logs.', duration: '2.5 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-11', title: 'Module 11: Helm – Kubernetes Package Manager', description: 'Introduction to Helm, installing Helm charts, creating templates, and managing releases.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-12', title: 'Module 12: CI/CD with Kubernetes', description: 'Implement automated CI/CD pipelines deploying to Kubernetes clusters using GitHub Actions and GitOps workflows.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-13', title: 'Module 13: Troubleshooting Kubernetes', description: 'Debug common issues: Pending Pods, ImagePullBackOff, CrashLoopBackOff, and Node NotReady states.', duration: '3.5 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-14', title: 'Module 14: Real-World Kubernetes Cases', description: 'Deploy full-stack applications, manage multi-environment clusters, scale deployments, and apply best practices.', duration: '4.5 Hours', lessonsCount: 1 },
      { id: 'k8s-mod-15', title: 'Module 15: Interview Preparation & Cheat Sheet', description: 'Theory revision, scenario questions, best practices, and kubectl cheat sheet reference.', duration: '3 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-08').toISOString(),
    updatedAt: new Date('2026-08-08').toISOString(),
  },
  {
    id: 'react-js-complete-course',
    title: 'React JS Complete Course',
    slug: 'react-js-complete-course',
    shortDescription: 'A complete beginner-to-advanced React JS course covering React fundamentals, environment setup, Hooks, Routing, APIs, Redux, and styling.',
    description: 'A complete beginner-to-advanced React JS course covering React fundamentals, development environment setup, JSX, components, props, state, hooks, events, forms, conditional rendering, routing, API integration, state management, styling, real-time projects, and interview preparation.',
    thumbnail: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?auto=format&fit=crop&w=800&q=80',
    category: 'Web Development / Frontend Development',
    level: 'all_levels',
    duration: '24 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizenq',
      name: 'KaizenQ Systems Team',
      role: 'React Systems Architect & LMS Specialist',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['React JS', 'JavaScript', 'JSX', 'Hooks', 'Redux Toolkit', 'Tailwind CSS'],
    prerequisites: ['Basic HTML, CSS, and intermediate JavaScript (ES6+) knowledge'],
    learningOutcomes: [
      'Understand Component-Based Architecture and the Virtual DOM rendering cycle',
      'Use JSX expressions, fragments, and conditional rendering operators',
      'Manage local state with useState and leverage useEffect for lifecycle hooks',
      'Coordinate routing using BrowserRouter, Routes, Route, and useNavigate',
      'Perform remote API fetches and integration using Axios',
      'Implement global state management via the Context API and Redux Toolkit',
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['react', 'frontend', 'javascript', 'webdev', 'redux', 'tailwind'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 0,
    syllabus: [
      { id: 'react-mod-1', title: 'Module 1: Introduction to React JS', description: 'What is React, history, features, advantages/disadvantages, React vs JS, ecosystem.', duration: '4 Hours', lessonsCount: 13 },
      { id: 'react-mod-2', title: 'Module 2: Setting Up React Environment', description: 'Node.js, npm, VS Code, Vite, CRA, folder structure, running projects, errors.', duration: '4 Hours', lessonsCount: 16 },
      { id: 'react-mod-3', title: 'Module 3: JSX (JavaScript XML)', description: 'JSX syntax, compilation, expressions, rendering, JSX vs HTML, lab.', duration: '4 Hours', lessonsCount: 14 },
      { id: 'react-mod-4', title: 'Module 4: React Components', description: 'Functional vs Class Components, architecture, rules, composition, lifecycle, lab.', duration: '4 Hours', lessonsCount: 15 },
      { id: 'react-mod-5', title: 'Module 5: React Props', description: 'Passing data, destructuring, data types, read-only, props vs state, examples, lab.', duration: '4 Hours', lessonsCount: 15 },
      { id: 'react-mod-6', title: 'Module 6: React State & Hooks', description: 'useState hook, updating state, arrays & objects, re-rendering, best practices.', duration: '4 Hours', lessonsCount: 14 },
      { id: 'react-mod-7', title: 'Module 7: React Events & Forms', description: 'Event handling, synthetic events, forms, controlled vs uncontrolled, validation.', duration: '4 Hours', lessonsCount: 16 },
      { id: 'react-mod-8', title: 'Module 8: Lists & Conditional Rendering', description: 'map(), keys, if/else, ternary operator, logical && operator, exercises.', duration: '4 Hours', lessonsCount: 15 },
      { id: 'react-mod-9', title: 'Module 9: React Hooks', description: 'useState, useEffect, useRef, useMemo, useCallback, custom hooks, practices.', duration: '4 Hours', lessonsCount: 13 },
      { id: 'react-mod-10', title: 'Module 10: React Router', description: 'BrowserRouter, Routes, Route, Link, useNavigate, parameter routing, route guards.', duration: '4 Hours', lessonsCount: 15 },
      { id: 'react-mod-11', title: 'Module 11: API Integration', description: 'Fetch, Axios, GET & POST requests, loading/error states, CRUD, architecture.', duration: '4 Hours', lessonsCount: 16 },
      { id: 'react-mod-12', title: 'Module 12: State Management', description: 'Context API, Redux basics, Redux Toolkit (store, actions, reducers, dispatch).', duration: '4 Hours', lessonsCount: 12 },
      { id: 'react-mod-13', title: 'Module 13: Styling React', description: 'CSS modules, Inline styles, Bootstrap, Tailwind CSS, Styled Components, responsive.', duration: '4 Hours', lessonsCount: 14 },
      { id: 'react-mod-14', title: 'Module 14: Real-Time Projects', description: 'Building Todo App, Weather App, Notes App, Student Management, and E-commerce UI.', duration: '4 Hours', lessonsCount: 16 },
      { id: 'react-mod-15', title: 'Module 15: Interview Preparation', description: 'Interview Q&A, cheat sheets, common errors, capstone ideas, roadmap.', duration: '4 Hours', lessonsCount: 13 },
    ],
    modules: [],
    createdAt: new Date('2026-08-08').toISOString(),
    updatedAt: new Date('2026-08-08').toISOString(),
  },
  {
    id: 'c-programming-course-id',
    title: 'C Programming',
    slug: 'c-programming',
    shortDescription: 'Complete C Programming course covering fundamentals, programming concepts, advanced C, data structures, practical programs, interview preparation, and final revision.',
    description: 'Complete C Programming course covering fundamentals, programming concepts, advanced C, data structures, practical programs, interview preparation, and final revision.',
    thumbnail: '/assets/images/c_course_thumbnail.webp',
    banner: '/assets/images/c_course_thumbnail.webp',
    category: 'Programming',
    level: 'all_levels',
    duration: '35 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['C Programming', 'Pointers', 'Dynamic Memory', 'File Handling', 'Data Structures', 'Preprocessors'],
    prerequisites: ['Basic computer knowledge'],
    learningOutcomes: [
      'Understand C fundamentals, compiler mechanics, variables and data types',
      'Master control flow, loops, functions and recursion in C',
      'Harness pointers, arrays, strings and dynamic memory allocation',
      'Implement data structures like lists, stacks, and queues, and manage files'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['c', 'programming', 'basics', 'pointers', 'data-structures'],
    enrollmentCount: 180,
    rating: 5.0,
    ratingCount: 180,
    syllabus: [
      { id: 'c-mod-1', title: 'Module 1: Introduction to C Programming', description: 'History of C, Features, Applications, C program structure, Compilation process, First C program.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-2', title: 'Module 2: Variables, Constants & Data Types', description: 'Variables, Constants, int, float, char, double, Type conversion.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-3', title: 'Module 3: Operators & Expressions', description: 'Arithmetic, Relational, Logical, Assignment, Increment/Decrement, Bitwise operators.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-4', title: 'Module 4: Input, Output & Decision-Making Statements', description: 'printf(), scanf(), if, if-else, Nested conditions.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-5', title: 'Module 5: Loops & Iteration', description: 'for, while, do-while, Nested loops, break, continue.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-6', title: 'Module 6: Functions', description: 'Function declaration, Definition, Calling, Parameters, Return values, Recursion.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-7', title: 'Module 7: Arrays', description: 'One-dimensional arrays, Two-dimensional arrays, Array traversal, Searching, Sorting.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-8', title: 'Module 8: Strings', description: 'Character arrays, String input/output, String functions, String manipulation.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-9', title: 'Module 9: Pointers', description: 'Addresses, Pointer variables, Dereferencing, Pointer arithmetic, Pointers and arrays.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-10', title: 'Module 10: Structures, Unions & Enumerations', description: 'struct, Nested structures, Array of structures, union, enum.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-11', title: 'Module 11: Dynamic Memory Allocation', description: 'Stack vs Heap, malloc(), calloc(), realloc(), free.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-12', title: 'Module 12: File Handling', description: 'File pointers, fopen(), fclose(), fprintf(), fscanf(), Reading/writing files.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-13', title: 'Module 13: Preprocessor & Advanced C', description: '#include, #define, Macros, Conditional compilation, Command-line arguments, Storage classes.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'c-mod-14', title: 'Module 14: Data Structures & C Projects', description: 'Linked Lists, Stacks, Queues, Searching, Sorting, Real-world C projects.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'c-mod-15', title: 'Module 15: Advanced C Concepts & Final Revision', description: 'Important interview questions, Coding problems, Output-based questions, Debugging, Common mistakes.', duration: '3 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-10').toISOString(),
    updatedAt: new Date('2026-08-10').toISOString(),
  },
  {
    id: 'python-through-oops-course-id',
    title: 'Python Through OOPs',
    slug: 'python-through-oops',
    shortDescription: 'Complete Python Through OOPs course covering Python fundamentals, control flow, functions, intermediate concepts, and object-oriented programming.',
    description: 'Complete Python Through OOPs course covering Python fundamentals, control flow, functions, intermediate concepts, object-oriented programming, and practical application.',
    thumbnail: '/assets/images/python_course_thumbnail.webp',
    banner: '/assets/images/python_course_thumbnail.webp',
    category: 'Programming',
    level: 'all_levels',
    duration: '35 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Python', 'OOP', 'Classes', 'Inheritance', 'Polymorphism', 'Exception Handling', 'File Handling'],
    prerequisites: ['Basic computer knowledge'],
    learningOutcomes: [
      'Understand Python fundamentals, variables, and data types',
      'Master control flow, conditional statements, and loops in Python',
      'Harness functions, modules, packages, and exception handling',
      'Implement object-oriented programming concept pillars (encapsulation, inheritance, polymorphism, abstraction) and projects'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['python', 'programming', 'basics', 'oop', 'object-oriented'],
    enrollmentCount: 180,
    rating: 5.0,
    ratingCount: 180,
    syllabus: [
      { id: 'python-mod-1', title: 'Module 1: Introduction to Python', description: 'Python features, history, environment setup, syntax, comments, keywords, case-sensitivity, and indentation.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-2', title: 'Module 2: Variables & Data Types', description: 'Variables assignment, identifiers rules, dynamic typing, numeric/text/boolean types, and mutability vs immutability.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-3', title: 'Module 3: Operators', description: 'Arithmetic, comparison, assignment, logical short-circuit, bitwise, membership, identity, and precedence rules.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-4', title: 'Module 4: Input, Output & Basic Programs', description: 'Input casting, print sep/end formatting, f-strings, swapping, digit extracting, and time/interest scripts.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-5', title: 'Module 5: Conditional Statements', description: 'If-elif-else branches, nesting, conditional expressions (ternary), truthy/falsy objects, and range/ATM checks.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-6', title: 'Module 6: Loops', description: 'For, while loops, range step sequences, loop-else blocks, break/continue, pattern printing, and prime checkers.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-7', title: 'Module 7: Strings', description: 'String index positive/negative, slicing, immutability, built-in string methods, checks, and formatting.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-8', title: 'Module 8: Python Collections', description: 'Lists, tuples, sets, dictionaries definitions, methods, differences, list comprehensions, and nested collections.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-9', title: 'Module 9: Functions', description: 'Defining functions, parameters vs arguments, return value, default params, *args, **kwargs, scope, recursion, and lambdas.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-10', title: 'Module 10: Modules, Packages & Exception Handling', description: 'Modules import syntax, packages directory structures, try-except-else-finally blocks, raise exceptions, and asserts.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-11', title: 'Module 11: File Handling', description: 'File streams open modes, read, readline, write, append, with context managers, seek/tell pointers, and CSV.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'python-mod-12', title: 'Module 12: OOP Fundamentals', description: 'Classes, object instances, __init__ constructor, self parameter, instance vs class attributes, methods, and dunders.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-13', title: 'Module 13: Four Pillars of OOP', description: 'Encapsulation, inheritance, polymorphism, abstraction, access qualifiers, getters/setters, super(), and abstract base classes.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-14', title: 'Module 14: Advanced OOP in Python', description: 'Inheritance types, MRO search order algorithm, Diamond problem, class methods, static methods, and operator overloading.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'python-mod-15', title: 'Module 15: Intermediate Python & OOP Project', description: 'Iterators, generators, decorators, map/filter/reduce lambdas, zip/enumerate, type hints, and student management project.', duration: '3 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-11').toISOString(),
    updatedAt: new Date('2026-08-11').toISOString(),
  },
  {
    id: 'java-through-oops-course-id',
    title: 'Java Through OOPs',
    slug: 'java-through-oops',
    shortDescription: 'Complete Java Through OOPs course covering Java fundamentals, core Java, OOPs main section, intermediate Java, and practice & interview preparation.',
    description: 'Complete Java Through OOPs course covering Java fundamentals, core Java, OOPs main section, intermediate Java, and practice & interview preparation.',
    thumbnail: '/assets/images/java_course_thumbnail.webp',
    banner: '/assets/images/java_course_thumbnail.webp',
    category: 'Programming',
    level: 'all_levels',
    duration: '35 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Java', 'OOP', 'Classes', 'Inheritance', 'Polymorphism', 'Interfaces', 'Collections', 'Exceptions'],
    prerequisites: ['Basic computer knowledge'],
    learningOutcomes: [
      'Understand Java fundamentals, JVM/JRE/JDK differences, variables and data types',
      'Master core Java, loops, methods, arrays, strings and exception handling',
      'Implement Object-Oriented Programming pillars (encapsulation, inheritance, polymorphism, abstraction) and interfaces',
      'Harness Collections framework, wrapper classes, generics, file handling and build projects'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['java', 'programming', 'basics', 'oop', 'object-oriented'],
    enrollmentCount: 180,
    rating: 5.0,
    ratingCount: 180,
    syllabus: [
      { id: 'java-mod-1', title: 'Module 1 — Introduction to Java', description: 'What is Java, features, JDK vs JRE vs JVM, compilation flow, syntax, and hello world.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-2', title: 'Module 2 — Variables & Data Types', description: 'Primitive and reference variables, type casting (widening and narrowing), final constants, and naming conventions.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-3', title: 'Module 3 — Operators', description: 'Arithmetic, relational, logical, assignment, unary, ternary, bitwise operators, and expressions precedence.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-4', title: 'Module 4 — Input & Output', description: 'System.out printing methods, printf format specifiers, reading keyboard input with Scanner class.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-5', title: 'Module 5 — Conditional Statements', description: 'Control flow branches: if-else ladders, nested evaluations, switch statements, and fall-through checks.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-6', title: 'Module 6 — Loops', description: 'Count-controlled and condition-controlled loops (for, while, do-while), loop controls, and pattern logic.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-7', title: 'Module 7 — Arrays', description: 'Single and multi-dimensional array indices, array length properties, search queries, and bubble sorting.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-8', title: 'Module 8 — Strings', description: 'String pool memory references, string immutability characteristics, character extraction, checks, and StringBuilder.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-9', title: 'Module 9 — Methods', description: 'Designing reusable modular methods, parameters configuration, method overloading, and recursion functions.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-10', title: 'Module 10 — Exception Handling', description: 'Exceptions vs severe errors, try-catch-finally architectures, custom exception classes, and throwable trees.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-11', title: 'Module 11 — Packages & Access Modifiers', description: 'Class path packaging, package importing conventions, and scope protection keywords.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-12', title: 'Module 12 — Classes & Objects', description: 'Object instantiations, memory heap allocations, constructor functions, variables, and this reference.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'java-mod-13', title: 'Module 13 — Encapsulation', description: 'Restricting direct updates of class variables, public access helpers, and setting up input validators.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-14', title: 'Module 14 — Inheritance', description: 'Extending attributes and methods, single vs hierarchical inheritance, parent variables mapping, and super constructor calls.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-15', title: 'Module 15 — Polymorphism', description: 'Different shapes: compile-time overloading, dynamic runtime overriding, upcasting class instances, and dynamic method dispatch.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-16', title: 'Module 16 — Abstraction', description: 'Abstract templates, abstract method rules, concrete subclasses structures, and class instantiation blocks.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-17', title: 'Module 17 — Interfaces', description: 'Interface contracts, keyword interface, implementing multiple parent interfaces, final variables, and default methods.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-18', title: 'Module 18 — Collections Framework', description: 'Standard collections framework structure: dynamic ArrayList, LinkedList, unique HashSet, and HashMap.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-19', title: 'Module 19 — Wrapper Classes & Generics', description: 'Primitives wrapper objects (Integer, Character), auto-conversion boxing/unboxing, generic class variables, and wildcards.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-20', title: 'Module 20 — File Handling', description: 'Disk data reader and writer streams, line buffering, and try-with-resources safe stream locks.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-21', title: 'Module 21 — Important Java Concepts', description: 'Static modifiers, final keywords, super pointer scopes, Object parent methods (toString, equals, hashCode).', duration: '2 Hours', lessonsCount: 1 },
      { id: 'java-mod-22', title: 'Module 22 — Java Coding Problems', description: 'Practical logical programs: even/odd, factorials, array loops search, bubble sort code blocks, and palindromes.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'java-mod-23', title: 'Module 23 — OOP Mini Project', description: 'Polymorphic transaction application. Creating Payment interface and UPI/Card implementations.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'java-mod-24', title: 'Module 24 — Java & OOP Interview Questions', description: 'Interview preps. Essential questions on structural differences, static methods limitations, and checked exceptions.', duration: '3 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-11').toISOString(),
    updatedAt: new Date('2026-08-11').toISOString(),
  },
  {
    id: 'javascript-mastery',
    title: 'JavaScript',
    slug: 'javascript',
    shortDescription: 'Learn modern JavaScript including variables, functions, arrays, objects, ES6+, asynchronous programming, promises, modules and browser APIs.',
    description: 'Learn modern JavaScript including variables, functions, arrays, objects, ES6+, asynchronous programming, promises, modules and browser APIs.',
    thumbnail: 'https://images.unsplash.com/photo-1579468118864-1b9ea3c0db4a?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1579468118864-1b9ea3c0db4a?auto=format&fit=crop&w=800&q=80',
    category: 'Web Development',
    level: 'all_levels',
    duration: '25 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['JavaScript', 'ES6+', 'Async/Await', 'DOM Manipulation', 'Event Loop', 'Fetch API', 'Promises'],
    prerequisites: ['Basic computer literacy', 'Basic HTML/CSS understanding'],
    learningOutcomes: [
      'Master core JavaScript fundamentals, variables, and data structures',
      'Understand lexical scope, closures, prototypes, and ES6+ syntax',
      'Manipulate the DOM dynamically and handle browser events',
      'Work with Asynchronous JavaScript, Promises, and REST API fetching'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['javascript', 'js', 'frontend', 'es6', 'webdev'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 0,
    syllabus: [
      { id: 'js-mod-1', title: 'Module 1: JavaScript Fundamentals & Syntax', description: 'What is JS, runtime environments, script tags, console, and execution context.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'js-mod-2', title: 'Module 2: Variables, Data Types & Operators', description: 'let, const, var, primitives vs objects, coercion, arithmetic and logical operators.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'js-mod-3', title: 'Module 3: Control Flow & Functions', description: 'Conditionals, loops, function declarations, expressions, arrow functions, and scope.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'js-mod-4', title: 'Module 4: Arrays & Object Manipulation', description: 'Array methods (map, filter, reduce), object destructuring, spread, and rest.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'js-mod-5', title: 'Module 5: DOM & Browser Event Handling', description: 'Selecting elements, modifying attributes, event listeners, and delegation.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'js-mod-6', title: 'Module 6: Asynchronous JavaScript & Promises', description: 'Event loop, callback queue, Promises, async/await, and Fetch API.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'js-mod-7', title: 'Module 7: Modern ES6+ Features & Modules', description: 'Import/export modules, template literals, optional chaining, and nullish coalescing.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'js-mod-8', title: 'Module 8: Object-Oriented JS & Prototypes', description: 'Classes, constructors, inheritance, prototype chain, and this keyword.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'js-mod-9', title: 'Module 9: Practical JavaScript Projects', description: 'Interactive Quiz app, Weather Dashboard, and Task Management system.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'js-mod-10', title: 'Module 10: JavaScript Interview Mastery', description: 'Hoisting, closures, currying, event bubbling, and top technical interview Q&A.', duration: '2 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-12').toISOString(),
    updatedAt: new Date('2026-08-12').toISOString(),
  },
  {
    id: 'nodejs-backend-development',
    title: 'Node.js',
    slug: 'nodejs',
    shortDescription: 'Learn backend development with Node.js, Express, REST APIs, authentication, middleware, databases and production backend patterns.',
    description: 'Learn backend development with Node.js, Express, REST APIs, authentication, middleware, databases and production backend patterns.',
    thumbnail: 'https://images.unsplash.com/photo-1627398242454-45a1465c2479?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1627398242454-45a1465c2479?auto=format&fit=crop&w=800&q=80',
    category: 'Backend Development',
    level: 'intermediate',
    duration: '28 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Node.js', 'Express.js', 'REST APIs', 'JWT Authentication', 'MongoDB & SQL', 'Middleware Architecture', 'Error Handling'],
    prerequisites: ['Solid JavaScript fundamentals', 'Basic HTTP knowledge'],
    learningOutcomes: [
      'Understand the Node.js runtime, Event Loop, and non-blocking I/O architecture',
      'Build robust RESTful API servers using Express.js and middleware',
      'Implement secure user authentication with JWT and bcrypt',
      'Connect databases and deploy production-ready backend applications'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['nodejs', 'backend', 'express', 'api', 'javascript'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 0,
    syllabus: [
      { id: 'node-mod-1', title: 'Module 1: Introduction to Node.js & V8 Engine', description: 'Node runtime, V8 architecture, REPL, and executing scripts.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'node-mod-2', title: 'Module 2: Node Modules, NPM & File System', description: 'CommonJS vs ES Modules, fs module, path, and package management.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-3', title: 'Module 3: Asynchronous Programming & Event Loop', description: 'Event emitter, buffer, streams, and non-blocking I/O lifecycle.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-4', title: 'Module 4: Express.js Framework & Routing', description: 'Express setup, routing, URL parameters, and query strings.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-5', title: 'Module 5: Middleware & Request Processing', description: 'Built-in, third-party, and custom middleware patterns.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-6', title: 'Module 6: RESTful API Design & Validation', description: 'HTTP verbs, status codes, JSON responses, and input validation with Zod/Joi.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-7', title: 'Module 7: Database Integration (SQL & MongoDB)', description: 'Connecting PostgreSQL and MongoDB, ORMs, and CRUD operations.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-8', title: 'Module 8: Authentication, Authorization & JWT', description: 'Password hashing with bcrypt, JWT token generation, and protected routes.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'node-mod-9', title: 'Module 9: Error Handling, Logging & Security', description: 'Global error handlers, Winston/Morgan logging, CORS, Helmet, and rate limiting.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'node-mod-10', title: 'Module 10: Production Backend Project & Deployment', description: 'Building and deploying a production-ready E-commerce REST API backend.', duration: '3 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-13').toISOString(),
    updatedAt: new Date('2026-08-13').toISOString(),
  },
  {
    id: 'data-structures-and-algorithms',
    title: 'Data Structures & Algorithms',
    slug: 'data-structures-and-algorithms',
    shortDescription: 'Learn arrays, linked lists, stacks, queues, trees, graphs, sorting, searching, recursion and algorithmic problem solving.',
    description: 'Learn arrays, linked lists, stacks, queues, trees, graphs, sorting, searching, recursion and algorithmic problem solving.',
    thumbnail: 'https://images.unsplash.com/photo-1509228468518-180dd4864904?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1509228468518-180dd4864904?auto=format&fit=crop&w=800&q=80',
    category: 'Computer Science',
    level: 'intermediate',
    duration: '40 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['Arrays & Strings', 'Linked Lists', 'Stacks & Queues', 'Binary Trees', 'Graphs & Traversal', 'Sorting & Searching', 'Dynamic Programming'],
    prerequisites: ['Proficiency in at least one programming language (C, Java, Python, or JavaScript)'],
    learningOutcomes: [
      'Analyze time and space complexity using Big-O notation',
      'Master core linear and non-linear data structures from scratch',
      'Implement key searching, sorting, and graph traversal algorithms',
      'Solve complex algorithmic problems for technical interviews'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['dsa', 'algorithms', 'datastructures', 'interviews', 'problemsolving'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 0,
    syllabus: [
      { id: 'dsa-mod-1', title: 'Module 1: Algorithm Analysis & Big-O Notation', description: 'Time complexity, space complexity, asymptotic notation, and analysis.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-2', title: 'Module 2: Arrays & Two-Pointer Techniques', description: 'Array manipulations, sliding window, prefix sums, and binary search.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-3', title: 'Module 3: Linked Lists (Singly & Doubly)', description: 'Node structure, insertion, deletion, reversal, cycle detection, and merge.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-4', title: 'Module 4: Stacks & Queues', description: 'LIFO/FIFO principles, balanced parentheses, monotonic stack, and circular queue.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-5', title: 'Module 5: Recursion & Backtracking', description: 'Base cases, recursive trees, permutations, subsets, and N-Queens problem.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-6', title: 'Module 6: Sorting & Searching Algorithms', description: 'Merge sort, quick sort, heap sort, linear search, and binary search variants.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-7', title: 'Module 7: Binary Trees & BST', description: 'Tree traversals (Inorder, Preorder, Postorder, Level order), BST ops, and LCA.', duration: '5 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-8', title: 'Module 8: Heaps & Priority Queues', description: 'Min-heap, max-heap, heapify algorithm, and Top-K elements problems.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-9', title: 'Module 9: Graphs & Graph Traversals', description: 'Adjacency list/matrix, BFS, DFS, Dijkstra shortest path, and topological sort.', duration: '5 Hours', lessonsCount: 1 },
      { id: 'dsa-mod-10', title: 'Module 10: Dynamic Programming & Greedy Algorithms', description: 'Memoization, tabulation, knapsack problem, LCS, and greedy optimization.', duration: '5 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-14').toISOString(),
    updatedAt: new Date('2026-08-14').toISOString(),
  },
  {
    id: 'web-development-fundamentals',
    title: 'Web Development',
    slug: 'web-development',
    shortDescription: 'Learn HTML, CSS and JavaScript fundamentals and build responsive modern web applications.',
    description: 'Learn HTML, CSS and JavaScript fundamentals and build responsive modern web applications.',
    thumbnail: 'https://images.unsplash.com/photo-1547658719-da2b51169166?auto=format&fit=crop&w=800&q=80',
    banner: 'https://images.unsplash.com/photo-1547658719-da2b51169166?auto=format&fit=crop&w=800&q=80',
    category: 'Web Development',
    level: 'beginner',
    duration: '30 Hours',
    language: 'English',
    price: 199,
    instructor: {
      id: 'inst_kaizen',
      name: 'Kaizen Q Team',
      role: 'Senior Technical Instructor',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
    },
    skills: ['HTML5 Semantic Elements', 'CSS3 Flexbox & Grid', 'Responsive Web Design', 'JavaScript Interactivity', 'Git & Deployment', 'Web Accessibility'],
    prerequisites: ['No prior programming experience required'],
    learningOutcomes: [
      'Write clean, accessible, and semantic HTML5 documents',
      'Design modern, responsive user interfaces with CSS3, Flexbox, and Grid',
      'Add dynamic client-side interactivity using modern JavaScript',
      'Build and deploy complete real-world responsive website projects'
    ],
    status: 'published',
    visibility: 'public',
    featured: true,
    tags: ['webdevelopment', 'html', 'css', 'javascript', 'frontend', 'responsive'],
    enrollmentCount: 0,
    rating: 5.0,
    ratingCount: 0,
    syllabus: [
      { id: 'web-mod-1', title: 'Module 1: Introduction to Web Development', description: 'How the Web works, browsers, servers, HTTP, and developer tools.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'web-mod-2', title: 'Module 2: HTML5 Semantic Structure & Forms', description: 'Tags, semantic elements, tables, media elements, and accessible forms.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'web-mod-3', title: 'Module 3: CSS3 Styling & Box Model', description: 'Selectors, box model, margins, padding, borders, colors, and typography.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'web-mod-4', title: 'Module 4: Responsive Design with Flexbox & Grid', description: 'Flex container, flex items, CSS Grid layouts, and media queries.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'web-mod-5', title: 'Module 5: CSS Animations & Modern Layouts', description: 'Transitions, keyframe animations, glassmorphism, and modern UI tokens.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'web-mod-6', title: 'Module 6: JavaScript for Web Interactivity', description: 'DOM manipulation, click events, form validation, and interactive menus.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'web-mod-7', title: 'Module 7: Working with Web APIs & Data Fetching', description: 'Fetch API, async/await, JSON parsing, and displaying remote data.', duration: '3 Hours', lessonsCount: 1 },
      { id: 'web-mod-8', title: 'Module 8: Building a Real-World Website Project', description: 'End-to-end multi-page responsive company landing page project.', duration: '4 Hours', lessonsCount: 1 },
      { id: 'web-mod-9', title: 'Module 9: Web Performance & SEO Optimization', description: 'Lighthouse scoring, image optimization, meta tags, and accessibility.', duration: '2 Hours', lessonsCount: 1 },
      { id: 'web-mod-10', title: 'Module 10: Hosting, Deployment & Portfolio Building', description: 'Deploying with Netlify/Vercel, custom domains, and portfolio presentation.', duration: '2 Hours', lessonsCount: 1 }
    ],
    modules: [],
    createdAt: new Date('2026-08-15').toISOString(),
    updatedAt: new Date('2026-08-15').toISOString(),
  }
];

export interface EnrollmentRecord {
  courseId: string;
  progress: number;
  enrolledAt: string;
}

export interface CourseProgressCheckpoint {
  courseId: string;
  progressPercent: number;
  lastModuleIdx: number;
  lastLessonIdx: number;
  lastSubtopicIdx: number;
  lastSubtopicTitle?: string;
  /** Lesson/unit id in CourseLearningLayout, so resume works on a new device. */
  lastLessonId?: string;
  lastSubtopicId?: string;
  completedSubtopics: string[];
  completedModules: number[];
  inProgressSubtopics?: string[];
  lastUpdated: string;
}

/** Progress is always a finite 0-100 number (never NaN, never >100). */
export function clampProgressPercent(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function uniqStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((v) => String(v)).filter(Boolean))];
}

function uniqNumbers(values: unknown): number[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v >= 0))];
}

function normalizeCourseToICourse(c: any): ICourse {
  const instructorObj = typeof c.instructor === 'object' && c.instructor !== null
    ? {
        id: c.instructor.id || 'instructor-kaizen-q',
        name: c.instructor.name || 'Kaizen Q Team',
        role: c.instructor.role || 'Senior Technical Instructor',
        avatar: c.instructor.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
      }
    : {
        id: 'inst_default',
        name: typeof c.instructor === 'string' ? c.instructor : 'Kaizen Q Team',
        role: c.role || 'Senior Technical Instructor',
        avatar: c.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
      };

  let normalizedStatus: CourseStatus = 'published';
  if (c.published === false) {
    normalizedStatus = 'draft';
  } else if (c.status) {
    const s = String(c.status).toLowerCase();
    if (s === 'published') normalizedStatus = 'published';
    else if (s === 'draft') normalizedStatus = 'draft';
    else if (s === 'archived') normalizedStatus = 'archived';
  }

  let normalizedLevel: CourseLevel = 'all_levels';
  if (c.level) {
    const l = String(c.level).toLowerCase();
    if (l.includes('begin') && l.includes('adv')) normalizedLevel = 'all_levels';
    else if (l.includes('all')) normalizedLevel = 'all_levels';
    else if (l.includes('begin')) normalizedLevel = 'beginner';
    else if (l.includes('inter')) normalizedLevel = 'intermediate';
    else if (l.includes('adv')) normalizedLevel = 'advanced';
    else if (['beginner', 'intermediate', 'advanced', 'all_levels'].includes(l)) normalizedLevel = l as CourseLevel;
  }

  let syllabusArray: any[] = [];
  if (c.modules && Array.isArray(c.modules) && c.modules.length > 0) {
    syllabusArray = c.modules.map((m: any) => ({
      id: m.id,
      title: m.title,
      description: m.description || '',
      lessonsCount: m.topics ? m.topics.reduce((acc: number, t: any) => acc + (t.learningUnits ? t.learningUnits.length : (t.units ? t.units.length : 0)), 0) : (m.lessons ? m.lessons.length : 1),
      duration: m.duration || '4 hours'
    }));
  } else if (Array.isArray(c.syllabus) && c.syllabus.length > 0) {
    syllabusArray = c.syllabus.map((item: any, idx: number) => {
      if (typeof item === 'string') {
        return {
          id: `m${idx + 1}`,
          title: item,
          description: '',
          lessonsCount: 1,
          duration: '3 Hours',
        };
      }
      return item;
    });
  } else if (c.title === 'Git & GitHub Mastery') {
    syllabusArray = [
      { id: 'git-mod-1', title: 'Module 1: Introduction to Version Control, Git & GitHub', description: 'Introduction to Version Control, Git & GitHub', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-2', title: 'Module 2: Installing Git and Initial Configuration', description: 'Installing Git and Initial Configuration', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-3', title: 'Module 3: Git Repository Fundamentals', description: 'Git Repository Fundamentals', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-4', title: 'Module 4: Basic Git Commands', description: 'Basic Git Commands', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-5', title: 'Module 5: Branching and Merging', description: 'Branching and Merging', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-6', title: 'Module 6: GitHub Basics', description: 'GitHub Basics', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-7', title: 'Module 7: Remote Repository Management', description: 'Remote Repository Management', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-8', title: 'Module 8: Git Collaboration', description: 'Git Collaboration', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-9', title: 'Module 9: Advanced Git Commands', description: 'Advanced Git Commands', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-10', title: 'Module 10: Git Internals', description: 'Git Internals', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-11', title: 'Module 11: GitHub Features', description: 'GitHub Features', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-12', title: 'Module 12: Git Best Practices', description: 'Git Best Practices', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-13', title: 'Module 13: Real-World Git Workflow', description: 'Real-World Git Workflow', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-14', title: 'Module 14: Git & GitHub Projects', description: 'Git & GitHub Projects', duration: '1 Hour', lessonsCount: 1 },
      { id: 'git-mod-15', title: 'Module 15: Git & GitHub Interview Preparation', description: 'Git & GitHub Interview Preparation', duration: '1 Hour', lessonsCount: 1 }
    ];
  } else {
    syllabusArray = [
      {
        id: 'm1',
        title: 'Module 1: Fundamental Concepts & Environment Setup',
        description: '',
        lessonsCount: 4,
        duration: '8 Hours',
      },
    ];
  }

  const getSmartThumbnail = (title?: string, category?: string) => {
    const t = (title || '').toLowerCase();
    const cat = (category || '').toLowerCase();
    if (t.includes('c programming') || t.includes('c language') || t === 'c') return '/assets/images/c_course_thumbnail.webp';
    if (t.includes('linux') || cat.includes('linux')) return '/assets/images/linux_course_thumbnail.webp';
    if (t.includes('git') || cat.includes('git') || t.includes('github')) return '/assets/images/github_course_banner.webp';
    if (t.includes('ai') || cat.includes('ai') || t.includes('machine learning') || t.includes('llm')) return 'https://images.unsplash.com/photo-1677442136019-21780efad99a?auto=format&fit=crop&w=800&q=80';
    if (t.includes('devops') || cat.includes('devops') || t.includes('cloud') || t.includes('docker')) return 'https://images.unsplash.com/photo-1667372393119-3d4c48d07fc9?auto=format&fit=crop&w=800&q=80';
    if (t.includes('react') || t.includes('web') || t.includes('javascript') || t.includes('frontend')) return 'https://images.unsplash.com/photo-1633356122544-f134324a6cee?auto=format&fit=crop&w=800&q=80';
    if (t.includes('java-through-oops') || t.includes('java') || t.includes('oop')) return '/assets/images/java_course_thumbnail.webp';
    if (t.includes('python')) return '/assets/images/python_course_thumbnail.webp';
    return 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=800&q=80';
  };

  const courseTitle = c.title || 'Untitled Technical Course';
  const courseCategory = c.category || 'Linux & Systems';

  // Support multiple naming conventions from API / Firestore (thumbnail, thumbnailUrl, image, imageUrl, banner, coverImage)
  const rawThumb = c.thumbnail || c.thumbnailUrl || c.image || c.imageUrl || c.banner || c.coverImage;
  let courseThumbnail = (rawThumb && typeof rawThumb === 'string' && rawThumb.trim() !== '' && !rawThumb.includes('placeholder'))
    ? rawThumb
    : getSmartThumbnail(courseTitle, courseCategory);

  if (String(c.id) === 'c-programming-course-id' || courseTitle.toLowerCase().includes('c programming')) {
    courseThumbnail = '/assets/images/c_course_thumbnail.webp';
  }

  if (String(c.id) === 'python-through-oops-course-id' || courseTitle.toLowerCase().includes('python')) {
    courseThumbnail = '/assets/images/python_course_thumbnail.webp';
  }

  if (String(c.id) === 'java-through-oops-course-id' || courseTitle.toLowerCase().includes('java')) {
    courseThumbnail = '/assets/images/java_course_thumbnail.webp';
  }

  const rawDesc = c.description || c.fullDescription || c.shortDescription || c.overview || 'Enterprise technical course with hands-on labs.';
  const rawShortDesc = c.shortDescription || c.description?.slice(0, 160) || c.fullDescription?.slice(0, 160) || 'Comprehensive technical curriculum with practical exercises.';

  if (typeof import.meta !== 'undefined' && import.meta?.env?.DEV) {
    if (!c.description && !c.fullDescription) {
      console.warn(`[CourseDataAudit] Course "${courseTitle}" (${c.id}) is missing a description. Using graceful fallback.`);
    }
    if (!c.thumbnail && !c.thumbnailUrl && !c.image) {
      console.warn(`[CourseDataAudit] Course "${courseTitle}" (${c.id}) is missing a thumbnail. Using smart category fallback.`);
    }
  }

  const id = String(c.id || c.courseId || '');
  const slug = c.slug || c.title?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `course-${c.id}`;

  const defaultPrice =
    (DEFAULT_COURSE_PRICES as any)[id] ??
    (DEFAULT_COURSE_PRICES as any)[slug] ??
    (DEFAULT_COURSE_PRICES as any)[String(slug).toLowerCase().trim()] ??
    (DEFAULT_COURSE_PRICES as any)[String(id).toLowerCase().trim()] ??
    0;

  const rawPrice = typeof c.price === 'number' ? c.price : undefined;
  const price = (rawPrice !== undefined && rawPrice > 0)
    ? rawPrice
    : (defaultPrice > 0 ? defaultPrice : (rawPrice !== undefined ? rawPrice : 0));

  return {
    id: String(c.id),
    title: courseTitle,
    slug,
    shortDescription: rawShortDesc,
    description: rawDesc,
    thumbnail: courseThumbnail,
    banner: c.banner || courseThumbnail,
    category: courseCategory,
    level: normalizedLevel,
    duration: c.duration || '20 hrs',
    language: c.language || 'English',
    price,
    instructor: instructorObj,
    skills: Array.isArray(c.skills) ? c.skills : [],
    prerequisites: Array.isArray(c.prerequisites) ? c.prerequisites : [],
    learningOutcomes: Array.isArray(c.learningOutcomes) ? c.learningOutcomes : [],
    status: normalizedStatus,
    visibility: c.visibility || 'public',
    featured: Boolean(c.featured),
    tags: Array.isArray(c.tags) ? c.tags : [],
    enrollmentCount: typeof c.enrollmentCount === 'number' ? c.enrollmentCount : Number(c.students || 0),
    rating: typeof c.rating === 'number' ? c.rating : 5.0,
    ratingCount: typeof c.ratingCount === 'number' ? c.ratingCount : (typeof c.reviews === 'number' ? c.reviews : 1),
    syllabus: syllabusArray,
    modules: normalizeCourseModulesForDisplay(Array.isArray(c.modules) ? c.modules : []),
    createdAt: c.createdAt || new Date().toISOString(),
    updatedAt: c.updatedAt || new Date().toISOString(),
    // Kept through edits, so a saved change is not mistaken for old content.
    ...(Number(c.contentVersion ?? c.content_version) ? { contentVersion: Number(c.contentVersion ?? c.content_version) } : {}),
  };
}

const CANONICAL_COURSE_IDS = new Set([
  'c-programming-course-id',
  'c-programming',
  'course_linux_101',
  'linux-systems-administration-mastery',
  'data-structures-and-algorithms',
  'database-management-system',
  'dbms-beginner-to-advanced',
  'git-github-mastery',
  'git-github-mastery-course-id',
  'java-through-oops-course-id',
  'java-through-oops',
  'javascript-mastery',
  'javascript',
  'kubernetes-complete-course-beginner-to-advanced',
  'kubernetes-complete-course',
  'nodejs-backend-development',
  'nodejs',
  'python-through-oops-course-id',
  'python-through-oops',
  'react-js-complete-course',
  'web-development-fundamentals',
  'web-development',
]);

const isRemovedMockCourse = (c: any): boolean => {
  if (!c) return true;
  const id = String(c.id || '').toLowerCase();
  const slug = String(c.slug || '').toLowerCase();
  const title = String(c.title || c.name || '').toLowerCase();

  // Explicitly protect all canonical courses
  if (CANONICAL_COURSE_IDS.has(id) || CANONICAL_COURSE_IDS.has(slug)) return false;

  const removedIds = [
    '5km8arpoxsxwwh9rv10a',
    'bhwapykpeomfgix9i7bs',
    'ehlvc9v4fltzgqn8pmun',
    'lroh8uy83ipsdbwcnt0x',
    'rgccswnxvbxp6ozyj1ca',
    'sad7povfypghix8yu0kf',
    'tefmkyytrokoyshnaaax',
    'wvwuw4g790fpgizorsgz',
    'pcpsy9xhdouqslnnl0ka',
    'grrklkyoybmzf8grlydr',
    'hsmrd2bmu6hql8wzt2q1',
    'tdkyifwuabhnekcshzxpr',
    'gm7xthfy9s00jetjpilf',
    'vqevk2bvepsk5ksecup',
    'ycy651t3jrhkxjedgkt',
    'course_ai_llm_202',
    'course_devops_303'
  ];

  if (removedIds.includes(id)) return true;
  if (title.includes('untitled')) return true;
  if (title.includes('react from zero to hero') || slug === 'react-from-zero-to-hero') return true;
  if (title === 'linux essentials' || slug === 'linux-essentials') return true;
  if (title === 'ai fundamentals' || slug === 'ai-fundamentals') return true;
  if (title === 'docker & kubernetes' || slug === 'docker-kubernetes') return true;

  // Filter auto-generated IDs with mock/dummy titles
  if (/^[A-Za-z0-9]{20}$/.test(id) && (!c.modules || c.modules.length === 0)) return true;

  return false;
};

const getAuthHeadersAsync = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    let token =
      localStorage.getItem('shaivika_auth_token') ||
      localStorage.getItem('token');
    try {
      if (firebaseAuth?.currentUser) {
        const fresh = await firebaseAuth.currentUser.getIdToken();
        if (fresh) {
          token = fresh;
          localStorage.setItem('shaivika_auth_token', fresh);
          localStorage.setItem('token', fresh);
        }
      }
    } catch {}
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const rawUser = localStorage.getItem('shaivika_user');
    if (rawUser) {
      try {
        const u = JSON.parse(rawUser);
        if (u.uid) headers['x-user-id'] = u.uid;
        if (u.role) headers['x-user-role'] = u.role;
        if (u.email) headers['x-user-email'] = u.email;
        if (u.name || u.displayName) headers['x-user-name'] = u.name || u.displayName;
      } catch {}
    }
  } catch {}
  return headers;
};

export const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token =
    localStorage.getItem('shaivika_auth_token') ||
    localStorage.getItem('token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

class CourseService {
  private localCacheKey = 'shaivika_courses_cache_v2';
  private enrollmentsKey = 'shaivika_user_enrollments';
  private checkpointKey = 'shaivika_user_checkpoint';
  private getCoursesCache: Map<string, { data: CoursePaginationResult; expiry: number }> = new Map();
  private courseDetailsCache: Map<string, { data: ICourse; expiry: number; version?: number }> = new Map();
  private lessonContentCache: Map<string, { data: any; expiry: number; revision: number }> = new Map();

  private mergeCourseModules(defModules?: any[], cachedModules?: any[]): any[] {
    if (!defModules || defModules.length === 0) return cachedModules || [];
    if (!cachedModules || cachedModules.length === 0) return defModules;

    const resultModules: any[] = [];
    const processedCachedModIds = new Set<string>();

    defModules.forEach((defMod) => {
      const cachedMod = cachedModules.find((m) => m.id === defMod.id);
      if (!cachedMod) {
        resultModules.push(defMod);
        return;
      }
      processedCachedModIds.add(cachedMod.id);

      const resultTopics: any[] = [];
      const processedCachedTopicIds = new Set<string>();

      (defMod.topics || []).forEach((defTopic: any) => {
        const cachedTopic = cachedMod.topics?.find((t: any) => t.id === defTopic.id);
        if (!cachedTopic) {
          resultTopics.push(defTopic);
          return;
        }
        processedCachedTopicIds.add(cachedTopic.id);

        const resultUnits: any[] = [];
        const processedCachedUnitIds = new Set<string>();

        (defTopic.learningUnits || []).forEach((defUnit: any) => {
          const cachedUnit = cachedTopic.learningUnits?.find((u: any) => u.id === defUnit.id);
          if (!cachedUnit) {
            resultUnits.push(defUnit);
            return;
          }
          processedCachedUnitIds.add(cachedUnit.id);

          // Preserve user changes on existing unit (defUnit is baseline, cachedUnit has edits)
          resultUnits.push({
            ...defUnit,
            ...cachedUnit,
          });
        });

        // Retain any new learning units added by user in this topic
        (cachedTopic.learningUnits || []).forEach((cachedUnit: any) => {
          if (!processedCachedUnitIds.has(cachedUnit.id)) {
            resultUnits.push(cachedUnit);
          }
        });

        // Preserve topic user edits + merged units
        resultTopics.push({
          ...defTopic,
          ...cachedTopic,
          learningUnits: resultUnits,
        });
      });

      // Retain any new topics added by user in this module
      (cachedMod.topics || []).forEach((cachedTopic: any) => {
        if (!processedCachedTopicIds.has(cachedTopic.id)) {
          resultTopics.push(cachedTopic);
        }
      });

      // Preserve module user edits + merged topics
      resultModules.push({
        ...defMod,
        ...cachedMod,
        topics: resultTopics,
      });
    });

    // Retain any new modules added by user in this course
    cachedModules.forEach((cachedMod) => {
      if (!processedCachedModIds.has(cachedMod.id)) {
        resultModules.push(cachedMod);
      }
    });

    return resultModules;
  }

  normalizeCourseToICourse(c: any): ICourse {
    return normalizeCourseToICourse(c);
  }

  private getStoredCourses(): ICourse[] {
    const mergedList: ICourse[] = [];
    const idSet = new Set<string>();

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('shaivika_courses_data');
      } catch {}
    }

    const cachedData = typeof window !== 'undefined' ? localStorage.getItem(this.localCacheKey) : null;
    if (cachedData) {
      try {
        const parsed = JSON.parse(cachedData);
        if (Array.isArray(parsed)) {
          for (const c of parsed) {
            if (isRemovedMockCourse(c)) continue;
            const normalized = this.normalizeCourseToICourse(c);
            if (!idSet.has(normalized.id)) {
              mergedList.push(normalized);
              idSet.add(normalized.id);
            }
          }
        }
      } catch (e) {
        console.warn('Error parsing shaivika_courses_cache_v2:', e);
      }
    }

    return mergedList.filter((c) => !isRemovedMockCourse(c));
  }

  private saveStoredCourses(courses: ICourse[]): void {
    try {
      localStorage.setItem(this.localCacheKey, JSON.stringify(courses));
    } catch (e) {
      try {
        const summary = courses.map((c) => ({
          ...c,
          modules: (c.modules || []).map((m) => ({
            id: m.id,
            moduleId: m.moduleId,
            title: m.title,
            duration: m.duration,
            order: m.order,
            orderIndex: m.orderIndex,
            lessons: (m.lessons || []).map((l: any) => ({
              id: l.id,
              lessonId: l.lessonId,
              moduleId: l.moduleId,
              title: l.title,
              duration: l.duration,
              type: l.type,
              order: l.order,
              orderIndex: l.orderIndex,
            })),
          })),
        }));
        localStorage.setItem(this.localCacheKey, JSON.stringify(summary));
      } catch (err2) {
        console.warn('[CourseService] localStorage quota exceeded, courses retained in-memory only:', err2);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courses } }));
    }
  }

  private getStoredEnrollments(): Record<string, EnrollmentRecord[]> {
    const data = localStorage.getItem(this.enrollmentsKey);
    if (data) {
      try {
        const parsed: Record<string, EnrollmentRecord[]> = JSON.parse(data);
        let modified = false;
        Object.keys(parsed).forEach((userKey) => {
          const original = parsed[userKey];
          const filtered = original.filter(
            (e) => e.courseId !== 'course_ai_llm_202' && e.courseId !== 'course_devops_303'
          );
          if (filtered.length !== original.length) {
            parsed[userKey] = filtered;
            modified = true;
          }
        });
        if (modified) {
          localStorage.setItem(this.enrollmentsKey, JSON.stringify(parsed));
        }
        return parsed;
      } catch (e) {}
    }
    const defaultEnrollments: Record<string, EnrollmentRecord[]> = {};
    localStorage.setItem(this.enrollmentsKey, JSON.stringify(defaultEnrollments));
    return defaultEnrollments;
  }

  private saveStoredEnrollments(records: Record<string, EnrollmentRecord[]>): void {
    localStorage.setItem(this.enrollmentsKey, JSON.stringify(records));
  }

  getCourseCheckpoint(courseId: string, userId = 'default_student'): CourseProgressCheckpoint | null {
    // Progress was keyed by slug in some screens and Firestore doc id in
    // others; check the canonical slug alias too so both see one record.
    const keys = [...new Set([String(courseId), resolveCourseSlug(String(courseId))])];
    let data: string | null = null;
    for (const k of keys) { data = localStorage.getItem(`${this.checkpointKey}_${k}_${userId}`); if (data) break; }
    if (data) {
      try {
        const parsed = JSON.parse(data);
        if (!parsed || typeof parsed !== 'object') return null;
        return {
          ...parsed,
          courseId: String(parsed.courseId || courseId),
          progressPercent: clampProgressPercent(parsed.progressPercent),
          lastModuleIdx: Math.max(0, Number(parsed.lastModuleIdx) || 0),
          lastLessonIdx: Math.max(0, Number(parsed.lastLessonIdx) || 0),
          lastSubtopicIdx: Math.max(0, Number(parsed.lastSubtopicIdx) || 0),
          completedSubtopics: uniqStrings(parsed.completedSubtopics),
          completedModules: uniqNumbers(parsed.completedModules),
          inProgressSubtopics: uniqStrings(parsed.inProgressSubtopics),
        };
      } catch (e) {}
    }
    return null;
  }

  // Firestore checkpoint writes are chained per student+course so a slow,
  // stale save can never land after (and overwrite) a newer, higher save.
  private checkpointSyncChains: Map<string, Promise<void>> = new Map();

  saveCourseCheckpoint(courseId: string, checkpoint: CourseProgressCheckpoint, userId = 'default_student'): void {
    // Merge with what is already saved: progress and completed items only
    // ever move forward. A stale tab / second device / mount-time save with
    // empty state must not erase a student who is already at e.g. 50%.
    // The resume *position* still follows the latest save, so revisiting an
    // earlier lesson and closing resumes from that lesson.
    const existing = this.getCourseCheckpoint(courseId, userId);
    const completedSubtopics = uniqStrings([
      ...(existing?.completedSubtopics || []),
      ...(checkpoint.completedSubtopics || []),
    ]);
    const merged: CourseProgressCheckpoint = {
      ...checkpoint,
      courseId: String(courseId),
      progressPercent: Math.max(
        clampProgressPercent(existing?.progressPercent),
        clampProgressPercent(checkpoint.progressPercent)
      ),
      lastModuleIdx: Math.max(0, Number(checkpoint.lastModuleIdx) || 0),
      lastLessonIdx: Math.max(0, Number(checkpoint.lastLessonIdx) || 0),
      lastSubtopicIdx: Math.max(0, Number(checkpoint.lastSubtopicIdx) || 0),
      lastLessonId: checkpoint.lastLessonId || existing?.lastLessonId,
      lastSubtopicId: checkpoint.lastSubtopicId || existing?.lastSubtopicId,
      completedSubtopics,
      completedModules: uniqNumbers([
        ...(existing?.completedModules || []),
        ...(checkpoint.completedModules || []),
      ]),
      inProgressSubtopics: uniqStrings(checkpoint.inProgressSubtopics)
        .filter((id) => !completedSubtopics.includes(id)),
      lastUpdated: checkpoint.lastUpdated || new Date().toISOString(),
    };
    localStorage.setItem(`${this.checkpointKey}_${courseId}_${userId}`, JSON.stringify(merged));

    // Certificate automation: mirror progress to Firestore enrollments so the
    // server can confirm 100% completion before issuing a certificate.
    // localStorage stays as offline fallback/cache. Enrollment creation is
    // admin/server-only in firestore.rules, so this only updates an existing
    // enrollment doc (direct id first, then query by user_id).
    if (db && userId && userId !== 'default_student') {
      const firestore = db;
      const chainKey = `${userId}_${courseId}`;
      const run = async () => {
        try {
          const directRef = doc(firestore, 'enrollments', `${userId}_${courseId}`);
          let targetRef: any = null;
          let remote: any = null;
          const direct = await getDoc(directRef);
          if (direct.exists()) {
            targetRef = directRef;
            remote = direct.data();
          } else {
            const snap = await getDocs(query(collection(firestore, 'enrollments'), where('user_id', '==', userId)));
            const hit = snap.docs.find((d) => {
              const r = d.data() as any;
              return String(r.course_id) === String(courseId) || String(r.course_slug) === String(courseId);
            });
            if (hit) {
              targetRef = hit.ref;
              remote = hit.data();
            }
          }
          if (!targetRef) return;
          // Never regress the server copy either (other device may be ahead).
          const remoteProgress = clampProgressPercent(
            remote?.progress ?? remote?.progressPercentage ?? remote?.progress_percentage
          );
          const progress = Math.max(remoteProgress, merged.progressPercent);
          const allCompleted = uniqStrings([
            ...(Array.isArray(remote?.completed_subtopics) ? remote.completed_subtopics : []),
            ...merged.completedSubtopics,
          ]);
          await updateDoc(targetRef, {
            progress,
            progressPercentage: progress,
            progress_percentage: progress,
            completed: progress >= 100,
            completed_subtopics: allCompleted,
            last_module_idx: merged.lastModuleIdx,
            last_lesson_idx: merged.lastLessonIdx,
            last_subtopic_idx: merged.lastSubtopicIdx,
            last_lesson_id: merged.lastLessonId || remote?.last_lesson_id || null,
            last_subtopic_id: merged.lastSubtopicId || remote?.last_subtopic_id || null,
            last_subtopic_title: merged.lastSubtopicTitle || remote?.last_subtopic_title || null,
            progress_updated_at: new Date().toISOString(),
          });
          // If the server was ahead, pull that back into the local cache so
          // this device also resumes from the higher progress.
          if (progress > merged.progressPercent || allCompleted.length > merged.completedSubtopics.length) {
            const local = this.getCourseCheckpoint(courseId, userId) || merged;
            localStorage.setItem(`${this.checkpointKey}_${courseId}_${userId}`, JSON.stringify({
              ...local,
              progressPercent: Math.max(progress, local.progressPercent),
              completedSubtopics: uniqStrings([...local.completedSubtopics, ...allCompleted]),
            }));
          }
        } catch (e) {
          console.warn('[Progress] Firestore enrollment sync failed', e);
        }
      };
      const prev = this.checkpointSyncChains.get(chainKey) || Promise.resolve();
      this.checkpointSyncChains.set(chainKey, prev.then(run, run));
    }

    const enrollments = this.getStoredEnrollments();
    const userRecs = enrollments[userId] || [];
    const updatedRecs = userRecs.map((rec) =>
      rec.courseId === courseId
        ? { ...rec, progress: Math.max(clampProgressPercent(rec.progress), merged.progressPercent) }
        : rec
    );
    enrollments[userId] = updatedRecs;
    this.saveStoredEnrollments(enrollments);
  }

  /**
   * New-device resume: rebuild the local checkpoint from Firestore
   * (enrollments progress + learning_progress completed lessons) and merge
   * it with any local checkpoint. Returns the merged checkpoint, or the
   * local one when Firestore has nothing / is unavailable.
   */
  async hydrateCourseCheckpointFromFirestore(
    courseId: string,
    userId = 'default_student'
  ): Promise<CourseProgressCheckpoint | null> {
    const local = this.getCourseCheckpoint(courseId, userId);
    if (!db || !userId || userId === 'default_student') return local;
    try {
      let enrollment: any = null;
      const direct = await getDoc(doc(db, 'enrollments', `${userId}_${courseId}`));
      if (direct.exists()) enrollment = direct.data();
      if (!enrollment) {
        const snap = await getDocs(query(collection(db, 'enrollments'), where('user_id', '==', userId)));
        const hit = snap.docs.map((d) => d.data() as any).find(
          (r) => String(r.course_id) === String(courseId) || String(r.course_slug) === String(courseId)
        );
        enrollment = hit || null;
      }
      let learning: any = null;
      try {
        // learning_progress may exist under slug and/or doc-id keys; merge.
        const aliasKeys = [...new Set([String(courseId), resolveCourseSlug(String(courseId)),
          enrollment?.course_slug, enrollment?.course_id].filter(Boolean).map(String))];
        const mergedLessons: string[] = [];
        for (const k of aliasKeys) {
          const lp = await getDoc(doc(db, 'learning_progress', `${userId}_${k}`));
          if (!lp.exists()) continue;
          const d: any = lp.data();
          if (Array.isArray(d.completed_lessons)) mergedLessons.push(...d.completed_lessons.map(String));
          if (!learning || clampProgressPercent(d.progress_percentage ?? d.progressPercentage ?? d.progress) >
              clampProgressPercent(learning.progress_percentage ?? learning.progressPercentage ?? learning.progress)) learning = d;
        }
        if (learning) learning = { ...learning, completed_lessons: uniqStrings(mergedLessons) };
      } catch {}
      if (!enrollment && !learning) return local;

      const remoteProgress = Math.max(
        clampProgressPercent(enrollment?.progress ?? enrollment?.progressPercentage ?? enrollment?.progress_percentage),
        clampProgressPercent(learning?.progress_percentage ?? learning?.progressPercentage ?? learning?.progress)
      );
      const completedSubtopics = uniqStrings([
        ...(local?.completedSubtopics || []),
        ...(Array.isArray(enrollment?.completed_subtopics) ? enrollment.completed_subtopics : []),
        ...(Array.isArray(learning?.completed_lessons) ? learning.completed_lessons : []),
      ]);
      const remoteAhead = remoteProgress >= clampProgressPercent(local?.progressPercent);
      const merged: CourseProgressCheckpoint = {
        courseId: String(courseId),
        progressPercent: Math.max(remoteProgress, clampProgressPercent(local?.progressPercent)),
        lastModuleIdx: remoteAhead && enrollment?.last_module_idx != null
          ? Math.max(0, Number(enrollment.last_module_idx) || 0)
          : (local?.lastModuleIdx || 0),
        lastLessonIdx: remoteAhead && enrollment?.last_lesson_idx != null
          ? Math.max(0, Number(enrollment.last_lesson_idx) || 0)
          : (local?.lastLessonIdx || 0),
        lastSubtopicIdx: remoteAhead && enrollment?.last_subtopic_idx != null
          ? Math.max(0, Number(enrollment.last_subtopic_idx) || 0)
          : (local?.lastSubtopicIdx || 0),
        lastSubtopicTitle: (remoteAhead && enrollment?.last_subtopic_title) || local?.lastSubtopicTitle,
        lastLessonId: learning?.last_lesson_id || enrollment?.last_lesson_id || local?.lastLessonId,
        lastSubtopicId: enrollment?.last_subtopic_id || local?.lastSubtopicId,
        completedSubtopics,
        completedModules: local?.completedModules || [],
        inProgressSubtopics: (local?.inProgressSubtopics || [])
          .filter((id) => !completedSubtopics.includes(id)),
        lastUpdated: enrollment?.progress_updated_at || learning?.last_accessed || local?.lastUpdated || new Date().toISOString(),
      };
      localStorage.setItem(`${this.checkpointKey}_${courseId}_${userId}`, JSON.stringify(merged));
      return merged;
    } catch (e) {
      console.warn('[Progress] Firestore checkpoint hydrate failed', e);
      return local;
    }
  }

  async getCourses(options: CourseFilterOptions = {}, forceRefresh = false): Promise<CoursePaginationResult> {
    const cacheKey = JSON.stringify(options);
    const cached = this.getCoursesCache.get(cacheKey);
    const now = Date.now();
    if (!forceRefresh && cached && cached.expiry > now) {
      return cached.data;
    }

    const fetchAndCache = async (): Promise<CoursePaginationResult> => {
      // 1. Fast & Dynamic: Query Cloud Firestore directly when configured
      if (db) {
        try {
          // No where('is_deleted','==',false): Firestore excludes documents
          // that simply lack the field, which hid real courses from every
          // count. Read all, then filter deleted/part docs in code.
          const snap = await getDocs(collection(db, 'courses'));
          const deletedKeys = new Set<string>();
          snap.docs.forEach((d) => {
            const row: any = d.data();
            if (row.is_deleted === true || row.isDeleted === true) {
              deletedKeys.add(resolveCourseSlug(String(row.slug || d.id)).toLowerCase());
              deletedKeys.add(String(d.id).toLowerCase());
              if (row.title) deletedKeys.add(`title:${normTitle(row.title)}`);
            }
          });
          let list = snap.docs
            .filter((d) => {
              const row: any = d.data();
              return row.is_deleted !== true && row.isDeleted !== true && row.is_course_part !== true;
            })
            .map((d) => this.normalizeCourseToICourse({ id: d.id, ...d.data() }))
            .filter((c) => !isRemovedMockCourse(c) && c.isDeleted !== true);
          // One course, one row everywhere: collapse duplicate docs that
          // resolve to the same slug (e.g. legacy empty duplicates),
          // keeping the richest copy.
          {
            const bySlug = new Map<string, any>();
            for (const c of list as any[]) {
              const key = resolveCourseSlug(String(c.slug || c.id)).toLowerCase();
              const prev = bySlug.get(key);
              if (!prev || compareCourseContent(c, prev) > 0) bySlug.set(key, c);
            }
            list = [...bySlug.values()];
          }

          // Merge bundled/Storage catalog so courses always show even when
          // Firestore has not been synced yet (empty collection returned 0).
          try {
            const catalog = await fetchJsonCourseIndex();
            for (const entry of catalog) {
              const key = resolveCourseSlug(String((entry as any).slug || entry.id)).toLowerCase();
              // A course an admin deleted stays deleted: the bundled
              // catalogue must never resurrect its tombstone.
              if (
                deletedKeys.has(key) ||
                deletedKeys.has(String((entry as any).id).toLowerCase()) ||
                deletedKeys.has(`title:${normTitle((entry as any).title)}`)
              ) continue;
              const dupIdx = list.findIndex((c: any) =>
                resolveCourseSlug(String(c.slug || c.id)).toLowerCase() === key ||
                resolveCourseSlug(String(c.id)).toLowerCase() === key ||
                (normTitle(c.title) && normTitle(c.title) === normTitle((entry as any).title)));
              const normalized = this.normalizeCourseToICourse(entry);
              if (isRemovedMockCourse(normalized)) continue;
              if (dupIdx === -1) list.push(normalized);
              else if (compareCourseContent(list[dupIdx], normalized) <= 0) {
                // Canonical bundled course wins over empty/stale Firestore
                // duplicates; keep Firestore price/enrollment metadata.
                list[dupIdx] = { ...list[dupIdx], ...normalized, price: list[dupIdx].price || normalized.price };
              }
            }
            // Drop remaining empty duplicates of a course that has content.
            const richTitles = new Set(list.filter((c: any) => courseRichness(c) > 0).map((c: any) => normTitle(c.title)));
            list = list.filter((c: any) => courseRichness(c) > 0 || !richTitles.has(normTitle(c.title)));
          } catch {}

          if (options.search) {
            const q = options.search.trim().toLowerCase();
            list = list.filter(
              (c) =>
                (c.title || '').toLowerCase().includes(q) ||
                (c.category || '').toLowerCase().includes(q)
            );
          }
          if (options.category) {
            list = list.filter((c) => c.category === options.category);
          }
          if (options.level) {
            list = list.filter((c) => c.level === options.level);
          }
          if (options.status) {
            const st = options.status.toLowerCase();
            list = list.filter((c) => (c.status || '').toLowerCase() === st);
          }

          const page = options.page || 1;
          const limit = options.limit || 10;
          const total = list.length;
          const totalPages = Math.max(1, Math.ceil(total / limit));
          const paginated = list.slice((page - 1) * limit, page * limit);

          return { courses: paginated, total, page, limit, totalPages };
        } catch (err) {
          console.warn('[CourseService] Firestore courses query error:', err);
        }
      }

      // 2. Fallback to Backend REST API only if Firestore is unavailable
      try {
        const params = new URLSearchParams();
        if (options.search) params.append('search', options.search);
        if (options.category) params.append('category', options.category);
        if (options.level) params.append('level', options.level);
        if (options.status) params.append('status', options.status);
        if (options.page) params.append('page', String(options.page));
        if (options.limit) params.append('limit', String(options.limit));

        const authHeaders = await getAuthHeadersAsync();
        const res = await fetch(`${API_BASE_URL}/courses?${params.toString()}`, {
          headers: authHeaders,
        });
        if (res.ok) {
          const json = await res.json();
          if (json.success && json.data) {
            const rawList = Array.isArray(json.data.courses)
              ? json.data.courses
              : Array.isArray(json.data)
              ? json.data
              : [];
            const courses = rawList
              .map((c: any) => this.normalizeCourseToICourse(c))
              .filter((c: any) => !isRemovedMockCourse(c) && c.isDeleted !== true);

            return {
              courses,
              total: json.data.total ?? courses.length,
              page: json.data.page ?? (options.page || 1),
              limit: json.data.limit ?? (options.limit || 10),
              totalPages: Math.max(1, json.data.totalPages ?? Math.ceil(courses.length / (options.limit || 10))),
            };
          }
        }
      } catch (err) {
        console.warn('[CourseService] Backend API /courses request error:', err);
      }

      return {
        courses: [],
        total: 0,
        page: options.page || 1,
        limit: options.limit || 10,
        totalPages: 1,
      };
    };

    const result = await fetchAndCache();
    this.getCoursesCache.set(cacheKey, { data: result, expiry: Date.now() + 60000 }); // 1 min cache
    return result;
  }

  async getCourseBySlugOrId(idOrSlug: string, forceRefresh = false, minExpectedVersion?: number): Promise<ICourse | null> {
    if (!idOrSlug) return null;
    const cached = this.courseDetailsCache.get(idOrSlug);
    if (!forceRefresh && cached && cached.expiry > Date.now()) {
      if (typeof minExpectedVersion === 'number' && typeof cached.version === 'number' && cached.version < minExpectedVersion) {
        this.courseDetailsCache.delete(idOrSlug);
      } else {
        return cached.data;
      }
    }

    // 1. Fast & Dynamic: Check Cloud Firestore first
    if (db) {
      try {
        const directSnap = await getDoc(doc(db, 'courses', idOrSlug));
        let foundData: any = directSnap.exists() ? { id: directSnap.id, ...directSnap.data() } : null;

        if (!foundData) {
          const slugSnap = await getDocs(
            query(collection(db, 'courses'), where('slug', '==', idOrSlug), where('is_deleted', '==', false))
          );
          if (!slugSnap.empty) {
            const first = slugSnap.docs[0];
            foundData = { id: first.id, ...first.data() };
          }
        }

        if (foundData && foundData.is_deleted !== true) {
          foundData = await readStoredCourse(foundData);
          try {
            const jsonCourse = await fetchJsonCourseBySlug(foundData.slug || idOrSlug);
            if (jsonCourse && compareCourseContent(jsonCourse, foundData) > 0) {
              foundData = { ...foundData, ...jsonCourse, id: jsonCourse.id || foundData.id, slug: jsonCourse.slug || foundData.slug, price: foundData.price || jsonCourse.price };
            }
          } catch {}
          const normalized = this.normalizeCourseToICourse(foundData);
          const ver = normalized.version ?? normalized.revision;
          this.courseDetailsCache.set(idOrSlug, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          if (normalized.id) this.courseDetailsCache.set(normalized.id, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          if (normalized.slug) this.courseDetailsCache.set(normalized.slug, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          return normalized;
        }
      } catch (e) {
        console.warn('[CourseService] Firestore getCourseBySlugOrId notice:', e);
      }
    }

    // 2. Fallback to Backend REST API
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(idOrSlug)}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const normalized = this.normalizeCourseToICourse(json.data);
          const ver = normalized.version ?? normalized.revision;
          this.courseDetailsCache.set(idOrSlug, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          if (normalized.id) this.courseDetailsCache.set(normalized.id, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          if (normalized.slug) this.courseDetailsCache.set(normalized.slug, { data: normalized, version: ver, expiry: Date.now() + 60000 });
          return normalized;
        }
      }
    } catch (e) {
      console.warn('[CourseService] Backend getCourseBySlugOrId notice:', e);
    }

    try {
      const jsonCourse = await fetchJsonCourseBySlug(idOrSlug);
      if (jsonCourse) return this.normalizeCourseToICourse(jsonCourse);
    } catch {}
    return null;
  }

  async getCourseModules(courseId: string, _forceRefresh = false, minExpectedVersion?: number): Promise<any[]> {
    if (!courseId) return [];
    courseId = resolveCourseSlug(courseId);
    const candidates: any[] = [];
    try {
      const authHeaders = await getAuthHeadersAsync();
      const queryParam = typeof minExpectedVersion === 'number' ? `?minRevision=${minExpectedVersion}` : '';
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/modules${queryParam}`, { headers: authHeaders });
      if (res.ok) { const json = await res.json(); if (json.success && Array.isArray(json.data) && json.data.length) candidates.push({modules: json.data}); }
    } catch {}
    if (db) {
      try {
        let data:any=null;
        const byId=await getDoc(doc(db,'courses',courseId));
        if(byId.exists()) data={...byId.data(),id:byId.id};
        if(!data?.modules?.length){const bySlug=await getDocs(query(collection(db,'courses'),where('slug','==',courseId),where('is_deleted','==',false))); if(!bySlug.empty) data={...data,...bySlug.docs[0].data(),id:bySlug.docs[0].id};}
        if(data?.modules?.length) candidates.push(await readStoredCourse(data));
      } catch {}
    }
    try {
      const jsonCourse=await fetchJsonCourseBySlug(courseId);
      if(jsonCourse?.modules?.length) candidates.push(jsonCourse);
      const matched=DEFAULT_COURSES.find((c:any)=>c.id===courseId||c.slug===courseId);
      if(matched?.modules?.length) candidates.push(matched);
    } catch {}
    if(!candidates.length) return [];
    candidates.sort((a,b)=>compareCourseContent(b,a));
    const best=candidates[0];
    for(const other of candidates.slice(1)) mergeMissingQuizQuestions(best, other);
    return normalizeCourseModulesForDisplay(best.modules);
  }

  public async syncCourseToSupabase(course: Partial<ICourse> & { id: string }, isDelete = false): Promise<void> {
    return this.syncCourseToFirestore(course, isDelete);
  }

  /** Write one course to Cloud Firestore. Throws when Firestore refuses it. */
  private async writeCourseDoc(course: Partial<ICourse> & { id: string }): Promise<void> {
    if (!db) throw new Error('Firestore is not configured.');
    const store = db;
    const isPublished = course.status ? String(course.status).toLowerCase() === 'published' : true;
    const modules = packModules(
      Array.isArray((course as any).modules)
        ? (course as any).modules
        : Array.isArray(course.syllabus)
        ? course.syllabus
        : []
    );
    const parts = splitModules(modules);
    const isSplit = parts.length > 1;
    const now = new Date().toISOString();

    // Parts first: the main document must never point at parts that are not there yet.
    if (isSplit) {
      await Promise.all(
        parts.map((partModules, i) =>
          setDoc(doc(store, 'courses', partDocId(course.id, i)), {
            course_id: course.id,
            is_course_part: true,
            content_key: now,
            modules: partModules,
            updated_at: now,
          })
        )
      );
    }

    await setDoc(
      doc(store, 'courses', course.id),
      {
        id: course.id,
        slug: course.slug || course.id,
        title: course.title || 'Untitled Course',
        description: course.description || '',
        short_description: course.shortDescription || '',
        category: course.category || 'Development',
        level: course.level || 'Beginner',
        price: Number(course.price ?? 0),
        original_price: (course as any).originalPrice ?? null,
        duration: course.duration || '',
        thumbnail: course.thumbnail || '',
        instructor_name:
          typeof course.instructor === 'string'
            ? course.instructor
            : course.instructor?.name || 'KaizenQ Faculty',
        tags: Array.isArray(course.tags) ? course.tags : [],
        modules: isSplit ? outlineModules(modules) : modules,
        content_parts: isSplit ? parts.length : 0,
        content_key: now,
        ...(course.contentVersion ? { content_version: course.contentVersion } : {}),
        published: isPublished,
        status: isPublished ? 'published' : 'draft',
        is_featured: Boolean(course.featured),
        is_deleted: false,
        enrolled_count: Number(course.enrollmentCount ?? 0),
        rating: Number(course.rating ?? 4.8),
        updated_at: now,
      },
      { merge: true }
    );
  }

  public async syncCourseToFirestore(course: Partial<ICourse> & { id: string }, isDelete = false): Promise<void> {
    assertFirestoreReady(db, isDelete ? 'Deleting the course' : 'Saving the course');
    const store = db!;
    const slug = course.slug || course.id;

    // 1. Sync to Cloud Firestore `courses` — verified, never silent.
    // A catalogue-only course has no document yet, so delete writes a
    // tombstone with setDoc/merge instead of failing on updateDoc.
    try {
      if (isDelete) {
        await setDoc(
          doc(store, 'courses', course.id),
          {
            id: course.id,
            slug,
            ...(course.title ? { title: course.title } : {}),
            is_deleted: true,
            published: false,
            status: 'deleted',
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      } else {
        await this.writeCourseDoc(course);
      }
      // Read back: success is only reported for data that is really saved
      // and will still be there after reload / on another device.
      const saved = await getDoc(doc(store, 'courses', course.id));
      if (!saved.exists()) throw new Error('Saved course could not be read back from Firebase.');
      const row: any = saved.data();
      if (isDelete && row.is_deleted !== true) throw new Error('Course delete could not be verified in Firebase.');
      if (!isDelete && row.is_deleted === true) throw new Error('Course is marked deleted in Firebase.');
      if (!isDelete && course.title && row.title !== course.title) {
        throw new Error('Saved course title does not match Firebase. Please reload and try again.');
      }
    } catch (fsErr) {
      throw adminWriteError(isDelete ? 'Deleting the course' : 'Saving the course', fsErr);
    }

    // 2. Sync to Firebase Storage `courses-json` (`<slug>.json` + `index.json`)
    if (firebaseStorage) {
      try {
        const currentCourses = this.getStoredCourses().filter((c) => !isDelete || (c.id !== course.id && c.slug !== slug));
        const indexPayload = currentCourses.map((c) => ({
          id: c.id,
          slug: c.slug,
          title: c.title,
          shortDescription: c.shortDescription || '',
          description: c.description || '',
          category: c.category || 'Development',
          level: c.level || 'Beginner',
          price: c.price ?? 0,
          originalPrice: (c as any).originalPrice,
          duration: c.duration || '',
          thumbnail: c.thumbnail || '',
          instructor: c.instructor || 'KaizenQ Faculty',
          status: c.status || 'published',
          rating: c.rating ?? 4.8,
          enrollmentCount: c.enrollmentCount ?? 0,
          modulesCount: Array.isArray((c as any).modules) ? (c as any).modules.length : Array.isArray(c.syllabus) ? c.syllabus.length : 0,
        }));
        await uploadBytes(
          ref(firebaseStorage, 'courses-json/index.json'),
          new Blob([JSON.stringify(indexPayload, null, 2)], { type: 'application/json' }),
          { contentType: 'application/json' }
        );

        if (!isDelete) {
          await uploadBytes(
            ref(firebaseStorage, `courses-json/${slug}.json`),
            new Blob([JSON.stringify(course, null, 2)], { type: 'application/json' }),
            { contentType: 'application/json' }
          );
        }
      } catch {}
    }
  }

  /** Store the catalog courses, lessons included, in Cloud Firestore.
   *  A course whose stored copy is already as good is left alone. Admin-only
   *  by Firestore rules; safe to re-run. A course counts as stored only when
   *  Firestore accepted it. */
  async syncAllCatalogToFirebase(): Promise<{ synced: number; unchanged: number; failed: string[] }> {
    if (!db) throw new Error('Firestore is not configured.');
    const store = db;
    const result = { synced: 0, unchanged: 0, failed: [] as string[] };
    for (const entry of await fetchJsonCourseIndex()) {
      try {
        const full = await fetchJsonCourseBySlug(entry.slug || entry.id);
        if (!full) throw new Error('Course file could not be loaded.');
        const course = { ...entry, ...full, id: full.id || entry.id };
        const snap = await getDoc(doc(store, 'courses', course.id));
        const saved: any = snap.exists() ? { ...snap.data(), id: snap.id } : null;
        // A course that an admin deleted must not come back by itself.
        if (saved && (saved.is_deleted === true || compareCourseContent(await readStoredCourse(saved), course) >= 0)) {
          result.unchanged += 1;
          continue;
        }
        // Price, status and numbers already stored win over the bundled file.
        await this.writeCourseDoc(
          saved
            ? {
                ...course,
                price: saved.price ?? course.price,
                originalPrice: saved.original_price ?? course.originalPrice,
                status: saved.status ?? course.status,
                featured: saved.is_featured ?? course.featured,
                enrollmentCount: saved.enrolled_count ?? course.enrollmentCount,
                rating: saved.rating ?? course.rating,
              }
            : course
        );
        result.synced += 1;
      } catch (e) {
        console.warn('[CourseService] Could not store course', entry.slug || entry.id, e);
        result.failed.push(String(entry.title || entry.slug || entry.id));
      }
    }
    if (result.synced) {
      this.getCoursesCache.clear();
      this.courseDetailsCache.clear();
    }
    return result;
  }

  async createCourse(dto: CreateCourseDTO): Promise<ICourse> {
    let rawCreated: any = null;
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ ...dto, price: typeof dto.price === 'number' ? dto.price : 0 }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          rawCreated = json.data;
        }
      }
    } catch {}

    if (!rawCreated) {
      const generatedSlug =
        dto.slug ||
        String(dto.title || 'course')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') + `-${Date.now().toString(36).slice(-4)}`;
      rawCreated = {
        ...dto,
        id: (dto as any).id || `course_${Date.now().toString(36)}`,
        slug: generatedSlug,
        price: typeof dto.price === 'number' ? dto.price : 0,
        status: dto.status || 'published',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    const createdCourse = this.normalizeCourseToICourse(rawCreated);

    // Firestore first, verified by read-back; local cache only after that.
    await this.syncCourseToFirestore(createdCourse, false);
    const list = this.getStoredCourses();
    const updatedList = [createdCourse, ...list.filter((c) => c.id !== createdCourse.id)];
    this.saveStoredCourses(updatedList);
    this.getCoursesCache.clear();
    this.courseDetailsCache.clear();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId: createdCourse.id, created: true } }));
    }
    return createdCourse;
  }

  async updateCourse(id: string, updates: UpdateCourseDTO): Promise<ICourse> {
    const existing = await this.getCourseBySlugOrId(id);
    const targetCourseId = existing ? String(existing.id) : id;

    // Anti-overwrite guard: prevent empty or unhydrated placeholder modules from replacing existing curriculum
    if (updates.modules !== undefined) {
      const existingModCount = existing?.modules?.length || 0;
      if (existingModCount > 0 && Array.isArray(updates.modules) && updates.modules.length === 0) {
        throw new Error(`Cannot save empty module state: existing course content (${existingModCount} modules) would be overwritten.`);
      }
      if (existingModCount > 1 && Array.isArray(updates.modules) && updates.modules.length === 1) {
        const single = updates.modules[0];
        if (single?.title?.toLowerCase()?.includes('new curriculum module') || (String(single?.id).startsWith('mod_') && (!single?.topics || single?.topics?.length === 0))) {
          throw new Error(`Cannot save unhydrated placeholder module state: existing course content (${existingModCount} modules) would be overwritten.`);
        }
      }
    }

    let rawUpdated: any = null;
    try {
      const expectedRev = (updates as any).expectedRevision ?? (updates as any).version ?? existing?.version;
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(targetCourseId)}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ ...updates, version: expectedRev }),
      });

      if (res.status === 409) {
        const conflictJson = await res.json().catch(() => ({}));
        const conflictErr: any = new Error(conflictJson.message || conflictJson.error || 'Course was modified by another session. Please reload latest version.');
        conflictErr.status = 409;
        conflictErr.code = 409;
        throw conflictErr;
      }

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          rawUpdated = json.data;
        }
      }
    } catch (err: any) {
      if (err?.status === 409 || err?.code === 409) throw err;
    }

    if (!rawUpdated) {
      rawUpdated = {
        ...(existing || {}),
        ...updates,
        id: targetCourseId,
        slug: (updates as any).slug || existing?.slug || targetCourseId,
        version: ((existing?.version || 1) + 1),
        updatedAt: new Date().toISOString(),
      };
    }

    const finalCourse = this.normalizeCourseToICourse(rawUpdated);

    // Backup the present record, then save to Firestore and verify the
    // read-back before touching local cache or reporting success.
    if (existing) backupAdminRecord('course', targetCourseId, existing);
    await this.syncCourseToFirestore(finalCourse, false);
    const list = this.getStoredCourses();
    const idx = list.findIndex((c) => String(c.id) === targetCourseId || c.slug === targetCourseId);
    if (idx !== -1) {
      list[idx] = finalCourse;
    } else {
      list.unshift(finalCourse);
    }
    this.saveStoredCourses(list);

    const finalVer = finalCourse.version ?? finalCourse.revision;
    this.courseDetailsCache.set(targetCourseId, { data: finalCourse, version: finalVer, expiry: Date.now() + 60000 });
    if (finalCourse.slug) {
      this.courseDetailsCache.set(finalCourse.slug, { data: finalCourse, version: finalVer, expiry: Date.now() + 60000 });
    }
    this.getCoursesCache.clear();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId: targetCourseId, updates } }));
    }

    return finalCourse;
  }

  async deleteCourse(id: string): Promise<boolean> {
    const existing = await this.getCourseBySlugOrId(id).catch(() => null);
    const targetSlug = existing?.slug || id;
    const targetId = existing ? String(existing.id) : id;
    if (existing) backupAdminRecord('course', targetId, existing);

    // Soft-delete tombstone in Firestore first, verified by read-back.
    // The record is kept (is_deleted) so Undo can restore it and the
    // bundled catalogue cannot resurrect it on other devices.
    await this.syncCourseToFirestore(
      { id: targetId, slug: targetSlug, title: existing?.title },
      true
    );

    try {
      const authHeaders = await getAuthHeadersAsync();
      await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
    } catch {}

    const list = this.getStoredCourses();
    const filtered = list.filter((c) => String(c.id) !== String(targetId) && c.slug !== targetSlug);
    this.saveStoredCourses(filtered);
    this.getCoursesCache.clear();
    this.courseDetailsCache.clear();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId: id, deleted: true } }));
    }

    return true;
  }

  /** Undo a course delete: clear the tombstone and restore prior status. */
  async restoreCourse(backup: Partial<ICourse> & { id: string }): Promise<ICourse> {
    const restored = this.normalizeCourseToICourse({
      ...backup,
      status: String(backup.status || 'published').toLowerCase() === 'deleted' ? 'published' : backup.status || 'published',
    } as any);
    await this.syncCourseToFirestore(restored, false);
    const list = this.getStoredCourses();
    this.saveStoredCourses([restored, ...list.filter((c) => String(c.id) !== String(restored.id))]);
    this.getCoursesCache.clear();
    this.courseDetailsCache.clear();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId: restored.id, restored: true } }));
    }
    return restored;
  }

  async publishCourse(id: string): Promise<ICourse | null> {
    return this.updateCourse(id, { status: 'published' });
  }

  async unpublishCourse(id: string): Promise<ICourse | null> {
    return this.updateCourse(id, { status: 'draft' });
  }

  async archiveCourse(id: string): Promise<ICourse | null> {
    return this.updateCourse(id, { status: 'archived' });
  }

  async duplicateCourse(id: string): Promise<ICourse | null> {
    const existing = await this.getCourseBySlugOrId(id);
    if (!existing) return null;

    const dto: CreateCourseDTO = {
      title: `${existing.title} (Copy)`,
      slug: `${existing.slug}-copy-${Date.now().toString().slice(-4)}`,
      shortDescription: existing.shortDescription,
      description: existing.description,
      thumbnail: existing.thumbnail,
      banner: existing.banner,
      category: existing.category,
      level: existing.level,
      duration: existing.duration,
      language: existing.language,
      price: 0,
      instructor: existing.instructor,
      skills: existing.skills,
      prerequisites: existing.prerequisites,
      learningOutcomes: existing.learningOutcomes,
      status: 'draft',
      visibility: existing.visibility,
      featured: false,
      tags: existing.tags,
      syllabus: existing.syllabus,
    };

    return this.createCourse(dto);
  }

  isCourseEnrolled(courseId: string, userId?: string): boolean {
    if (!userId || userId === 'default_student') {
      return false;
    }
    const all = this.getStoredEnrollments();
    const userRecords = all[userId] || [];
    const target = String(courseId || '').toLowerCase().trim();
    if (!target) return false;
    // Slug vs id: a record saved under the slug must match the id and vice versa.
    const course = this.getStoredCourses().find(
      (c) => String(c.id).toLowerCase() === target || String((c as any).slug || '').toLowerCase() === target
    );
    const aliases = new Set([target, String(course?.id || '').toLowerCase(), String((course as any)?.slug || '').toLowerCase()].filter(Boolean));

    return userRecords.some((r) => {
      const rId = String(r.courseId || '').toLowerCase().trim();
      return (
        aliases.has(rId) ||
        (rId === 'c-programming' && target === 'c-programming-course-id') ||
        (rId === 'c-programming-course-id' && target === 'c-programming') ||
        (rId === 'linux-systems-administration-mastery' && (target === 'course_linux_101' || target === '1')) ||
        (target === 'linux-systems-administration-mastery' && (rId === 'course_linux_101' || rId === '1')) ||
        (rId === 'kubernetes-complete-course' && target === 'kubernetes-complete-course-beginner-to-advanced') ||
        (rId === 'kubernetes-complete-course-beginner-to-advanced' && target === 'kubernetes-complete-course') ||
        (rId === 'git-github-mastery' && target === 'git-github-mastery-course-id') ||
        (rId === 'git-github-mastery-course-id' && target === 'git-github-mastery')
      );
    });
  }

  unenrollCourse(courseId: string, userId?: string): void {
    if (!userId || userId === 'default_student') return;
    const all = this.getStoredEnrollments();
    const userRecords = all[userId] || [];
    const target = String(courseId || '').toLowerCase().trim();
    if (!target || userRecords.length === 0) return;

    all[userId] = userRecords.filter((r) => {
      const rId = String(r.courseId || '').toLowerCase().trim();
      const matches = (
        rId === target ||
        (rId === 'c-programming' && target === 'c-programming-course-id') ||
        (rId === 'c-programming-course-id' && target === 'c-programming') ||
        (rId === 'linux-systems-administration-mastery' && (target === 'course_linux_101' || target === '1')) ||
        (target === 'linux-systems-administration-mastery' && (rId === 'course_linux_101' || rId === '1')) ||
        (rId === 'kubernetes-complete-course' && target === 'kubernetes-complete-course-beginner-to-advanced') ||
        (rId === 'kubernetes-complete-course-beginner-to-advanced' && target === 'kubernetes-complete-course') ||
        (rId === 'git-github-mastery' && target === 'git-github-mastery-course-id') ||
        (rId === 'git-github-mastery-course-id' && target === 'git-github-mastery')
      );
      return !matches;
    });

    this.saveStoredEnrollments(all);
  }

  async enrollCourse(
    courseId: string,
    userId = 'default_student',
    userMeta?: { email?: string; name?: string; courseTitle?: string; accessType?: 'PAID' | 'FREE'; paymentId?: string; amount?: number; couponCode?: string }
  ): Promise<{ success: boolean; message: string; isEnrolled: boolean }> {
    const all = this.getStoredEnrollments();
    const userRecords = all[userId] || [];

    const targetCourse = this.getStoredCourses().find((c) => c.id === courseId || c.slug === courseId);
    const existingIndex = userRecords.findIndex(
      (r) => r.courseId === courseId || r.courseId === targetCourse?.id || r.courseId === targetCourse?.slug
    );
    const alreadyLocal = existingIndex !== -1;
    // NOTE: do not early-return when only localStorage has the record — a
    // previous Firestore write may have failed, and admin/other devices
    // would never see this enrollment. Always ensure the Firestore doc below.

    const newRecord: EnrollmentRecord = {
      courseId: targetCourse?.id || courseId,
      // A fresh enrollment is 0% - it must not show fake progress, and
      // re-enrolling on a new device must not reset real progress (below).
      progress: 0,
      enrolledAt: new Date().toISOString(),
    };

    if (!alreadyLocal) {
      all[userId] = [newRecord, ...userRecords];
      this.saveStoredEnrollments(all);
    }

    const courses = this.getStoredCourses();
    const target = courses.find((c) => c.id === courseId || c.slug === courseId);
    if (target && !alreadyLocal) {
      target.enrollmentCount = (target.enrollmentCount || 0) + 1;
      this.saveStoredCourses(courses);
    }

    // Persist enrollment per-user in Cloud Firestore (`enrollments`)
    try {
      if (db && userId && userId !== 'default_student') {
        const resolvedCourseId = target?.id || courseId;
        // If an enrollment already exists (e.g. student at 50% opening a new
        // device), keep its progress/enrolled_at - only fill in metadata.
        let existingRow: any = null;
        const directSnap = await getDoc(doc(db, 'enrollments', `${userId}_${resolvedCourseId}`));
        if (directSnap.exists()) existingRow = directSnap.data();
        if (!existingRow) {
          const snap = await getDocs(query(collection(db, 'enrollments'), where('user_id', '==', userId)));
          existingRow = snap.docs.map((d) => d.data() as any).find(
            (r) => String(r.course_id) === String(resolvedCourseId)
              || String(r.course_slug) === String(resolvedCourseId)
              || String(r.course_id) === String(courseId)
              || String(r.course_slug) === String(courseId)
          ) || null;
        }
        if (existingRow) {
          const keptProgress = clampProgressPercent(
            existingRow.progress ?? existingRow.progressPercentage ?? existingRow.progress_percentage
          );
          if (db && (existingRow.lifetime_access !== true || !existingRow.user_name || existingRow.amount == null)) {
            try {
              await setDoc(doc(db, 'enrollments', `${userId}_${resolvedCourseId}`), {
                // user_id/course_id included: if this merge creates the doc
                // (legacy enrollment under another id), the email API's
                // ownership check needs user_id or it 404s and no mail sends.
                user_id: userId,
                course_id: resolvedCourseId,
                course_slug: target?.slug || courseId,
                lifetime_access: true,
                access_expires_at: null,
                user_name: existingRow.user_name || userMeta?.name || null,
                user_email: existingRow.user_email || userMeta?.email?.toLowerCase() || null,
                amount: existingRow.amount ?? (typeof userMeta?.amount === 'number' ? userMeta.amount : null),
                coupon_code: existingRow.coupon_code || userMeta?.couponCode || null,
              }, { merge: true });
            } catch {}
          }
          const allNow = this.getStoredEnrollments();
          allNow[userId] = (allNow[userId] || []).map((r) =>
            r.courseId === courseId ? { ...r, progress: keptProgress } : r
          );
          this.saveStoredEnrollments(allNow);
        } else {
          await setDoc(
            doc(db, 'enrollments', `${userId}_${resolvedCourseId}`),
            {
              user_id: userId,
              user_name: userMeta?.name || null,
              user_email: userMeta?.email?.toLowerCase() || null,
              amount: typeof userMeta?.amount === 'number' ? userMeta.amount : null,
              coupon_code: userMeta?.couponCode || null,
              course_id: resolvedCourseId,
              course_slug: target?.slug || courseId,
              course_title: userMeta?.courseTitle || target?.title || 'KaizenQ Track',
              status: 'active',
              lifetime_access: true,
              access_expires_at: null,
              access_type: userMeta?.accessType || 'FREE',
              payment_id: userMeta?.paymentId || null,
              progress: 0,
              progressPercentage: 0,
              progress_percentage: 0,
              completed: false,
              enrolled_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { merge: true }
          );
          // Notify admin (in-app): one deterministic doc per enrollment so
          // re-enrolling never duplicates or resets the read flag.
          try {
            await setDoc(doc(db, 'admin_notifications', `${userId}_${resolvedCourseId}`), {
              type: 'enrollment',
              read: false,
              user_id: userId,
              user_name: userMeta?.name || null,
              user_email: userMeta?.email?.toLowerCase() || null,
              course_id: resolvedCourseId,
              course_slug: target?.slug || courseId,
              course_title: userMeta?.courseTitle || target?.title || 'KaizenQ Track',
              amount: typeof userMeta?.amount === 'number' ? userMeta.amount : null,
              coupon_code: userMeta?.couponCode || null,
              access_type: userMeta?.accessType || 'FREE',
              created_at: new Date().toISOString(),
              link: '/admin/enrollments',
            });
          } catch (notifyErr) {
            console.warn('[CourseService] Admin enrollment notification notice:', notifyErr);
          }
          // Notify the student in-app (deterministic id = once per enrollment).
          try {
            await setDoc(doc(db, 'notifications', `enrollment_${userId}_${resolvedCourseId}`), {
              type: 'enrollment_confirmation',
              recipient_id: userId,
              recipientId: userId,
              title: 'Course enrolled successfully',
              message: `Meeru oka course enroll ayyaru: ${userMeta?.courseTitle || target?.title || 'KaizenQ course'}. Meeku lifetime access undi.`,
              course_id: resolvedCourseId,
              course_slug: target?.slug || courseId,
              lifetime_access: true,
              read: false,
              created_at: new Date().toISOString(),
              link: `/dashboard/course/${target?.slug || courseId}?mode=learn`,
            });
          } catch (studentNotifyErr) {
            console.warn('[CourseService] Student enrollment notification notice:', studentNotifyErr);
          }
        }
      }
    } catch (fsEnrollErr) {
      console.warn('[CourseService] Firestore enrollment sync notice:', fsEnrollErr);
    }

    // Enrollment confirmation email: trigger on every enrollCourse call
    // (checkout only, not course-open). Server dedupes by enrollment id
    // once sent, and RETRIES a pending/failed queue doc — so gating this
    // on isNewEnrollment would strand mail queued before RESEND_API_KEY /
    // domain verification was set up, with no later trigger to retry it.
    if (userId && userId !== 'default_student') {
      try {
        let recipientEmail = userMeta?.email || firebaseAuth?.currentUser?.email || undefined;
        let studentName = userMeta?.name || firebaseAuth?.currentUser?.displayName || undefined;
        if (!recipientEmail || !studentName) {
          try {
            const rawUser = localStorage.getItem('shaivika_user');
            if (rawUser) {
              const u = JSON.parse(rawUser);
              recipientEmail = recipientEmail || u.email || undefined;
              studentName = studentName || u.fullName || u.name || undefined;
            }
          } catch {}
        }
        const token = await firebaseAuth?.currentUser?.getIdToken().catch(() => undefined);
        // Server sends to the token's email, so don't gate on recipientEmail.
        if (token) {
          const resolvedCourseId = target?.id || courseId;
          // Awaited (+ keepalive) so navigating away can't cancel the send;
          // failure only logs, it must never fail the enrollment itself.
          const mailRes = await fetch('/api/email/enrollment-confirmation', {
            method: 'POST',
            keepalive: true,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              enrollmentId: `${userId}_${resolvedCourseId}`,
              courseId: resolvedCourseId,
              courseSlug: target?.slug || courseId,
              courseTitle: userMeta?.courseTitle || target?.title || 'KaizenQ course',
              studentName: studentName || recipientEmail?.split('@')[0] || 'Student',
            }),
          });
          if (!mailRes.ok) {
            console.warn('[CourseService] Enrollment email endpoint HTTP', mailRes.status, await mailRes.text().catch(() => ''));
          }
        } else {
          console.warn('[CourseService] Enrollment email skipped: no Firebase ID token');
        }
      } catch (emailErr) {
        console.warn('[CourseService] Course enrollment email notification failed:', emailErr);
      }
    }

    return {
      success: true,
      message: 'Enrolled successfully! You now have lifetime access to this course.',
      isEnrolled: true,
    };
  }

  async getEnrolledCourses(userId = 'default_student', userEmail?: string | null): Promise<ICourse[]> {
    const allEnrollments = this.getStoredEnrollments();
    const recordMap = new Map<string, EnrollmentRecord>();
    const mergeRecord = (courseKey: any, progress: any, enrolledAt?: any) => {
      const cId = String(courseKey || '').trim();
      if (!cId) return;
      const prev = recordMap.get(cId);
      recordMap.set(cId, {
        courseId: cId,
        progress: Math.max(clampProgressPercent(prev?.progress), clampProgressPercent(progress)),
        enrolledAt: prev?.enrolledAt || enrolledAt || new Date().toISOString(),
      });
    };
    (allEnrollments[userId] || []).forEach((r) => mergeRecord(r.courseId, r.progress, r.enrolledAt));

    // Local checkpoints prove enrollment too (admin/instructor bypass and
    // certificate-claim backfill can leave progress without an enrollment
    // doc). Scan this student's checkpoint keys.
    try {
      const prefix = `${this.checkpointKey}_`;
      const suffix = `_${userId}`;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(prefix) || !key.endsWith(suffix)) continue;
        const courseKey = key.slice(prefix.length, -suffix.length);
        const cp = this.getCourseCheckpoint(courseKey, userId);
        if (cp) mergeRecord(cp.courseId || courseKey, cp.progressPercent);
      }
    } catch {}

    if (db && userId && userId !== 'default_student') {
      const email = String(userEmail || '').trim().toLowerCase();
      const rowCourseKey = (row: any) =>
        row.course_slug || row.course_id || row.courseId || row.courseSlug || row.slug ||
        // Doc id is `${uid}_${courseKey}` for learning_progress/certificates.
        (typeof row.__docId === 'string' && row.__docId.startsWith(`${userId}_`)
          ? row.__docId.slice(userId.length + 1) : '');
      const rowProgress = (row: any) => clampProgressPercent(
        row.progress ?? row.progressPercentage ?? row.progress_percentage ?? row.progressPercent);
      const uidOf = (row: any) => String(row.user_id || row.userId || row.student_id || row.studentId || '');
      const queryRows = async (coll: string, field: string, value: string) => {
        try {
          const snap = await getDocs(query(collection(db, coll), where(field, '==', value)));
          return snap.docs.map((d) => ({ ...(d.data() as any), __docId: d.id }));
        } catch { return [] as any[]; }
      };
      // Enrollments may be keyed by uid (several field spellings) or only by
      // email; learning_progress/certificates exist even when the enrollment
      // doc is missing (admin bypass, claim backfill). Merge all sources —
      // previously only enrollments.user_id was read, so a student with 3
      // certificates saw 0 enrolled / 0% on the dashboard.
      const [enrollRows, progressRows, certRows] = await Promise.all([
        Promise.all([
          ...['user_id', 'userId', 'student_id', 'studentId'].map((f) => queryRows('enrollments', f, userId)),
          ...(email ? ['user_email', 'student_email', 'email'].map((f) => queryRows('enrollments', f, email)) : []),
        ]).then((r) => r.flat()),
        Promise.all(['user_id', 'userId', 'student_id', 'studentId']
          .map((f) => queryRows('learning_progress', f, userId))).then((r) => r.flat()),
        Promise.all([
          ...['studentId', 'user_id', 'student_id', 'userId'].map((f) => queryRows('certificates', f, userId)),
          ...(email ? ['studentEmail', 'student_email', 'email'].map((f) => queryRows('certificates', f, email)) : []),
        ]).then((r) => r.flat()),
      ]);

      const seenDocs = new Set<string>();
      for (const row of enrollRows) {
        if (seenDocs.has(`e:${row.__docId}`)) continue;
        seenDocs.add(`e:${row.__docId}`);
        // Email-matched row belonging to a different uid is not ours.
        const owner = uidOf(row);
        if (owner && owner !== userId) continue;
        if (['cancelled', 'canceled', 'refunded', 'revoked'].includes(String(row.status || '').toLowerCase())) continue;
        const cId = rowCourseKey(row);
        if (!cId) continue;
        mergeRecord(cId, rowProgress(row), row.enrolled_at || row.enrolledAt);
        // Hydrate local checkpoint so player/dashboard resume on new device.
        const localCp = this.getCourseCheckpoint(String(cId), userId);
        if (rowProgress(row) > 0 || (Array.isArray(row.completed_subtopics) && row.completed_subtopics.length)) {
          localStorage.setItem(`${this.checkpointKey}_${cId}_${userId}`, JSON.stringify({
            courseId: String(cId),
            progressPercent: Math.max(rowProgress(row), clampProgressPercent(localCp?.progressPercent)),
            lastModuleIdx: row.last_module_idx != null ? Math.max(0, Number(row.last_module_idx) || 0) : (localCp?.lastModuleIdx || 0),
            lastLessonIdx: row.last_lesson_idx != null ? Math.max(0, Number(row.last_lesson_idx) || 0) : (localCp?.lastLessonIdx || 0),
            lastSubtopicIdx: row.last_subtopic_idx != null ? Math.max(0, Number(row.last_subtopic_idx) || 0) : (localCp?.lastSubtopicIdx || 0),
            lastSubtopicTitle: row.last_subtopic_title || localCp?.lastSubtopicTitle,
            lastLessonId: row.last_lesson_id || localCp?.lastLessonId,
            lastSubtopicId: row.last_subtopic_id || localCp?.lastSubtopicId,
            completedSubtopics: uniqStrings([...(localCp?.completedSubtopics || []),
              ...(Array.isArray(row.completed_subtopics) ? row.completed_subtopics : [])]),
            completedModules: localCp?.completedModules || [],
            inProgressSubtopics: localCp?.inProgressSubtopics || [],
            lastUpdated: row.progress_updated_at || localCp?.lastUpdated || new Date().toISOString(),
          }));
        }
      }
      for (const row of progressRows) {
        if (seenDocs.has(`p:${row.__docId}`)) continue;
        seenDocs.add(`p:${row.__docId}`);
        const cId = rowCourseKey(row);
        if (!cId) continue;
        const total = Number(row.total_lessons) || 0;
        const done = Array.isArray(row.completed_lessons) ? row.completed_lessons.length : 0;
        mergeRecord(cId, Math.max(rowProgress(row),
          total > 0 ? (done / total) * 100 : 0, row.completed ? 100 : 0), row.last_accessed);
      }
      for (const row of certRows) {
        if (seenDocs.has(`c:${row.__docId}`)) continue;
        seenDocs.add(`c:${row.__docId}`);
        // A certificate proves 100% completion of its course.
        mergeRecord(rowCourseKey(row) || row.courseTitle || row.course_title, 100,
          row.issuedAt || row.issued_at || row.createdAt);
      }
      if (recordMap.size) {
        allEnrollments[userId] = Array.from(recordMap.values());
        this.saveStoredEnrollments(allEnrollments);
      }
    }

    const courses = this.getStoredCourses();
    const enrolledByCourse = new Map<string, ICourse>();
    for (const record of recordMap.values()) {
      const key = String(record.courseId).toLowerCase();
      const course = courses.find((c) =>
        String(c.id).toLowerCase() === key ||
        String((c as any).slug || '').toLowerCase() === key ||
        String(c.title || '').toLowerCase() === key);
      if (!course) {
        // Never drop a proven enrollment/progress/certificate record just
        // because the local catalogue shape changed (id vs slug vs title).
        const fallback = {
          id: record.courseId, slug: record.courseId,
          title: String(record.courseId).replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
          progress: clampProgressPercent(record.progress), isEnrolled: true,
        } as unknown as ICourse;
        enrolledByCourse.set(String(record.courseId), fallback);
        continue;
      }
      const prev = enrolledByCourse.get(String(course.id));
      enrolledByCourse.set(String(course.id), {
        ...course,
        progress: Math.max(clampProgressPercent((prev as any)?.progress), clampProgressPercent(record.progress)),
        isEnrolled: true,
      } as ICourse);
    }
    return Array.from(enrolledByCourse.values());
  }

  /** Real-time dashboard updates: Firestore listeners on the student's
   *  enrollments / learning_progress / certificates. Any change re-runs
   *  getEnrolledCourses (debounced) so progress shows without refresh. */
  subscribeEnrolledCourses(userId: string, userEmail: string | null | undefined,
    onChange: (courses: ICourse[]) => void): () => void {
    if (!db || !userId || userId === 'default_student') return () => {};
    const email = String(userEmail || '').trim().toLowerCase();
    let timer: any = null; let stopped = false;
    let lastSignature = ''; let inFlight = false; let queued = false;
    const refresh = () => {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (inFlight) { queued = true; return; }
        inFlight = true;
        this.getEnrolledCourses(userId, email).then((c) => {
          // Emit only on real change: repeated snapshots with the same
          // courses/progress caused Continue Learning to blink.
          const signature = (c || []).map((x: any) =>
            `${x.slug || x.id}|${x.title}|${clampProgressPercent(x.progress)}`).join(';;');
          if (!stopped && signature !== lastSignature) {
            lastSignature = signature;
            onChange(c);
          }
        }).catch(() => {}).finally(() => {
          inFlight = false;
          if (queued && !stopped) { queued = false; refresh(); }
        });
      }, 600);
    };
    const specs: Array<[string, string, string]> = [
      ['enrollments', 'user_id', userId],
      ['learning_progress', 'user_id', userId],
      ['certificates', 'studentId', userId],
      ...(email ? [['certificates', 'studentEmail', email] as [string, string, string]] : []),
    ];
    const unsubs = specs.map(([coll, field, value]) => {
      try {
        let lastSnap = '';
        return onSnapshot(query(collection(db, coll), where(field, '==', value)),
          (snap) => {
            const sig = snap.docs.map((d) => {
              const data: any = d.data() || {};
              return `${d.id}:${data.progress ?? data.progressPercent ?? data.progress_percent ?? ''}:${data.completed_lessons?.length ?? data.completedLessons?.length ?? ''}`;
            }).join('|');
            if (sig === lastSnap) return;
            lastSnap = sig;
            refresh();
          }, () => {});
      } catch { return () => {}; }
    });
    return () => { stopped = true; clearTimeout(timer); unsubs.forEach((u) => { try { u(); } catch {} }); };
  }

  async updateCourseProgress(courseId: string, progress: number, userId = 'default_student'): Promise<void> {
    const clamped = clampProgressPercent(progress);
    const all = this.getStoredEnrollments();
    const userRecords = all[userId] || [];
    const index = userRecords.findIndex((r) => r.courseId === courseId);
    const nextProgress = index !== -1
      ? Math.max(clampProgressPercent(userRecords[index].progress), clamped)
      : clamped;
    if (index !== -1) {
      userRecords[index].progress = nextProgress;
      all[userId] = userRecords;
      this.saveStoredEnrollments(all);
    }

    if (db && userId && userId !== 'default_student') {
      try {
        // Update the existing enrollment only (creation is admin/server-only
        // in firestore.rules, and a slug-id doc must not be duplicated).
        const directRef = doc(db, 'enrollments', `${userId}_${courseId}`);
        let targetRef: any = null;
        let remote: any = null;
        const direct = await getDoc(directRef);
        if (direct.exists()) {
          targetRef = directRef;
          remote = direct.data();
        } else {
          const snap = await getDocs(query(collection(db, 'enrollments'), where('user_id', '==', userId)));
          const hit = snap.docs.find((d) => {
            const r = d.data() as any;
            return String(r.course_id) === String(courseId) || String(r.course_slug) === String(courseId);
          });
          if (hit) {
            targetRef = hit.ref;
            remote = hit.data();
          }
        }
        if (targetRef) {
          const finalProgress = Math.max(
            nextProgress,
            clampProgressPercent(remote?.progress ?? remote?.progressPercentage ?? remote?.progress_percentage)
          );
          await updateDoc(targetRef, {
            progress: finalProgress,
            progressPercentage: finalProgress,
            progress_percentage: finalProgress,
            completed: finalProgress >= 100,
            progress_updated_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      } catch {}
    }
  }

  async bookmarkCourse(courseId: string, userId = 'default_student'): Promise<{ bookmarked: boolean }> {
    const key = `bookmark_${userId}_${courseId}`;
    const current = localStorage.getItem(key) === 'true';
    localStorage.setItem(key, String(!current));
    return { bookmarked: !current };
  }

  normalizeCourse(rawCourse: any): ICourse {
    return normalizeCourseData(rawCourse);
  }

  auditCourse(rawCourse: any) {
    return auditCourseData(rawCourse);
  }

  validateCourseForPublishing(course: ICourse): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!course.title || course.title.trim().length === 0) {
      errors.push('Course title is required.');
    }
    if (!course.description || course.description.trim().length === 0) {
      errors.push('Course description is required.');
    }
    if (!course.thumbnail) {
      errors.push('Course thumbnail is required.');
    }
    if (!course.difficulty) {
      errors.push('Course difficulty is required.');
    }
    if (!course.duration) {
      errors.push('Course duration is required.');
    }
    if (!course.skills || course.skills.length === 0) {
      errors.push('At least one skill point is required.');
    }
    if (!course.learningOutcomes || course.learningOutcomes.length === 0) {
      errors.push('At least one measurable learning outcome is required.');
    }
    if (!course.modules || course.modules.length === 0) {
      errors.push('At least one module must exist in the course.');
    } else {
      const moduleOrders = new Set<number>();
      course.modules.forEach((mod, mIdx) => {
        if (mod.order === undefined || mod.order === null) {
          errors.push(`Module ${mIdx + 1} (${mod.title}) is missing an explicit numeric order.`);
        } else if (moduleOrders.has(mod.order)) {
          errors.push(`Duplicate module order index ${mod.order} detected.`);
        }
        moduleOrders.add(mod.order);

        if (!mod.lessons || mod.lessons.length === 0) {
          errors.push(`Module ${mod.title} has no lessons.`);
        } else {
          const lessonOrders = new Set<number>();
          mod.lessons.forEach((les: any, lIdx: number) => {
            if (les.order === undefined || les.order === null) {
              errors.push(`Lesson ${lIdx + 1} (${les.title}) in Module ${mod.title} is missing an explicit order.`);
            } else if (lessonOrders.has(les.order)) {
              errors.push(`Duplicate lesson order ${les.order} in Module ${mod.title}.`);
            }
            lessonOrders.add(les.order);

            if (les.type === 'video' && (!les.video || !les.video.videoUrl)) {
              errors.push(`Video lesson "${les.title}" must have a valid video URL.`);
            }
          });
        }
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  async saveVideoProgress(
    userId: string,
    courseId: string,
    lessonId: string,
    videoId: string,
    progress: { watchTime: number; duration: number; percentage: number; lastPosition: number; completed: boolean }
  ): Promise<void> {
    const key = `shaivika_vidprog_${userId}_${courseId}_${lessonId}`;
    const record: IVideoProgress = {
      studentId: userId,
      courseId,
      moduleId: '',
      lessonId,
      videoId,
      watchTime: progress.watchTime,
      duration: progress.duration,
      percentage: progress.percentage,
      lastPosition: progress.lastPosition,
      completed: progress.completed,
      updatedAt: new Date().toISOString(),
    };

    localStorage.setItem(key, JSON.stringify(record));

    if (db) {
      try {
        await setDoc(
          doc(db, 'video_progress', `${userId}_${courseId}_${lessonId}`),
          {
            id: `${userId}_${courseId}_${lessonId}`,
            user_id: userId,
            course_id: courseId,
            lesson_id: lessonId,
            ...record,
          },
          { merge: true }
        );
      } catch {}
    }
  }

  async getVideoProgress(userId: string, courseId: string, lessonId: string): Promise<IVideoProgress | null> {
    const key = `shaivika_vidprog_${userId}_${courseId}_${lessonId}`;
    const cached = localStorage.getItem(key);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {}
    }

    if (db) {
      try {
        const snap = await getDoc(doc(db, 'video_progress', `${userId}_${courseId}_${lessonId}`));
        if (snap.exists()) {
          const data = snap.data();
          localStorage.setItem(key, JSON.stringify(data));
          return data as IVideoProgress;
        }
      } catch {}
    }

    return null;
  }

  getCourseProgressPercent(courseId: string, userId = 'default_student'): number {
    try {
      const saved = localStorage.getItem(`shaivika_course_progress_${userId}_${courseId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.percent === 'number') return parsed.percent;
        if (typeof parsed.percentage === 'number') return parsed.percentage;
        if (typeof parsed.progress === 'number') return parsed.progress;
      }
      const generic = localStorage.getItem(`course_progress_${courseId}`);
      if (generic) {
        const val = Number(generic);
        if (!isNaN(val)) return val;
      }
    } catch (e) {}
    return 0;
  }

  invalidateLessonCache(courseId?: string, moduleId?: string, lessonId?: string): void {
    if (!courseId) {
      this.lessonContentCache.clear();
      return;
    }
    for (const key of Array.from(this.lessonContentCache.keys())) {
      if (key.includes(courseId)) {
        if (!moduleId || key.includes(moduleId)) {
          if (!lessonId || key.includes(lessonId)) {
            this.lessonContentCache.delete(key);
          }
        }
      }
    }
  }

  async getLessonById(
    lessonId: string,
    courseId: string,
    moduleId?: string,
    forceRefresh = false,
    minRevision?: number
  ): Promise<any | null> {
    if (!lessonId || !courseId) return null;
    const cacheKey = `lesson_${courseId}_${moduleId || 'any'}_${lessonId}`;
    const cached = this.lessonContentCache.get(cacheKey);
    const now = Date.now();

    if (!forceRefresh && cached && cached.expiry > now) {
      if (typeof minRevision === 'number' && cached.revision < minRevision) {
        this.lessonContentCache.delete(cacheKey);
      } else {
        return cached.data;
      }
    }

    // 1. Authoritative Backend REST API Query
    try {
      const authHeaders = await getAuthHeadersAsync();
      const queryParams = new URLSearchParams();
      queryParams.set('courseId', courseId);
      if (moduleId) queryParams.set('moduleId', moduleId);
      if (typeof minRevision === 'number') queryParams.set('minRevision', String(minRevision));

      const res = await fetch(`${API_BASE_URL}/lessons/${encodeURIComponent(lessonId)}?${queryParams.toString()}`, {
        headers: authHeaders,
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const lesson = json.data;
          const rev = lesson.revision || 1;
          this.lessonContentCache.set(cacheKey, { data: lesson, expiry: now + 30000, revision: rev });
          return lesson;
        }
      }
    } catch (err) {
      console.warn(`[CourseService] Backend getLessonById notice for ${lessonId}:`, err);
    }

    // 2. Fallback to static JSON / local cache
    try {
      const modules = await this.getCourseModules(courseId);
      for (const m of modules) {
        if (moduleId && String(m.id) !== String(moduleId)) continue;
        const found = (m.lessons || []).find((l: any) => String(l.id) === String(lessonId));
        if (found) {
          this.lessonContentCache.set(cacheKey, { data: found, expiry: now + 30000, revision: found.revision || 1 });
          return found;
        }
      }
    } catch {}

    return null;
  }

  async saveLessonContent(courseId: string, moduleId: string, lessonDoc: any): Promise<any> {
    const rawContent = lessonDoc.content || lessonDoc.readingContent || lessonDoc.conceptTheory || '';
    const normalizedContent = processCanonicalLessonContent(rawContent);

    const payload = {
      ...lessonDoc,
      content: normalizedContent,
      readingContent: normalizedContent,
      conceptTheory: normalizedContent,
    };

    // Invalidate local caches
    this.lessonContentCache.clear();
    this.courseDetailsCache.delete(courseId);
    this.getCoursesCache.clear();

    // 1. Authoritative Backend Save with Optimistic Concurrency Protection
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/lessons`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          courseId,
          moduleId,
          ...payload,
        }),
      });

      if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        const err: any = new Error(json.message || json.error || 'Conflict: Lesson was modified by another session.');
        err.statusCode = 409;
        err.isConflict = true;
        err.conflict = true;
        err.currentRevision = json.currentRevision;
        err.expectedRevision = json.expectedRevision;
        throw err;
      }

      if (res.ok) {
        const json = await res.json();
        const savedData = json.data || payload;
        const newRevision = json.revision || savedData.revision || (lessonDoc.revision || 1) + 1;
        savedData.revision = newRevision;
        const cacheKey = `lesson_${courseId}_${moduleId}_${lessonDoc.id}`;
        this.lessonContentCache.set(cacheKey, {
          data: savedData,
          expiry: Date.now() + 30000,
          revision: newRevision,
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('shaivika_lesson_updated', { detail: { courseId, moduleId, lessonId: lessonDoc.id, lesson: savedData } }));
          window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId, moduleId, lessonId: lessonDoc.id } }));
        }
        return savedData;
      }
    } catch (err: any) {
      if (err.isConflict || err.statusCode === 409) {
        throw err;
      }
      console.warn('[CourseService] Backend saveLesson API notice, attempting direct Firestore save:', err);
    }

    // 2. Local / Supabase storage fallback when backend API is offline
    const nextRev = (lessonDoc.revision || 1) + 1;
    const updatedPayload = sanitizeJsonPayload({
      ...payload,
      courseId,
      moduleId,
      revision: nextRev,
      lastSavedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const cacheKey = `lesson_${courseId}_${moduleId}_${lessonDoc.id}`;
    this.lessonContentCache.set(cacheKey, {
      data: updatedPayload,
      expiry: Date.now() + 30000,
      revision: nextRev,
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('shaivika_lesson_updated', { detail: { courseId, moduleId, lessonId: lessonDoc.id, lesson: updatedPayload } }));
      window.dispatchEvent(new CustomEvent('shaivika_courses_updated', { detail: { courseId, moduleId, lessonId: lessonDoc.id } }));
    }
    return updatedPayload;
  }

  async batchReorderLessons(courseId: string, updates: any[]): Promise<boolean> {
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/lessons/batch-reorder`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ courseId, updates }),
      });
      if (res.ok) {
        this.courseDetailsCache.delete(courseId);
        this.getCoursesCache.clear();
        return true;
      }
    } catch (e) {
      console.warn('[CourseService] batchReorderLessons error:', e);
    }
    return false;
  }

  async deleteLessonContent(lessonId: string, courseId: string, moduleId: string): Promise<boolean> {
    let deleted = false;

    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/lessons/${lessonId}?courseId=${courseId}&moduleId=${moduleId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        deleted = true;
      }
    } catch (e) {
      console.warn('[CourseService] deleteLessonContent backend notice:', e);
    }

    this.courseDetailsCache.delete(courseId);
    this.getCoursesCache.clear();
    return deleted;
  }

  async deleteModuleContent(moduleId: string, courseId: string): Promise<boolean> {
    let deleted = false;
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/lessons/modules/${moduleId}?courseId=${courseId}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        deleted = true;
      }
    } catch (e) {
      console.warn('[CourseService] deleteModuleContent error:', e);
    }

    this.courseDetailsCache.delete(courseId);
    this.getCoursesCache.clear();
    return deleted;
  }

  async saveModule(courseId: string, moduleDoc: any): Promise<any> {
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/modules`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(moduleDoc),
      });
      if (res.ok) {
        const json = await res.json();
        this.courseDetailsCache.delete(courseId);
        this.getCoursesCache.clear();
        return json.data || moduleDoc;
      }
    } catch (e) {
      console.warn('[CourseService] saveModule backend notice:', e);
    }
    return moduleDoc;
  }

  async deleteModule(moduleId: string, courseId: string): Promise<boolean> {
    let deleted = false;
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(moduleId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        deleted = true;
      }
    } catch (e) {
      console.warn('[CourseService] deleteModule error:', e);
    }
    this.courseDetailsCache.delete(courseId);
    this.getCoursesCache.clear();
    return deleted;
  }

  async getCourseRevisions(courseId: string): Promise<any[]> {
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/revisions`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          return json.data;
        }
      }
    } catch (err) {
      console.warn('[CourseService] getCourseRevisions error:', err);
    }
    return [];
  }

  async restoreCourseRevision(courseId: string, auditId: string): Promise<any> {
    const authHeaders = await getAuthHeadersAsync();
    const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/revisions/${encodeURIComponent(auditId)}/restore`, {
      method: 'POST',
      headers: authHeaders,
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || 'Failed to restore course revision.');
    }
    const json = await res.json();
    this.courseDetailsCache.delete(courseId);
    this.getCoursesCache.clear();
    return json.data;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // CONTENT BLOCK OPERATIONS (Phase 1 Data Foundation)
  // ════════════════════════════════════════════════════════════════════════════

  async getLessonBlocks(courseId: string, moduleId: string, lessonId: string): Promise<any[]> {
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(
        `${API_BASE_URL}/lessons/${encodeURIComponent(lessonId)}/blocks?courseId=${encodeURIComponent(courseId)}&moduleId=${encodeURIComponent(moduleId)}`,
        { headers: authHeaders }
      );
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          return json.data;
        }
      }
    } catch (err) {
      console.warn('[CourseService] getLessonBlocks notice:', err);
    }
    return [];
  }

  async saveLessonBlocks(courseId: string, moduleId: string, lessonId: string, blocks: any[]): Promise<any[]> {
    const authHeaders = await getAuthHeadersAsync();
    const res = await fetch(`${API_BASE_URL}/lessons/${encodeURIComponent(lessonId)}/blocks`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ courseId, moduleId, blocks }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || 'Failed to save lesson blocks.');
    }
    const json = await res.json();
    return json.data || blocks;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // COURSE ASSETS OPERATIONS (Centralized Asset Metadata)
  // ════════════════════════════════════════════════════════════════════════════

  async getCourseAssets(courseId: string): Promise<any[]> {
    try {
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/assets`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          return json.data;
        }
      }
    } catch (err) {
      console.warn('[CourseService] getCourseAssets notice:', err);
    }
    return [];
  }

  async createCourseAsset(courseId: string, assetData: any): Promise<any> {
    const authHeaders = await getAuthHeadersAsync();
    const res = await fetch(`${API_BASE_URL}/courses/${encodeURIComponent(courseId)}/assets`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(assetData),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.message || 'Failed to register course asset.');
    }
    const json = await res.json();
    return json.data;
  }
}

export const courseService = new CourseService();

