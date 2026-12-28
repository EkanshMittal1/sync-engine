# Strict peer installation

The specified Next config pulled eslint-plugin-import 2.32.0, eslint-plugin-react
7.37.5 and eslint-plugin-jsx-a11y 6.10.2, which all rejected ESLint 10.17.0.
Use the chapter 2 fallback, ESLint 9.39.4, with strict peers still on.
[ESLint 9](https://eslint.org/docs/v9.x/use/getting-started) is end-of-life.
Revisit before production. Disable optional SSH acceleration builds for the
test tooling. No SSH transport is needed for local tests.
