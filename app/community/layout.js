import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { CommunityProvider } from '@/components/community/CommunityProvider';
import { Toaster } from 'sonner';

export const metadata = { title: 'Community — Shiney Brain Academy', description: 'Join subject communities, ask questions and learn with other champions.' };

export default function CommunityLayout({ children }) {
  return (
    <CommunityProvider>
      <Navbar />
      <main className="min-h-[calc(100dvh-4rem)] bg-slate-50">{children}</main>
      <Footer />
      <Toaster richColors position="top-center" duration={4000} visibleToasts={2} />
    </CommunityProvider>
  );
}
