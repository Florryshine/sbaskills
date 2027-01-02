// Maps JAMB/WAEC subject names to their SBA community classroom slugs.
//
// The seeded subject classrooms are mathematics, english, physics, chemistry
// and biology; literature-in-english, government, crs, irs and economics
// arrive with the 20261231120000 migration. Unknown subjects fall back to
// the community directory so the link never dead-ends.

const CLASSROOM_SLUGS = {
  english: 'english',
  mathematics: 'mathematics',
  biology: 'biology',
  chemistry: 'chemistry',
  physics: 'physics',
  'literature in english': 'literature-in-english',
  'literature': 'literature-in-english',
  government: 'government',
  crs: 'crs',
  'christian religious studies': 'crs',
  irs: 'irs',
  'islamic studies': 'irs',
  economics: 'economics',
};

export function subjectClassroomHref(subject) {
  const slug = CLASSROOM_SLUGS[String(subject || '').trim().toLowerCase()];
  return slug ? `/community/${slug}` : '/community';
}
