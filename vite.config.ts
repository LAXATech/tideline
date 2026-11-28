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

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '');
  const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim();
  const supabaseKey = (env.VITE_SUPABASE_ANON_KEY || '').trim();
  let supabaseUrlUsesHttps = false;
  try {
    supabaseUrlUsesHttps = new URL(supabaseUrl).protocol === 'https:';
  } catch {
    // The configuration error below provides the actionable build failure.
  }

  if (
    command === 'build' &&
    (!supabaseUrl ||
      !supabaseKey ||
      !supabaseUrlUsesHttps ||
      supabaseUrl.includes('your-project-ref') ||
      /your-supabase|your-anon|placeholder/i.test(supabaseKey))
  ) {
    throw new Error(
      'Missing, insecure, or placeholder Supabase configuration. Set VITE_SUPABASE_URL to an HTTPS Project URL and VITE_SUPABASE_ANON_KEY in the build environment (for Vercel: Project Settings → Environment Variables, Production and Preview), then redeploy.'
    );
  }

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
