const AppError = require('../errors/AppError');
const usersRepository = require('../repositories/usersRepository');
const jobsRepository = require('../repositories/jobsRepository');

// Always 3 queries (user, count, page) whatever the page size, so there is no N+1.
async function getMatches(userId, { page, limit }) {
  const user = await usersRepository.findById(userId);
  if (!user) throw new AppError(404, 'Preferences not found for this user');

  const filter = { titles: user.titles, city: user.city, includeRemote: user.include_remote };
  // Count and page are independent, so run them at the same time.
  const [total, items] = await Promise.all([
    jobsRepository.countMatches(filter),
    jobsRepository.findMatches({ ...filter, limit, offset: (page - 1) * limit }),
  ]);

  return { page, limit, total, totalPages: Math.ceil(total / limit), items };
}

module.exports = { getMatches };
