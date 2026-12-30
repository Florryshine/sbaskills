const wordsIn = text => String(text || '').trim().split(/\s+/u).filter(Boolean);

function buildWordChunkCaptions(narration, start, end, scaleRange) {
  const words = wordsIn(narration);
  if (!words.length) return [];
  const duration = end - start;
  const captions = [];
  for (let offset = 0; offset < words.length; offset += 4) {
    const phrase = words.slice(offset, offset + 4);
    const phraseStart = start + duration * offset / words.length;
    const phraseEnd = start + duration * Math.min(words.length, offset + phrase.length) / words.length;
    captions.push({ text: phrase.join(' '), start: scaleRange(phraseStart), end: scaleRange(phraseEnd) });
  }
  return captions;
}

export function alignZachPlanToAudio(inputPlan, audioDurationSeconds, sceneAudioDurations = null) {
  let measuredSceneDurations = sceneAudioDurations ? [...sceneAudioDurations] : null;
  if (!inputPlan || !Array.isArray(inputPlan.scenes) || inputPlan.scenes.length === 0) {
    throw new TypeError('A scene plan is required for audio duration alignment.');
  }
  if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds < 1 || audioDurationSeconds > 480) {
    throw new RangeError('Audio duration must be between 1 and 480 seconds.');
  }
  if (sceneAudioDurations !== null) {
    if (!Array.isArray(sceneAudioDurations) || sceneAudioDurations.length !== inputPlan.scenes.length || sceneAudioDurations.some(value => !Number.isFinite(value) || value <= 0)) throw new TypeError('Per-scene audio durations must match the scene count and be positive.');
    const sum = measuredSceneDurations.reduce((total, value) => total + value, 0);
    if (Math.abs(sum - audioDurationSeconds) > 0.25) throw new RangeError('Per-scene audio durations do not match the complete narration duration.');
    measuredSceneDurations[measuredSceneDurations.length - 1] += audioDurationSeconds - sum;
  }
  const sceneWordCounts = inputPlan.scenes.map(scene => wordsIn(scene.narration).length);
  const totalWords = sceneWordCounts.reduce((sum, count) => sum + count, 0);
  if (!totalWords) throw new TypeError('Scene narration is empty; audio duration cannot be aligned.');
  let cursor = 0;
  const scenes = inputPlan.scenes.map((scene, index) => {
    const oldStart = scene.start;
    const oldDuration = scene.end - scene.start;
    const sceneDuration = measuredSceneDurations
      ? measuredSceneDurations[index]
      : index === inputPlan.scenes.length - 1 ? audioDurationSeconds - cursor : audioDurationSeconds * sceneWordCounts[index] / totalWords;
    const start = cursor;
    const end = measuredSceneDurations ? cursor + sceneDuration : index === inputPlan.scenes.length - 1 ? audioDurationSeconds : cursor + sceneDuration;
    const scaleTime = time => start + ((time - oldStart) / oldDuration) * sceneDuration;
    const actions = (scene.actions || []).map(action => ({
      ...action,
      start: Math.max(start, Math.min(end, scaleTime(action.start))),
      end: Math.max(start, Math.min(end, scaleTime(action.end))),
    })).filter(action => action.end > action.start);
    const existingSpeaker = actions.find(action => action.type === 'talk')?.characterId;
    const speakerId = scene.speakerId && scene.characters.includes(scene.speakerId)
      ? scene.speakerId
      : existingSpeaker || scene.characters[0];
    if (speakerId && !actions.some(action => action.type === 'talk')) {
      actions.push({ characterId: speakerId, type: 'talk', start, end });
    }
    const soundEffects = (scene.soundEffects || []).map(cue => ({ ...cue, at: scaleTime(cue.at) }));
    const effects = (scene.effects || []).map(effect => ({ ...effect, start: scaleTime(effect.start), end: scaleTime(effect.end) }));
    // Approved caption text is preserved and only re-timed onto the measured
    // narration; mechanical word chunks are the fallback when a scene has none.
    const scaleRange = value => Math.max(start, Math.min(end, value));
    const captions = Array.isArray(scene.captions) && scene.captions.length
      ? scene.captions
          .map(caption => ({ ...caption, start: scaleRange(scaleTime(caption.start)), end: scaleRange(scaleTime(caption.end)) }))
          .filter(caption => caption.end > caption.start)
      : buildWordChunkCaptions(scene.narration, start, end, scaleRange);
    cursor = end;
    return { ...scene, start, end, actions, captions, soundEffects, effects };
  });
  // Cumulative float arithmetic can leave the final scene end a fraction above
  // the plan duration; clamp it exactly so validation never fails on drift.
  if (scenes.length) {
    const last = scenes[scenes.length - 1];
    last.end = audioDurationSeconds;
    if (last.end <= last.start) last.start = Math.max(0, audioDurationSeconds - 0.05);
    for (const action of last.actions) {
      action.start = Math.min(action.start, last.end);
      action.end = Math.min(action.end, last.end);
      if (action.end <= action.start) action.end = Math.min(last.end, action.start + 0.05);
    }
    for (const caption of last.captions) {
      caption.end = Math.min(caption.end, last.end);
      if (caption.end <= caption.start) caption.start = Math.max(last.start, caption.end - 0.05);
    }
  }
  return Object.freeze({ ...inputPlan, durationSeconds: audioDurationSeconds, scenes });
}
