/** @type {import('eslint').Linter.Config[]} */
const eslintConfig = [
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.next/**"
    ],
  }
];

export default eslintConfig;
