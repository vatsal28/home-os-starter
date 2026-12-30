'use strict';
// The port of a script: --port 4650, or a variable, or its usual one.
module.exports = function port(variable, usual) {
  const at = process.argv.indexOf('--port'), said = at > 0 ? process.argv[at + 1] : process.env[variable], n = Number(said || usual);
  if (at > 0 && !said || !Number.isInteger(n) || n < 1 || n > 65535) throw Object.assign(new Error(`${at > 0 ? '--port' : variable} must be a number from 1 to 65535.`), { code: 'PORT' });
  return n;
};
