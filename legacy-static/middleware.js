// Vercel Edge Middleware - HTTP Basic Auth for Private Study Site
export const config = {
  matcher: '/:path*',
};

export default function middleware(request) {
  const expectedUser = process.env.SITE_USER;
  const expectedPass = process.env.SITE_PASS;

  // Fail-closed: Deny access if environment variables are missing (in production/deployed environment)
  if (!expectedUser || !expectedPass) {
    // If not running in local test mode, require SITE_USER and SITE_PASS
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      return new Response('401 Unauthorized - Access Denied (SITE_USER and SITE_PASS must be configured in Vercel environment variables)', {
        status: 401,
        headers: {
          'Content-Type': 'text/plain',
        },
      });
    }
  }

  const basicAuth = request.headers.get('authorization');
  if (basicAuth) {
    const authValue = basicAuth.split(' ')[1];
    if (authValue) {
      try {
        const [user, pwd] = atob(authValue).split(':');
        if (expectedUser && expectedPass) {
          if (user === expectedUser && pwd === expectedPass) {
            return; // Authorized
          }
        } else {
          return; // Local environment without auth requirement
        }
      } catch (e) {
        // Decode failed, return 401
      }
    }
  }

  // If env vars are set and auth is missing or invalid, require Basic Auth
  if (expectedUser && expectedPass) {
    return new Response('401 Unauthorized - Private Study Site', {
      status: 401,
      headers: {
        'WWW-Authenticate': 'Basic realm="Private Mock Test Practice"',
        'Content-Type': 'text/plain',
      },
    });
  }

  return;
}
