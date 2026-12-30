import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Award, Briefcase, GraduationCap, Mic, ShieldCheck, Sparkles, Target } from 'lucide-react';

// Public SEO landing for the KaizenQ AI Interviewer. The interview itself
// stays behind login (/dashboard/ai-interviewer); this page is indexable
// and explains the product with internal links to courses and careers.
const FEATURES = [
  {
    icon: Target,
    title: 'Resume-based questions',
    text: 'Upload your resume and the AI mock interview asks from your own skills, projects, achievements, experience, graduation and strengths — not random questions.',
  },
  {
    icon: Mic,
    title: 'Voice mock interview',
    text: 'A meeting-room style interview with camera, microphone, captions and screenshare. Answer by voice or typing, with a repeat button and simple-English questions.',
  },
  {
    icon: Sparkles,
    title: 'Adaptive ML + reinforcement learning',
    text: 'Questions adapt to your level as you answer. No score after every question — one honest final evaluation from all answers, with communication feedback.',
  },
  {
    icon: Award,
    title: 'Course recommendations',
    text: 'Weak answers link to the exact KaizenQ course and skills to learn next, so practice turns into a study plan.',
  },
  {
    icon: Briefcase,
    title: 'Achievement & experience questions',
    text: 'Practice explaining your hackathons, internships, job experience and final-year graduation story the way a real interviewer asks.',
  },
  {
    icon: ShieldCheck,
    title: 'Private and lightweight',
    text: 'Your resume and camera stay in your browser and are not recorded. Voice typing uses your browser speech service, and spoken replies may use our voice server with question text only.',
  },
];

const FAQS = [
  {
    q: 'What is the KaizenQ AI Interviewer?',
    a: 'KaizenQ AI Interviewer is a resume-based AI mock interview tool. It reads your resume in your browser and asks voice questions from your skills, projects, achievements, experience, graduation and strengths, then gives one final evaluation from all your answers and recommends courses for weak topics.',
  },
  {
    q: 'Is the AI mock interview based on my resume?',
    a: 'Yes. Questions come from your resume skills and projects, plus one achievement question, one experience question, one graduation question and one strengths question when your resume shows them.',
  },
  {
    q: 'Do I need a camera for the AI interview?',
    a: 'Camera and microphone make it feel like a real meeting, but a mic-only mode works on laptops without a camera. You can also answer by typing.',
  },
  {
    q: 'Is my resume uploaded to a server?',
    a: 'No. Resume parsing, camera and scoring run locally in your browser; your resume and video are not recorded or uploaded. Voice typing uses your browser speech service, and chat/question text may go to our AI/voice server for replies.',
  },
  {
    q: 'Is the first AI interview free?',
    a: 'Yes. Your first interview with Ananya is free to start — no card and no payment to begin. Practice plans are being planned, and any future price will be shown clearly before you pay.',
  },
  {
    q: 'Who can use the KaizenQ AI Interviewer?',
    a: 'Students and job seekers preparing for AI Engineer, software, data and other technology interviews can practise after signing in to KaizenQ.',
  },
];

export const AiInterviewerLandingPage: React.FC = () => (
  <div className="mx-auto max-w-5xl space-y-10 py-4 sm:py-8">
    <section className="text-center">
      <p className="text-sm font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
        KaizenQ AI Interviewer
      </p>
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl">
        AI Mock Interview Based on Your Resume
      </h1>
      <p className="mx-auto mt-4 max-w-3xl text-base leading-relaxed text-slate-600 dark:text-zinc-300 sm:text-lg">
        Practise a realistic voice interview with questions from your own skills,
        projects, achievements, experience, graduation and strengths. Your first interview is free — no card needed. Get one clear final
        evaluation and the exact KaizenQ course to improve weak topics.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/dashboard/ai-interviewer"
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-blue-600 px-6 py-3 font-extrabold text-white shadow-lg shadow-indigo-200 transition hover:from-indigo-500 hover:to-blue-500 dark:shadow-none"
        >
          Start Free Interview <ArrowRight size={18} />
        </Link>
        <Link
          to="/courses"
          className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 font-bold text-slate-800 transition hover:border-indigo-300 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <GraduationCap size={18} /> Browse Courses
        </Link>
      </div>
    </section>

    <section aria-label="Free first interview" className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-indigo-50 p-6 text-center dark:border-emerald-500/30 dark:from-emerald-950/40 dark:to-indigo-950/40">
        <p className="text-sm font-extrabold uppercase tracking-widest text-emerald-700 dark:text-emerald-300">First interview free</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">Meet Ananya, your friendly AI interviewer</h2>
        <p className="mx-auto mt-2 max-w-2xl text-slate-600 dark:text-zinc-300">Resume-skill theory questions, a close friendly voice conversation, visible progress with no long waits, and one final evaluation at the end. Start free today — no card, no payment to begin.</p>
      </section>

      <section aria-label="AI Interviewer features" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {FEATURES.map((feature) => (
        <article
          key={feature.title}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        >
          <feature.icon className="text-indigo-600 dark:text-indigo-400" size={24} />
          <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">{feature.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-300">{feature.text}</p>
        </article>
      ))}
    </section>

    <section className="rounded-2xl border border-indigo-100 bg-indigo-50 p-6 dark:border-indigo-500/30 dark:bg-indigo-950/30">
      <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">Lightweight and safe by design</h2>
      <p className="mt-2 leading-relaxed text-slate-700 dark:text-zinc-300">
        The interview runs in your browser: resume parsing, question selection,
        voice and scoring are local, so free servers carry no video or resume
        load. Camera, microphone and screenshare never leave your device.
        Only normal page loading uses HTTPS.
      </p>
      <p className="mt-3 text-sm text-slate-600 dark:text-zinc-400">
        Preparing for a job? See <Link className="font-bold text-indigo-700 underline dark:text-indigo-300" to="/careers">KaizenQ internships and careers</Link>,
        learn with the <Link className="font-bold text-indigo-700 underline dark:text-indigo-300" to="/course/generative-ai-agentic-ai">Generative AI course</Link>,
        or explore all <Link className="font-bold text-indigo-700 underline dark:text-indigo-300" to="/courses">online courses in India</Link>.
      </p>
    </section>

    <section aria-label="AI Interviewer frequently asked questions">
      <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white">Frequently Asked Questions</h2>
      <div className="mt-4 space-y-3">
        {FAQS.map((faq) => (
          <article key={faq.q} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <h3 className="font-bold text-slate-900 dark:text-white">{faq.q}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-300">{faq.a}</p>
          </article>
        ))}
      </div>
    </section>
  </div>
);

export default AiInterviewerLandingPage;
