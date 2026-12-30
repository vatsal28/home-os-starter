'use strict';
/* The one folder that holds everything private: settings, lists, routine, recipes, push
   keys and backups. It is never inside the web root, so nothing in it can be downloaded. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { ensureDir } = require('./files');
const PUBLIC = path.resolve(__dirname, '..', 'public');

const defaultDir = () => path.resolve(process.env.HOME_OS_DATA || path.join(os.homedir(), '.home-os'));
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r)); };

function dataFolder(dir = defaultDir()) {
  dir = path.resolve(dir);
  if (inside(dir, PUBLIC)) throw new Error('The data folder must be outside the public folder.');
  ensureDir(dir);
  // A link must not lead into the web root either.
  if (inside(fs.realpathSync(dir), fs.realpathSync(PUBLIC))) throw new Error('The data folder must be outside the public folder.');
  ensureDir(path.join(dir, 'routine'));
  ensureDir(path.join(dir, 'backups'));
  return {
    dir,
    settings: path.join(dir, 'settings.json'),
    state: path.join(dir, 'state.json'),
    ticks: path.join(dir, 'shopping-ticks.json'),
    routine: path.join(dir, 'routine'),
    push: path.join(dir, 'push.json'),
    recipes: path.join(dir, 'recipes.sqlite'),
    backups: path.join(dir, 'backups'),
    running: path.join(dir, 'running.json'),
  };
}
module.exports = { dataFolder, defaultDir, inside, PUBLIC };
