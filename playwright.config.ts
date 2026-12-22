import { defineConfig } from '@playwright/test';

const PORT = 4321;

export default defineConfig({
	webServer: {
		command: `pnpm run build && pnpm run preview --port ${PORT} --strictPort`,
		port: PORT,
		reuseExistingServer: false,
		timeout: 120_000
	},
	use: { baseURL: `http://localhost:${PORT}` },
	// Shows failures on the summary page of a run, not only in its log.
	reporter: process.env.CI ? [['list'], ['github']] : 'list',
	testMatch: '**/*.e2e.{ts,js}',
	timeout: 90_000
});
