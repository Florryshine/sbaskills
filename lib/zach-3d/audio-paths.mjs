export function getZachSceneAudioFilenames(index, extension) {
  const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
  const safeExtension = String(extension || 'wav')
    .replace(/^\./, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase() || 'wav';

  return {
    sourceFileName: 'scene-' + safeIndex + '-source.' + safeExtension,
    wavFileName: 'scene-' + safeIndex + '-normalized.wav',
  };
}
