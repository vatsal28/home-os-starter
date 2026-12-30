'use strict';
/* node qa/run.js            every browser suite, one after the other
   node qa/run.js today      only that one. ONLY="swipe" runs the checks with that in the name
   NODE_PATH must lead to playwright-core, and QA_CHROMIUM to a Chromium or Chrome. */
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
// clean-machine.js is not a suite: it clones what is committed, and needs the network for npm.
const all = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !['lib.js', 'look.js', 'run.js', 'clean-machine.js'].includes(f)).map(f => f.slice(0, -3)).sort();
const [first, out] = process.argv.slice(2), names = first && first !== 'all' ? first.split(',') : all;
(async () => {
  let bad = 0; const sums = [];
  for (const name of names) {
    console.log(`\n${name}`);
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, `${name}.js`), ...(out ? [path.join(out, name)] : [])], { env: process.env });
    let said = ''; for (const s of [child.stdout, child.stderr]) s.on('data', d => { said += d; process.stdout.write(d); });
    const status = await new Promise(done => child.on('close', done)), n = said.match(/\d+ pass, \d+ fail/g)?.at(-1);
    if (status || !n) bad++;
    sums.push(`${name}: ${n || 'did not finish'}`);
  }
  console.log(`\n${sums.join('\n')}\n${bad ? `${bad} of ${names.length} suites have a problem` : `all ${names.length} suites pass`}`);
  process.exit(bad ? 1 : 0);
})();
