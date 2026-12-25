/**
 Jest settings for the integration tests only. Run them with:
   npx jest -c src/u_Integration_tests/jest.config.js
 The unit tests keep their own settings in backend/jest.config.js.
 The results are also written to src/unit_tests/reports/junit-integration.xml, which the
 test report (scripts/test_report.ts) turns into its own table.
 */

/*
 package.json has its own jest-junit settings (junit.xml, used by the unit tests), and those
 win over reporter options. Environment variables win over both, so the file name is set here.
 */
process.env.JEST_JUNIT_OUTPUT_DIR = 'src/unit_tests/reports';
process.env.JEST_JUNIT_OUTPUT_NAME = 'junit-integration.xml';

/** @type {import('jest').Config} */
module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  roots: ['<rootDir>/src/u_Integration_tests'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/src/u_Integration_tests/setupEnv.js'],
  transform: {
    '^.+\\.(t|j)sx?$': ['@swc/jest', { module: { type: 'commonjs' } }],
  },
  reporters: ['default', 'jest-junit'],
};
