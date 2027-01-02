export const STUDENT_UNIVERSES = [
  {
    id: 'jamb',
    title: 'JAMB',
    subtitle: 'UTME preparation',
    description: 'Prepare for UTME with lessons, questions, full CBT, mock exams and admission guidance.',
    href: '/jamb',
    icon: '🎓',
    audience: 'JAMB candidates',
  },
  {
    id: 'waec-neco',
    title: 'WAEC & NECO',
    subtitle: 'O’Level preparation',
    description: 'Study subjects, revise topics and prepare for WAEC and NECO examinations.',
    href: '/waec-neco',
    icon: '📚',
    audience: 'Secondary school students',
  },
  {
    id: 'post-utme',
    title: 'Post-UTME',
    subtitle: 'University screening',
    description: 'Prepare for post-UTME screening and research institution-specific admission requirements.',
    href: '/post-utme',
    icon: '🎯',
    audience: 'Admission candidates',
  },
  {
    id: 'university',
    title: 'University',
    subtitle: 'Undergraduate success',
    description: 'Find academic support, CGPA tools, study resources and practical skills for university life.',
    href: '/university',
    icon: '🏫',
    audience: 'Undergraduates',
  },
  {
    id: 'ai-skills',
    title: 'AI & Skills',
    subtitle: 'Practical digital skills',
    description: 'Explore practical technology, creative, business and career learning pathways.',
    href: '/ai-skills',
    icon: '🚀',
    audience: 'Skills learners',
  },
];

export const STUDENT_DESTINATIONS = [
  { id: 'learning', title: 'Learning', description: 'Lessons, subjects, books, revision materials and audio learning.', icon: '📚', href: '/jamb' },
  { id: 'practice', title: 'Practice', description: 'Past questions, quizzes, CBT and mock examinations.', icon: '✍️', href: '/jamb/practice' },
  { id: 'community', title: 'Community', description: 'Classrooms, discussions, study groups and live learning.', icon: '👥', href: '/community' },
  { id: 'games', title: 'Games', description: 'Revision games, challenges, boss battles and leaderboards.', icon: '🎮', href: '/games' },
  { id: 'tools', title: 'Tools', description: 'Calculators, admission checkers and study planning tools.', icon: '🛠️', href: '/tools' },
  { id: 'progress', title: 'My progress', description: 'Your performance, mastery, goals and achievements.', icon: '📈', href: '/dashboard' },
];

export function getStudentUniverse(id) {
  return STUDENT_UNIVERSES.find((universe) => universe.id === id) || null;
}
