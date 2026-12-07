// lib/character-director/index.js
// Public entry point of the Camera-Directed Character Animation Engine.
// Shared by the Remotion renderer, the visual editor and the API routes.

const schema = require('./schema');
const camera = require('./camera');
const actions = require('./actions');
const face = require('./face');
const resolve = require('./resolve');
const parse = require('./parse');

module.exports = {
  ...schema,
  ...camera,
  ...actions,
  ...face,
  ...resolve,
  parseScript: parse.parseScript,
  _parse: parse,
  _camera: camera,
};
