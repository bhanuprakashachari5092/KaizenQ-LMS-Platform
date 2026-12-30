import { getOptimizedImageUrl } from '../../utils/imageOptimizer.ts';

export interface CourseLike {
  slug?: string;
  title?: string;
  category?: string;
  thumbnail?: string;
  thumbnailUrl?: string;
  coverImage?: string;
  coverImageUrl?: string;
  banner?: string;
}

/**
 * Curated cover for every catalogue course, audited course by course.
 * A photo id means that exact picture was checked and matches the subject;
 * null means a designed KaizenQ cover (public/assets/course-covers/<slug>.svg),
 * used where the old stock photo was wrong, duplicated or a literal metaphor
 * (cargo ship for Docker, resort pool for Microbiology, iPhone for Android).
 * No two courses share a picture.
 */
export const COURSE_COVERS: Record<string, string | null> = {
  'linux-systems-administration-mastery': null,
  'git-github-mastery': null,
  'database-management-system': null,
  'kubernetes-complete-course-beginner-to-advanced': null,
  'react-js-complete-course': '1633356122544-f134324a6cee',
  'c-programming': null,
  'python-through-oops': null,
  'java-through-oops': null,
  'javascript': '1579468118864-1b9ea3c0db4a',
  'nodejs': '1627398242454-45a1465c2479',
  'data-structures-and-algorithms': null,
  'web-development': '1547658719-da2b51169166',
  'typescript': '1516116216624-53e697fedbea',
  'nextjs': '1555066931-4365d14bab8c',
  'docker': null,
  'aws': null,
  'ui-ux-design': '1581291518857-4e27b48ff24e',
  'graphic-design': '1626785774573-4b799315345d',
  'autocad': '1581092580497-e0d23cbdf1dc',
  'catia': null,
  'car-design': null,
  'product-management': '1552664730-d307ca884978',
  'advanced-product-management-masterclass': null,
  'investment-banking': '1560179707-f14e90ef3623',
  'entrepreneurship': '1454165804606-c3d57bc86b40',
  'human-resource-management': '1521737604893-d14cc237f11d',
  'supply-chain-management': '1586528116311-ad8dd3c8310d',
  'stock-market-and-trading': '1611974789855-9c2a0a7236a3',
  'digital-marketing': '1432888622747-4eb9a8efeb07',
  'finance-fundamentals': '1554224155-6726b3ff858f',
  'embedded-systems': '1558346490-a72e53ae2d4f',
  'vlsi-design': null,
  'robotics': '1485827404703-89b55fcc595e',
  'ic-engine': '1537462715879-360eeb61a0ad',
  'construction-planning-structural-analysis-revit': '1541888946425-d81bb19240f5',
  'industrial-robotics-automation': '1581091226825-a6a2a5aee158',
  'drone-engineering-technology': '1473968512647-3e447244af8f',
  'hybrid-electric-vehicles': '1593941707882-a5bba14938c7',
  'petroleum-engineering': null,
  'nano-technology': null,
  'bioinformatics': '1579154204601-01588f351e67',
  'genetic-engineering': '1628595351029-c2bf17511435',
  'microbiology': null,
  'molecular-biology': '1576086213369-97a306d36557',
  'nutrition-health-management': '1490645935967-10de6ba17061',
  'clinical-sas': null,
  'pharmacovigilance': null,
  'medical-coding': '1576091160550-2173dba999ef',
  'data-science': '1551288049-bebda4e38f71',
  'data-analytics': '1460925895917-afdab827c52f',
  'business-analytics': '1518186285589-2f7649de83e0',
  'machine-learning': null,
  'artificial-intelligence': '1677442136019-21780ecad995',
  'generative-ai-agentic-ai': null,
  'python-full-stack-development': null,
  'java-full-stack-development': '1587620962725-abab7fe55159',
  'android-app-development': null,
  'web3-development': '1639762681485-074b7f938ba0',
  'metaverse-development': '1617802690992-15d93263d3a9',
  'microsoft-azure-cloud-architect': null,
  'devops-engineering': '1558494949-ef010cbdcc31',
  'ai-domain-fundamentals': null,
  'ai-ml-engineering': null,
  'ar-vr-development': '1593508512255-86ab42a8e620',
  'quantum-computing': null,
  'cyber-security': null,
  'ccna-200-301-networking': '1544197150-b99a580bb7a8',
  'power-bi-data-analytics': null,
  'sap-fico-finance-controlling': null,
  'servicenow-csa-administration': null,
  'salesforce-administration-crm': null,
  'sap-successfactors-employee-central': null,
  'microsoft-excel-advanced': null,
  'matlab-engineering-computing': null,
  'selenium-testing-java': null,
  'blockchain-development': null,
  'internet-of-things-iot': '1558002038-1055907df827',
  'food-technology': '1504674900247-0877df9cc836',
  'sensory-science': '1414235077428-338989a2e8c0',
  'aspen-plus-process-simulation': '1513828583688-c52646db42da',
  'acca-f4-corporate-business-law': '1589829545856-d10d557cf95f',
  'career-placement-interview-mastery': '1521791136064-7986c2920216',
  'psychology-fundamentals': '1559757148-5c350d0d3c56',
};

/** Short cover title shown on the thumbnail, specific to each course. */
export const COURSE_LABELS: Record<string, string> = {
  'linux-systems-administration-mastery': 'Linux Administration',
  'git-github-mastery': 'Git & GitHub',
  'database-management-system': 'Database Management (DBMS)',
  'kubernetes-complete-course-beginner-to-advanced': 'Kubernetes',
  'react-js-complete-course': 'React JS',
  'c-programming': 'C Programming',
  'python-through-oops': 'Python Through OOPs',
  'java-through-oops': 'Java Through OOPs',
  'javascript': 'JavaScript',
  'nodejs': 'Node.js & Express',
  'data-structures-and-algorithms': 'Data Structures & Algorithms',
  'web-development': 'Web Development',
  'typescript': 'TypeScript',
  'nextjs': 'Next.js',
  'docker': 'Docker',
  'aws': 'AWS Cloud',
  'ui-ux-design': 'UI/UX Design',
  'graphic-design': 'Graphic Design',
  'autocad': 'AutoCAD',
  'catia': 'CATIA',
  'car-design': 'Car Design',
  'product-management': 'Product Management',
  'advanced-product-management-masterclass': 'Advanced Product Management',
  'investment-banking': 'Investment Banking',
  'entrepreneurship': 'Entrepreneurship',
  'human-resource-management': 'Human Resource Management',
  'supply-chain-management': 'Supply Chain Management',
  'stock-market-and-trading': 'Stock Market & Trading',
  'digital-marketing': 'Digital Marketing',
  'finance-fundamentals': 'Finance Fundamentals',
  'embedded-systems': 'Embedded Systems',
  'vlsi-design': 'VLSI Design',
  'robotics': 'Robotics',
  'ic-engine': 'IC Engine',
  'construction-planning-structural-analysis-revit': 'Construction Planning & REVIT',
  'industrial-robotics-automation': 'Industrial Robotics & Automation',
  'drone-engineering-technology': 'Drone Engineering',
  'hybrid-electric-vehicles': 'Hybrid & Electric Vehicles',
  'petroleum-engineering': 'Petroleum Engineering',
  'nano-technology': 'Nano Technology',
  'bioinformatics': 'Bioinformatics',
  'genetic-engineering': 'Genetic Engineering',
  'microbiology': 'Microbiology',
  'molecular-biology': 'Molecular Biology',
  'nutrition-health-management': 'Nutrition & Health',
  'clinical-sas': 'Clinical SAS',
  'pharmacovigilance': 'Pharmacovigilance',
  'medical-coding': 'Medical Coding',
  'data-science': 'Data Science',
  'data-analytics': 'Data Analytics',
  'business-analytics': 'Business Analytics',
  'machine-learning': 'Machine Learning',
  'artificial-intelligence': 'Artificial Intelligence',
  'generative-ai-agentic-ai': 'Generative AI & Agentic AI',
  'python-full-stack-development': 'Python Full Stack',
  'java-full-stack-development': 'Java Full Stack',
  'android-app-development': 'Android App Development',
  'web3-development': 'Web3 Development',
  'metaverse-development': 'Metaverse Development',
  'microsoft-azure-cloud-architect': 'Microsoft Azure',
  'devops-engineering': 'DevOps Engineering',
  'ai-domain-fundamentals': 'AI Domain Fundamentals',
  'ai-ml-engineering': 'AI/ML Engineering',
  'ar-vr-development': 'AR/VR Development',
  'quantum-computing': 'Quantum Computing',
  'cyber-security': 'Cyber Security',
  'ccna-200-301-networking': 'CCNA 200-301 Networking',
  'power-bi-data-analytics': 'Power BI Data Analytics',
  'sap-fico-finance-controlling': 'SAP FICO',
  'servicenow-csa-administration': 'ServiceNow CSA',
  'salesforce-administration-crm': 'Salesforce Administration',
  'sap-successfactors-employee-central': 'SAP SuccessFactors',
  'microsoft-excel-advanced': 'Microsoft Excel Advanced',
  'matlab-engineering-computing': 'MATLAB',
  'selenium-testing-java': 'Selenium Testing with Java',
  'blockchain-development': 'Blockchain Development',
  'internet-of-things-iot': 'Internet of Things (IoT)',
  'food-technology': 'Food Technology',
  'sensory-science': 'Sensory Science',
  'aspen-plus-process-simulation': 'Aspen Plus Simulation',
  'acca-f4-corporate-business-law': 'ACCA F4 Corporate & Business Law',
  'career-placement-interview-mastery': 'Career & Interview Mastery',
  'psychology-fundamentals': 'Psychology Fundamentals',
};

const stockPhoto = (id: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=640&h=360&fm=webp&q=75`;

export function getCourseLabel(course: CourseLike): string {
  const slug = String(course.slug || '').toLowerCase();
  if (COURSE_LABELS[slug]) return COURSE_LABELS[slug];
  return (course.title || 'KaizenQ Course')
    .replace(/\s*—.*$/, '')
    .replace(/\s+(Complete Course|Masterclass|Fundamentals Course)$/i, '')
    .trim();
}

/**
 * An uploaded cover comes first, then the curated picture for the course,
 * then its catalogue photo. Designed covers are local SVGs, so a course
 * thumbnail never depends on a stock photo loading.
 */
export function getCourseCover(course: CourseLike): string | null {
  const urls = [
    course.thumbnail, course.thumbnailUrl, course.coverImage, course.coverImageUrl, course.banner,
  ].filter((url): url is string => typeof url === 'string' && url !== '' && !url.includes('placeholder'));
  const isStock = (url: string) => url.includes('images.unsplash.com');

  const uploaded = urls.find((url) => /^https?:\/\//.test(url) && !isStock(url));
  if (uploaded) return getOptimizedImageUrl(uploaded, { width: 800 });

  const slug = String(course.slug || '').toLowerCase();
  if (slug in COURSE_COVERS) {
    const curated = COURSE_COVERS[slug];
    return curated ? stockPhoto(curated) : `/assets/course-covers/${slug}.svg`;
  }

  const catalogue = urls.find(isStock)?.match(/photo-([\w-]+)/)?.[1];
  return catalogue ? stockPhoto(catalogue) : urls[0] ?? null;
}
