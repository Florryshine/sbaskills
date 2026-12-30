'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/community/client';
import { Toaster } from 'sonner';
import { LiveManager } from '@/components/community/LiveManager';
import { Spinner } from '@/components/community/ui';

export default function TutorLivePage() {
  const [communities, setCommunities] = useState(null);
  useEffect(() => { api.get('/api/community/communities').then((data) => setCommunities(data.communities || [])).catch(() => setCommunities([])); }, []);
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl p-6 shadow-sm border">
        <Link href="/tutor" className="text-sm text-brand-blue underline">← Back to Tutor Dashboard</Link>
        <h1 className="text-2xl font-extrabold text-brand-blue mt-2">🔴 Live Audio Lessons</h1>
        <p className="text-sm text-gray-500 mt-1">Schedule live audio sessions, go live, approve raised hands and review attendance.</p>
      </div>
      <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-sm border">
        {communities === null ? <div className="flex justify-center py-10"><Spinner /></div> : <LiveManager communities={communities} />}
      </div>
      <Toaster richColors position="top-center" />
    </div>
  );
}
