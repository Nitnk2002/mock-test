const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');

test('SEC-19: Client HTML does not contain inline scripts (CSP script-src self compliance)', () => {
  const indexPath = path.resolve(__dirname, '../../client/index.html');
  const indexHtml = fs.readFileSync(indexPath, 'utf8');

  // Regex to match inline script tags with content (excluding external src="..." tags)
  const inlineScriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  const matches = [...indexHtml.matchAll(inlineScriptRegex)];
  
  // Filter out any type="application/json" or empty tags if any
  const actualInlineExecutableScripts = matches.filter(m => {
    const fullTag = m[0];
    const content = m[1].trim();
    if (!content) return false;
    if (fullTag.includes('type="application/json"')) return false;
    return true;
  });

  assert.strictEqual(
    actualInlineExecutableScripts.length,
    0,
    `Found inline scripts in client/index.html: ${actualInlineExecutableScripts.map(m => m[0]).join('\n')}`
  );

  // Verify MathJax config is loaded from self-hosted vendor path
  assert.match(
    indexHtml,
    /<script[^>]*src="\/vendor\/mathjax\/mathjax-config\.js"[^>]*><\/script>/,
    'MathJax config should be loaded via external script tag from /vendor/mathjax/mathjax-config.js'
  );
});

test('SEC-19: Built client dist/index.html does not contain inline scripts', () => {
  const distIndexPath = path.resolve(__dirname, '../../client/dist/index.html');
  if (fs.existsSync(distIndexPath)) {
    const distHtml = fs.readFileSync(distIndexPath, 'utf8');
    const inlineScriptRegex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    const matches = [...distHtml.matchAll(inlineScriptRegex)].filter(m => m[1].trim().length > 0);
    assert.strictEqual(
      matches.length,
      0,
      `Found inline scripts in client/dist/index.html: ${matches.map(m => m[0]).join('\n')}`
    );
  }
});

test('SEC-20: HSTS and Dynamic CSP Headers (MEDIA_MIRRORED flag behavior)', () => {
  const securityHeaders = require('../src/middleware/securityHeaders');
  const config = require('../src/config');

  // Fake response mock
  const createMockRes = () => {
    const headers = {};
    return {
      setHeader: (name, val) => { headers[name.toLowerCase()] = val; },
      getHeader: (name) => headers[name.toLowerCase()],
      headers,
    };
  };

  // Test 1: Verify default (MEDIA_MIRRORED = false)
  config.MEDIA_MIRRORED = false;
  const resDefault = createMockRes();
  securityHeaders({}, resDefault, () => {});

  assert.strictEqual(
    resDefault.getHeader('strict-transport-security'),
    'max-age=31536000',
    'HSTS must be max-age=31536000 with no preload or includeSubDomains'
  );

  const cspDefault = resDefault.getHeader('content-security-policy');
  assert.ok(
    cspDefault.includes("img-src 'self' data: https://u1.oliveboard.in https://cms-cdn.classplus.co https://s1.practicemock.com"),
    `CSP should permit external educational CDN image origins when MEDIA_MIRRORED is false. Got: ${cspDefault}`
  );

  // Test 2: Verify narrowed (MEDIA_MIRRORED = true)
  config.MEDIA_MIRRORED = true;
  const resNarrow = createMockRes();
  securityHeaders({}, resNarrow, () => {});

  const cspNarrow = resNarrow.getHeader('content-security-policy');
  assert.ok(
    cspNarrow.includes("img-src 'self' data:;"),
    `CSP must narrow img-src strictly to 'self' data: when MEDIA_MIRRORED is true. Got: ${cspNarrow}`
  );
  assert.ok(
    !cspNarrow.includes('oliveboard.in') && !cspNarrow.includes('classplus.co'),
    'CSP must not include external domains when MEDIA_MIRRORED is true'
  );

  // Reset config back to default
  config.MEDIA_MIRRORED = false;
});
