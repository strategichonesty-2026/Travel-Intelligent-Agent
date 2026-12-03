module.exports = [
  {
    ignores: ['node_modules/**'],
  },
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        module: 'readonly',
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        AbortSignal: 'readonly',
        URLSearchParams: 'readonly',
        __dirname: 'readonly',
        URL: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': 'error',
      'no-undef': 'error',
    },
  },
  {
    files: ['src/public/**/*.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'script',
      globals: { window: 'readonly', document: 'readonly', history: 'readonly', fetch: 'readonly', URL: 'readonly', setTimeout: 'readonly', L: 'readonly' },
    },
  },
  {
    // Browser code: the Test Center page script and Playwright page.evaluate callbacks.
    files: ['src/testCenter/assets/**/*.js', 'test/testCenter/ui.test.js', 'test/uiRedesign.browser.test.js', 'test/lgsExperience.test.js', 'test/lgsStage2.test.js', 'test/lgsBeta.test.js'],
    languageOptions: {
      globals: {
        document: 'readonly',
        window: 'readonly',
        sessionStorage: 'readonly',
        setInterval: 'readonly',
        getComputedStyle: 'readonly',
      },
    },
  },
];
