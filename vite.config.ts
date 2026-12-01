import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:demo` produces a single self-contained HTML file running in demo mode.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'demo' ? [react(), viteSingleFile()] : [react()],
  define: mode === 'demo' ? { 'import.meta.env.VITE_FORCE_DEMO': JSON.stringify('true') } : {},
}));
