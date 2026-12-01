const AppError = require('../errors/AppError');
const { normalizeTitle, normalizeCity } = require('../normalize');
const usersRepository = require('../repositories/usersRepository');

async function savePreferences(id, { titles, city, include_remote: includeRemote }) {
  // Store titles in the same normalized form as jobs.normalized_title so matching is a plain equality.
  const normalized = [...new Set(titles.map((t) => normalizeTitle(t).normalizedTitle).filter(Boolean))];
  if (normalized.length === 0) throw new AppError(400, 'No valid titles after normalization');

  let storedCity = null;
  if (city !== undefined && city !== null) {
    storedCity = normalizeCity(city);
    if (!storedCity) throw new AppError(400, 'Unknown city');
  }

  return usersRepository.upsertPreferences({ id, titles: normalized, city: storedCity, includeRemote });
}

module.exports = { savePreferences };
