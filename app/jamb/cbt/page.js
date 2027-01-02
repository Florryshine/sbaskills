import CBTClient from '@/components/cbt/CBTClient';

export const metadata = {
  title: 'JAMB CBT Exam Practice | Shiney Brain Academy',
  description:
    'Sit a full JAMB-style computer-based test: choose your four UTME subjects, answer under exam timing, navigate and flag questions, then review every answer with explanations.',
  alternates: { canonical: 'https://shineybrainacademy.com.ng/jamb/cbt' },
};

export default function Page() {
  return <CBTClient />;
}
