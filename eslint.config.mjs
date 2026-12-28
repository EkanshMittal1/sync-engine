import tseslint from 'typescript-eslint'
export default [
  { ignores: ['**/dist/**', '**/.next/**', '**/generated/**'] },
  ...tseslint.configs.recommended,
]
