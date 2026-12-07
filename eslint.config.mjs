import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      'no-restricted-syntax': [
        'error',
        {
          // On Postgres, findOrCreate creates a pg_temp function, which the production DB user is not allowed to do.
          selector: "CallExpression[callee.property.name='findOrCreate']",
          message: 'Use bulkCreate([row], { ignoreDuplicates: true }) instead: findOrCreate needs the TEMPORARY privilege, which production does not grant.',
        },
      ],
    },
  },
)
