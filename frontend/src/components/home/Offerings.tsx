import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Award, BookOpen, Briefcase, Check, Terminal, type LucideIcon } from 'lucide-react';
import type { ICourse } from '../../../../shared/types/course';
import { CourseCover } from '@/components/courses/CourseCover';
import { Reveal, SectionHeading } from './Reveal';

interface OfferingProps {
  icon: LucideIcon;
  title: string;
  text: string;
  to: string;
  action: string;
  onClick?: (e: React.MouseEvent) => void;
  className: string;
  /** Tailwind classes for the coloured stage behind the picture. */
  stage: string;
  children: React.ReactNode;
}

const Offering: React.FC<OfferingProps> = ({ icon: Icon, title, text, to, action, onClick, stage, children }) => (
  <article className="group relative flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:border-indigo-300 hover:shadow-xl motion-safe:hover:-translate-y-1 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-600">
    <div aria-hidden="true" className={`flex h-48 items-center justify-center overflow-hidden ${stage}`}>{children}</div>
    <div className="flex flex-1 flex-col gap-2 p-6">
      <h3 className="flex items-center gap-2.5 font-heading text-xl font-bold text-slate-950 dark:text-white">
        <Icon className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-300" aria-hidden="true" /> {title}
      </h3>
      <p className="text-base leading-relaxed text-slate-600 dark:text-slate-400">{text}</p>
      <Link
        to={to}
        onClick={onClick}
        className="mt-auto inline-flex w-fit items-center gap-1.5 pt-2 text-base font-semibold text-indigo-700 after:absolute after:inset-0 after:rounded-3xl dark:text-indigo-300 focus-visible:outline-hidden focus-visible:after:outline-2 focus-visible:after:outline-indigo-500"
      >
        {action} <ArrowRight className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-1" />
      </Link>
    </div>
  </article>
);

const CoursesPicture: React.FC<{ courses: ICourse[] }> = ({ courses }) => {
  const row = courses.slice(0, 8);
  if (row.length === 0) return <BookOpen className="mx-auto h-20 w-20 text-white/90" strokeWidth={1.25} />;
  return (
    <div className="kq-marquee flex w-max gap-4 pr-4">
      {[...row, ...row].map((course, i) => (
        <span key={i} className="w-52 shrink-0 overflow-hidden rounded-xl bg-white shadow-lg dark:bg-slate-800">
          <CourseCover course={course} compact className="h-24 w-full" />
          <span className="block truncate px-3 py-2 text-sm font-semibold text-slate-900 dark:text-white">{course.title}</span>
        </span>
      ))}
    </div>
  );
};

const LabPicture: React.FC = () => (
  <div className="grid grid-cols-2 gap-2.5 font-mono text-sm">
    {[['Java', 'System.out.println();'], ['Python', 'print("Hello")'], ['SQL', 'SELECT * FROM users;'], ['Linux', '$ ls -la']].map(([name, code], i) => (
      <motion.span
        key={name}
        initial={{ opacity: 0, scale: 0.85 }}
        whileInView={{ opacity: 1, scale: 1 }}
        viewport={{ once: true }}
        transition={{ delay: 0.15 + i * 0.12, duration: 0.35 }}
        className="w-36 rounded-xl bg-white/10 px-3 py-2.5 ring-1 ring-white/20"
      >
        <span className="block font-sans font-semibold text-white">{name}</span>
        <span className="block truncate text-xs text-sky-200">{code}</span>
      </motion.span>
    ))}
  </div>
);

const InternshipPicture: React.FC = () => (
  <ol className="relative w-full max-w-xs space-y-4 px-6">
    <motion.span
      className="absolute bottom-3 left-9 top-3 w-0.5 origin-top bg-white/60"
      initial={{ scaleY: 0 }}
      whileInView={{ scaleY: 1 }}
      viewport={{ once: true }}
      transition={{ duration: 1.2 }}
    />
    {['Project and milestones', 'Mentor feedback', 'Completion certificate'].map((label, i) => (
      <motion.li
        key={label}
        initial={{ opacity: 0, x: 16 }}
        whileInView={{ opacity: 1, x: 0 }}
        viewport={{ once: true }}
        transition={{ delay: 0.25 + i * 0.3 }}
        className="relative flex items-center gap-3 font-semibold text-white"
      >
        <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full bg-[#ffffff] text-[#047857]">
          <Check className="h-4 w-4" strokeWidth={3} />
        </span>
        {label}
      </motion.li>
    ))}
  </ol>
);

const CertificatePicture: React.FC = () => (
  <div className="relative w-64 rounded-xl bg-[#ffffff] p-5 text-center text-[#0f172a] shadow-2xl transition-transform duration-500 -rotate-3 motion-safe:group-hover:rotate-0 motion-safe:group-hover:scale-105">
    <Award className="mx-auto h-9 w-9 text-violet-600" />
    <p className="mt-1.5 font-heading font-bold">Certificate</p>
    <p className="text-sm text-[#475569]">with its own ID</p>
    <motion.span
      initial={{ scale: 0 }}
      whileInView={{ scale: 1 }}
      viewport={{ once: true }}
      transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.4 }}
      className="absolute -bottom-3 -right-4 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white"
    >
      <Check className="h-4 w-4" /> Genuine
    </motion.span>
  </div>
);

export const Offerings: React.FC<{ courses: ICourse[]; onOpenLab: (e: React.MouseEvent, to: string) => void }> = ({ courses, onOpenLab }) => {
  const lab = '/dashboard/practice-lab';
  const items: OfferingProps[] = [
    {
      icon: BookOpen, title: 'Structured courses', to: '/courses', action: 'Browse courses',
      text: 'Clear learning paths across programming, AI, cloud, data, design and business.',
      className: 'lg:col-span-7', stage: '!justify-start bg-linear-to-br from-indigo-600 to-blue-700',
      children: <CoursesPicture courses={courses} />,
    },
    {
      icon: Terminal, title: 'Practice IDE and labs', to: lab, action: 'Open the IDE', onClick: (e) => onOpenLab(e, lab),
      text: 'Run Java, Python, SQL and Linux in the browser and see the result straight away.',
      className: 'lg:col-span-5', stage: 'bg-linear-to-br from-slate-900 to-sky-900',
      children: <LabPicture />,
    },
    {
      icon: Briefcase, title: 'Mentored internships', to: '/careers#internships-hero', action: 'See openings',
      text: 'Work on 8–12 week projects with milestones, mentor feedback and a completion certificate.',
      className: 'lg:col-span-5', stage: 'bg-linear-to-br from-emerald-700 to-teal-800',
      children: <InternshipPicture />,
    },
    {
      icon: Award, title: 'Verified certificates', to: '/verify-certificate', action: 'Verify a certificate',
      text: 'Every certificate has its own ID, so employers can check that it is genuine in seconds.',
      className: 'lg:col-span-7', stage: 'bg-linear-to-br from-violet-700 to-indigo-800',
      children: <CertificatePicture />,
    },
  ];
  return (
    <section className="space-y-8">
      <SectionHeading title="Everything in" accent="one place" text="From your first lesson to your first internship." />
      <div className="grid md:grid-cols-2 lg:grid-cols-12 gap-5">
        {items.map((item, i) => (
          <Reveal key={item.title} delay={(i % 2) * 0.1} className={item.className}>
            <Offering {...item} />
          </Reveal>
        ))}
      </div>
    </section>
  );
};
