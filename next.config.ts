/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['@ai-sdk/mcp', '@modelcontextprotocol/sdk'],
  allowedDevOrigins: ['172.16.3.36', '172.16.6.82', 'localhost', '127.0.0.1'],
  async headers() {
    // ANGULAR_ORIGIN — set this env var to the Angular admin app's URL in each environment.
    // e.g. https://admin.example.com  (no trailing slash)
    // Leave unset to disable cross-origin access (standalone-only mode).
    const angularOrigin = process.env.ANGULAR_ORIGIN;
    if (!angularOrigin) return [];

    const corsHeaders = [
      { key: 'Access-Control-Allow-Origin',      value: angularOrigin },
      { key: 'Access-Control-Allow-Methods',     value: 'GET, POST, OPTIONS' },
      { key: 'Access-Control-Allow-Headers',     value: 'Content-Type' },
      { key: 'Access-Control-Allow-Credentials', value: 'true' },
    ];

    return [
      { source: '/api/auth/login',  headers: corsHeaders },
      { source: '/api/auth/logout', headers: corsHeaders },
      { source: '/api/auth/me',     headers: corsHeaders },
      { source: '/api/chat',        headers: corsHeaders },
    ];
  },
};


export default nextConfig;