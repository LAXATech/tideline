import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function contentSecurityPolicy(supabaseUrl?: string): string {
  let httpOrigin = 'https://*.supabase.co';
  let wsOrigin = 'wss://*.supabase.co';
  if (supabaseUrl) {
    try {
      const origin = new URL(supabaseUrl).origin;
      httpOrigin = origin;
      wsOrigin = origin.replace(/^http/, 'ws');
    } catch {
      // Fall back to the Supabase wildcard if the URL is malformed.
    }
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${httpOrigin}`,
    `connect-src 'self' ${httpOrigin} ${wsOrigin} https://photon.komoot.io`,
    "form-action 'self'",
  ].join('; ');
}

function securityMetaPlugin(supabaseUrl?: string): Plugin {
  return {
    name: 'tideline-security-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const csp = contentSecurityPolicy(supabaseUrl);
      return html.replace(
        '</head>',
        `    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n  </head>`
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');

  return {
    plugins: [react(), securityMetaPlugin(env.VITE_SUPABASE_URL)],
    server: {
      host: true,
      port: 5173,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-supabase': ['@supabase/supabase-js'],
            'vendor-icons': ['lucide-react'],
          },
        },
      },
    },
  };
});
