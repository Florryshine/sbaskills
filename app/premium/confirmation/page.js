import PremiumConfirmation from '@/components/premium/PremiumConfirmation';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Confirm Premium Payment — Shiney Brain Academy' };

export default function PremiumConfirmationPage({ searchParams }) {
  return <PremiumConfirmation reference={searchParams?.reference || ''} />;
}
