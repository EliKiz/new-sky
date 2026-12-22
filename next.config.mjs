// Keep the browser on one origin for both native and hydrated form submissions.
const api = 'http://127.0.0.1:3010';

export default {
  devIndicators: false,
  serverExternalPackages: ['@electric-sql/pglite'],
  async rewrites() {
    return [
      { source: "/probe", destination: api + "/probe" },
      { source: '/demo-session', destination: api + '/demo-session' },
      { source: '/authors/7/follow', destination: api + '/api/authors/7/follow' },
      { source: '/reset-follow', destination: api + '/reset-follow' },
    ];
  },
};
