import Navbar from '@/components/Navbar';
import { CommunityProvider } from '@/components/community/CommunityProvider';
import { Toaster } from 'sonner';

export const metadata = { title: 'Community — Shiney Brain Academy', description: 'Join subject communities, ask questions and learn with other champions.' };

export default function CommunityLayout({ children }) {
  return (
    <CommunityProvider>
      <Navbar />
      {/* No site footer here: the channel shell is a full-height chat app -
          a scrollable footer below the composer creates dead scroll space. */}
      <main className="bg-slate-50">{children}</main>
      <Toaster richColors position="top-center" duration={4000} visibleToasts={2} />
    </CommunityProvider>
  );
}
