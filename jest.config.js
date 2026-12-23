/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testTimeout: 30000,
  testPathIgnorePatterns:
    process.env.YOUTUBE_NOTES_LIVE === '1' ? [] : ['/test/live\\.e2e-spec\\.ts$'],
};
