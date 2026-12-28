import tseslint from 'typescript-eslint'
export default [
  { ignores: ['**/dist/**', '**/.next/**', '**/generated/**'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'Identifier[name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/], Literal[value=/^\\$(queryRawUnsafe|executeRawUnsafe)$/]',
          message: 'Use Prisma models or tagged SQL templates.',
        },
      ],
    },
  },
]
