import { NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { requireAdminApi } from '@/lib/require-admin-api';
import { uploadStoredAsset } from '@/lib/storage/videoStorage.js';

export async function POST(request) {
  const __adminGuard = await requireAdminApi();
  if (__adminGuard.response) return __adminGuard.response;
  try {
    // createRouteHandlerClient uses the anon key + user cookies, so it's
    // subject to RLS. Storage/table writes here need to bypass RLS, so we
    // use the real service-role client for the writes, and the cookie
    // client only to identify who's uploading (for created_by).
    const authClient = createRouteHandlerClient();
    const supabase = createAdminClient();

    const formData = await request.formData();
    const title = formData.get('title');
    const description = formData.get('description');
    const audioFile = formData.get('audioFile');
    const coverImage = formData.get('coverImage');

    if (!title || !audioFile) {
      return NextResponse.json(
        { error: 'Title and audio file are required' },
        { status: 400 }
      );
    }

    // ── Upload audio file to storage ──
    const audioBuffer = Buffer.from(await audioFile.arrayBuffer());
    const audioExt = audioFile.name.split('.').pop();
    const audioFileName = `audio-${Date.now()}.${audioExt}`;
    const audioPath = `audio-files/${audioFileName}`;

    const storedAudio = await uploadStoredAsset({
      supabase, bucket: 'audio-files', storagePath: `audio/audio-files/${audioFileName}`,
      buffer: audioBuffer, contentType: audioFile.type || 'application/octet-stream',
    });
    const audioUrl = storedAudio.url;

    // ── Upload cover image (if provided) ──
    let coverImageUrl = null;
    if (coverImage && coverImage.size > 0) {
      const imgBuffer = Buffer.from(await coverImage.arrayBuffer());
      const imgExt = coverImage.name.split('.').pop();
      const imgFileName = `cover-${Date.now()}.${imgExt}`;
      const imgPath = `images/audio/${imgFileName}`;
      try {
        const storedCover = await uploadStoredAsset({
          supabase, bucket: 'audio-images', storagePath: imgPath,
          buffer: imgBuffer, contentType: coverImage.type || 'application/octet-stream',
        });
        coverImageUrl = storedCover.url;
      } catch (imgUploadError) {
        console.warn('Cover image upload failed:', imgUploadError);
      }
    }

    // ── Insert into database ──
    const { data, error } = await supabase
      .from('audio')
      .insert({
        title,
        description: description || null,
        audio_url: audioUrl,
        cover_image: coverImageUrl,
        created_by: (await authClient.auth.getUser()).data.user?.id || null,
      })
      .select()
      .single();

    if (error) {
      console.error('Database insert error:', error);
      return NextResponse.json(
        { error: 'Failed to save audio record: ' + error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data,
      audioUrl,
      coverImageUrl,
    });
  } catch (error) {
    console.error('Audio upload error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}