import { defineConfig, loadEnv } from 'vite';
import { firebaseMessagingWorker } from './build/firebaseMessagingWorker.js';
import react from '@vitejs/plugin-react';
import path from 'path';
import { stagingEnvProblems } from './src/utils/stagingEnv.js';

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('VITE_'))) };
  // `.env` is loaded in every mode and points to production, so staging must override every address.
  const problems = mode === 'staging' ? stagingEnvProblems(env) : [];
  if (problems.length) {
    throw new Error(`Staging cannot start:\n- ${problems.join('\n- ')}\nSet them in .env.staging.local (see .env.staging.example).`);
  }

  return {
    plugins: [react(), firebaseMessagingWorker(env)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
