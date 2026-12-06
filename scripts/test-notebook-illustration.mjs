// Try the AI illustration step on its own, without the app or the database.
//
//   Windows cmd, from the repo folder:
//     node --env-file=.env.local scripts/test-notebook-illustration.mjs "A typical bacterial cell" "Cell wall, Plasma membrane, Nucleoid, Ribosomes, Flagellum, Pili"
//
// It writes notebook-illustration-test.jpg and prints where each label was placed (0-1000).
// Needs GEMINI_API_KEY (or _1.._3) on a project with billing enabled.
import { writeFileSync } from 'node:fs';
import { generateIllustration } from '../lib/notebook-studio/illustrate.mjs';

const [title = 'A typical bacterial cell', labelArg = 'Cell wall, Plasma membrane, Nucleoid, Ribosomes, Flagellum, Pili'] = process.argv.slice(2);
const labels = labelArg.split(',').map((l) => l.trim()).filter(Boolean);

console.log(`Drawing: ${title}\nLabels: ${labels.join(', ')}\n...this takes 15-40 seconds`);
try {
  const art = await generateIllustration({ draw: `${title}, a single simple textbook illustration`, labels });
  writeFileSync('notebook-illustration-test.jpg', Buffer.from(art.dataUri.split(',')[1], 'base64'));
  console.log(`\nModel used: ${art.model}\nSaved notebook-illustration-test.jpg (${art.imgW}x${art.imgH})`);
  console.log(art.pins.length ? 'Label points:' : 'No label could be placed with confidence (the picture would be used without labels).');
  art.pins.forEach((p) => console.log(`  ${p.text.padEnd(22)} x=${p.x} y=${p.y}`));
  const missing = labels.filter((l) => !art.pins.some((p) => p.text === l));
  if (missing.length) console.log('Not placed (left out of the note):', missing.join(', '));
} catch (error) {
  console.error('\nFAILED:', error.message);
  console.error('If this says billing / quota / not available on the free tier, enable billing on the Gemini API project.');
  process.exitCode = 1;
}
