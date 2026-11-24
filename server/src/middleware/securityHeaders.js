const config = require('../config');

module.exports = function securityHeaders(req, res, next) {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  const imgSrc = config.MEDIA_MIRRORED
    ? "'self' data:"
    : "'self' data: https://u1.oliveboard.in https://cms-cdn.classplus.co https://s1.practicemock.com https://static-appxdb-v2.akamai.net.in https://appx-db.akamai.net.in https://appxcontent.kaxa.in https://hranker.com";

  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; ` +
    `img-src ${imgSrc}; font-src 'self'; ` +
    `connect-src 'self'; frame-ancestors 'none';`
  );
  next();
};
