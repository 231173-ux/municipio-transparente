import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', '.test-results', 'verificar.js', 'verificar.cjs']),
  { files: ['**/*.{js,jsx,mjs}'], extends: [js.configs.recommended] },
  {
    files: ['src/**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  { files: ['backend/**/*.js', 'tools/**/*.mjs', '*.config.js'], languageOptions: { globals: globals.node } },
  { files: ['tools/verify-ui.mjs', 'tools/verify-payments.mjs', 'tools/verify-municipal.mjs'], languageOptions: { globals: { ...globals.browser, ...globals.node } } },
])
