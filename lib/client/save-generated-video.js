export async function saveGeneratedVideo({ blob, title, caption, topic, source, metadata = {}, durationSeconds }) {
  if (!(blob instanceof Blob) || !blob.size) throw new Error('The rendered video is empty.');
  const mimeType = (blob.type || 'video/webm').split(';')[0].toLowerCase();
  const extension = mimeType === 'video/mp4' ? 'mp4' : mimeType === 'video/quicktime' ? 'mov' : 'webm';
  const safeTitle = String(title || 'sba-video').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'sba-video';

  const form = new FormData();
  form.append('file', blob, `${safeTitle}.${extension}`);
  form.append('title', title || 'SBA Creator Video');
  form.append('caption', caption || '');
  form.append('topic', topic || title || '');
  form.append('source', source || '');
  form.append('metadata', JSON.stringify(metadata && typeof metadata === 'object' ? metadata : {}));
  if (Number.isFinite(Number(durationSeconds)) && Number(durationSeconds) > 0) {
    form.append('durationSeconds', String(Number(durationSeconds)));
  }

  const response = await fetch('/api/admin/creator-videos/upload', {
    method: 'POST',
    body: form,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || 'Could not upload the video to the Social Engine.');
  }
  return result;
}
