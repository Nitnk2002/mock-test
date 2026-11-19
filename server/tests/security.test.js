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
