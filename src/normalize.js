// Port of ingest/normalize.py: same rules file, same steps, same order, so user titles match stored job titles.
const path = require('path');

const rules = require(path.join(__dirname, '..', 'shared', 'rules.json'));

const REMOTE_RES = rules.remote_patterns.map((p) => new RegExp(p));
const NOISE_RES = rules.noise_patterns.map((p) => new RegExp(p, 'g'));
const PUNCT_RE = new RegExp(rules.punctuation_pattern, 'g');
const DASHES_ONLY_RE = /^[-–—]+$/;
// Lowercase lookup so "athens" and "Athens" resolve to the same stored city.
const CITIES = new Map(Object.keys(rules.cities).map((name) => [name.toLowerCase(), name]));

function normalizeTitle(raw) {
  let text = raw.toLowerCase();

  // Remote markers are noise too, so detect them before they are removed.
  const remoteHint = REMOTE_RES.some((re) => re.test(text));

  for (const re of NOISE_RES) text = text.replace(re, ' ');
  text = text.replace(PUNCT_RE, ' ');

  let seniority = null;
  const words = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (Object.hasOwn(rules.seniority, word)) {
      seniority = seniority || rules.seniority[word];
      continue;
    }
    // Leftover separators such as a lone "-" carry no meaning.
    if (DASHES_ONLY_RE.test(word)) continue;
    words.push(Object.hasOwn(rules.abbreviations, word) ? rules.abbreviations[word] : word);
  }

  return {
    normalizedTitle: words.join(' '),
    seniority: seniority || rules.default_seniority,
    remoteHint,
  };
}

function normalizeCity(name) {
  if (typeof name !== 'string') return null;
  return CITIES.get(name.trim().toLowerCase()) || null;
}

module.exports = { normalizeTitle, normalizeCity };
