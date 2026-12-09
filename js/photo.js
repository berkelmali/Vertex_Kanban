/* ═══════════════════════════════════════════
   PROFILE PHOTO — turns a chosen image into a small avatar
   Vertex KANBAN System

   Everything happens in the browser, and only the result is kept:
     1. the file must be a JPEG, PNG or WebP by its type AND by its
        first bytes (a renamed SVG or HTML file is refused)
     2. it is decoded, cropped to the centred square and drawn at
        256 × 256
     3. it is re-encoded as WebP (JPEG where the browser cannot write
        WebP), lowering the quality or the size until it fits
        Utils.AVATAR_PHOTO_MAX, the limit firestore.rules enforces too
   Re-encoding also drops whatever else the file carried (location,
   camera details, comments). The result is a data: URL, saved in the
   profile document by AuthManager.updateProfile.
   ═══════════════════════════════════════════ */

const ProfilePhoto = (() => {
  const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MAX_FILE_BYTES = 10 * 1024 * 1024;
  const MAX_PIXELS = 40e6;
  const SIZES = [256, 192, 128];
  const QUALITIES = [0.85, 0.72, 0.6];
  const fail = msg => ({ ok: false, msg });

  /** The image type a file's first bytes show (JPEG, PNG or WebP), else null. */
  function sniff(bytes) {
    const b = bytes || [];
    const at = (offset, ...expected) => expected.every((x, i) => b[offset + i] === x);
    if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
    if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
    if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'; // RIFF····WEBP
    return null;
  }

  /** The largest centred square of a width × height image. */
  function squareCrop(width, height) {
    const side = Math.min(width, height);
    return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
  }

  function canvas(size) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  }

  /** WebP where the browser can write it, else JPEG on white (JPEG has no transparency). */
  function encode(source, size, quality) {
    const webp = source.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp;')) return webp;
    const flat = canvas(size);
    const ctx = flat.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(source, 0, 0);
    return flat.toDataURL('image/jpeg', quality);
  }

  /** File → { ok, photo (data: URL), size } or { ok: false, msg }. */
  async function prepare(file) {
    if (!file || typeof file.size !== 'number' || typeof file.slice !== 'function') return fail('Choose an image file');
    if (!TYPES.includes(file.type)) return fail('Choose a JPEG, PNG or WebP image');
    if (file.size > MAX_FILE_BYTES) return fail('That image is larger than 10 MB. Choose a smaller one');
    let head;
    try { head = new Uint8Array(await file.slice(0, 12).arrayBuffer()); } catch { return fail('That file could not be read'); }
    if (!sniff(head)) return fail('That file is not a JPEG, PNG or WebP image');
    if (typeof createImageBitmap !== 'function') return fail('This browser cannot read images');

    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { return fail('That image could not be read'); }
    try {
      const { width, height } = bitmap;
      if (!width || !height || width * height > MAX_PIXELS) return fail('That image is too large');
      const crop = squareCrop(width, height);
      for (const size of SIZES) {
        const c = canvas(size);
        const ctx = c.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, crop.sx, crop.sy, crop.side, crop.side, 0, 0, size, size);
        for (const quality of QUALITIES) {
          const photo = encode(c, size, quality);
          if (Utils.isAvatarPhoto(photo)) return { ok: true, photo, size };
        }
      }
      return fail('That image could not be made small enough. Try another one');
    } finally {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
  }

  return { TYPES, MAX_FILE_BYTES, SIZES, sniff, squareCrop, prepare };
})();
