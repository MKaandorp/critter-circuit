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
	testMatch: '**/*.e2e.{ts,js}',
	timeout: 90_000
});
