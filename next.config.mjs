/**
 * Configuração do Next.js com headers de segurança aplicados globalmente.
 * Equivalente simplificado do next.config.mjs do portal Painel-Gerencial-GrupoABE
 * (sem a lógica de `output: 'standalone'` condicional a Docker/monorepo, que não
 * se aplica a este projeto standalone).
 */

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const isDev = process.env.NODE_ENV !== 'production';

const connectSrc = ["'self'", supabaseUrl].filter(Boolean).join(' ');

/**
 * `media-src 'self' blob:` é obrigatório desde DEC-0100: o áudio da resposta de
 * voz chega do servidor como MP3 em base64 dentro do JSON do turno
 * (`app/api/ia/voz/turno/route.ts`) e vira um `blob:` local via
 * `URL.createObjectURL` antes de ir pro `<audio>` (`lib/ia-voz.ts`). Sem esta
 * diretiva o `default-src 'self'` bloquearia o `blob:` e a IA ficaria muda, sem
 * erro visível no painel — só uma linha no console.
 *
 * `worker-src 'self' blob:` cobre o AudioWorklet de captura. O caminho normal
 * carrega `/ia-voz-captura.worklet.js` (mesma origem, já coberto por
 * `script-src 'self'`); `blob:` está aqui só pro caso de o navegador recusar o
 * módulo estático e a captura cair no caminho alternativo.
 */
const contentSecurityPolicy = isDev
  ? [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      `connect-src ${connectSrc} ws: wss:`,
      "style-src 'self' 'unsafe-inline'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "img-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "font-src 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ].join('; ')
  : [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      `connect-src ${connectSrc}`,
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "img-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "font-src 'self' data:",
      "object-src 'none'",
      "form-action 'self'",
    ].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  ...(isDev
    ? []
    : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
