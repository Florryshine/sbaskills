import MockHub from '@/components/cbt/MockHub';

export const metadata = {
  title: 'JAMB Mock Exams | Shiney Brain Academy',
  description:
    'Sit full JAMB mock examinations for Science, Arts and Social Science combinations — timed, navigable and scored like the real UTME, with complete answer review afterwards.',
  alternates: { canonical: 'https://shineybrainacademy.com.ng/jamb/mock' },
};

export default function Page() {
  return <MockHub />;
}
