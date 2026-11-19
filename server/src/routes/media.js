const express = require('express');
const path = require('path');
const fs = require('fs');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const MEDIA_DIRS = [
  path.resolve(__dirname, '..', '..', 'data', 'media'),
  path.resolve(__dirname, '..', '..', '..', 'ingestion', 'media'),
];

/**
 * GET /api/media/:hash
 * Serves locally mirrored content-addressed media files (SHA-256 names)
 * Strictly authenticated to logged-in users only.
 */
router.get('/:hash', (req, res) => {
  const hash = req.params.hash;

  // Strict SHA-256 hexadecimal validation
  if (!/^[a-f0-9]{64}$/i.test(hash)) {
    return res.status(400).json({ error: 'Invalid media hash format' });
  }

  let filePath = null;
  for (const dir of MEDIA_DIRS) {
    const candidate = path.join(dir, hash);
    if (fs.existsSync(candidate)) {
      filePath = candidate;
      break;
    }
  }

  if (!filePath) {
    return res.status(404).json({ error: 'Media asset not found in local mirror' });
  }

  // Sniff or assign content type
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // Check file buffer magic bytes
  const buffer = Buffer.alloc(12);
  const fd = fs.openSync(filePath, 'r');
  fs.readSync(fd, buffer, 0, 12, 0);
  fs.closeSync(fd);

  let contentType = 'application/octet-stream';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    contentType = 'image/png';
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    contentType = 'image/jpeg';
  } else if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    contentType = 'image/gif';
  } else if (buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) {
    contentType = 'image/webp';
  } else if (buffer.toString('utf-8').includes('<svg')) {
    contentType = 'image/svg+xml';
  }

  res.setHeader('Content-Type', contentType);
  fs.createReadStream(filePath).pipe(res);
});

module.exports = router;
