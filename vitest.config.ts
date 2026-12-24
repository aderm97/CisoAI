import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['**/*.test.ts'],
        exclude: ['node_modules', 'dist', 'cisoai-ui', 'legacy'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: ['cisoai/**/*.ts'],
            exclude: ['cisoai/**/*.test.ts', 'cisoai/**/index.ts'],
        },
        testTimeout: 10000,
    },
});
