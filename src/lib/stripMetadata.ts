// Removes location and camera metadata (EXIF, XMP, text chunks) from JPEG, PNG and WebP files
// before they are uploaded. Only metadata containers are removed: the image data is copied byte
// for byte, so the picture is never re-encoded and loses no quality. A JPEG's orientation is kept
// (rewritten as a minimal EXIF block with only that tag), so phone photos don't come out rotated.
// Other file types (video, audio, PDF, GIF, HEIC) are returned unchanged.

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const concat = (parts: Uint8Array[]) => {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};

class MalformedImage extends Error {}

// ---------- JPEG ----------

// The Orientation tag (0x0112) from an EXIF APP1 payload, or undefined.
const readJpegOrientation = (exif: Uint8Array) => {
  // exif = "Exif\0\0" + TIFF
  if (exif.length < 14 || ascii(exif, 0, 6) !== 'Exif\0\0') return undefined;

  const tiff = exif.subarray(6);
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = ascii(tiff, 0, 2);
  if (order !== 'II' && order !== 'MM') return undefined;
  const le = order === 'II';

  const ifd = view.getUint32(4, le);
  if (ifd + 2 > tiff.length) return undefined;

  const count = view.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > tiff.length) return undefined;
    if (view.getUint16(entry, le) === 0x0112) {
      const value = view.getUint16(entry + 8, le);
      return value >= 1 && value <= 8 ? value : undefined;
    }
  }

  return undefined;
};

// A minimal APP1 segment that holds only the Orientation tag.
const orientationSegment = (orientation: number) => {
  const tiff = [
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // "MM", 42, IFD0 at offset 8
    0x00, 0x01,                                     // one entry
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, // Orientation, SHORT, count 1
    0x00, orientation, 0x00, 0x00,                  // value
    0x00, 0x00, 0x00, 0x00,                         // no next IFD
  ];
  const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff]; // "Exif\0\0"
  const length = payload.length + 2;

  return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
};

const stripJpeg = (bytes: Uint8Array) => {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI
  let pos = 2;
  let removed = false;
  let orientation: number | undefined;
  let orientationAt = -1; // index in parts where the orientation segment goes

  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) throw new MalformedImage('jpeg: expected a marker');

    // Fill bytes before a marker.
    let markerPos = pos;
    while (markerPos < bytes.length && bytes[markerPos] === 0xff) markerPos++;
    if (markerPos >= bytes.length) throw new MalformedImage('jpeg: truncated');

    const marker = bytes[markerPos];
    const segStart = markerPos - 1;

    // Markers without a length.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(bytes.subarray(segStart, markerPos + 1));
      pos = markerPos + 1;
      continue;
    }

    if (marker === 0xd9) { // EOI
      parts.push(bytes.subarray(segStart));
      break;
    }

    if (markerPos + 2 >= bytes.length) throw new MalformedImage('jpeg: truncated');
    const length = (bytes[markerPos + 1] << 8) | bytes[markerPos + 2];
    const segEnd = markerPos + 1 + length;
    if (length < 2 || segEnd > bytes.length) throw new MalformedImage('jpeg: bad segment length');

    if (marker === 0xda) { // SOS: the image data follows; copy the rest unchanged
      parts.push(bytes.subarray(segStart));
      pos = bytes.length;
      break;
    }

    const payload = bytes.subarray(markerPos + 3, segEnd);
    const isApp = marker >= 0xe0 && marker <= 0xef;

    let keep = true;
    if (marker === 0xfe) keep = false; // COM
    if (isApp) {
      keep =
        (marker === 0xe0) ||                                                     // JFIF
        (marker === 0xe2 && ascii(payload, 0, 12) === 'ICC_PROFILE\0') ||       // colour profile
        (marker === 0xee && ascii(payload, 0, 5) === 'Adobe');                   // colour transform
    }

    if (marker === 0xe1 && orientation === undefined) {
      orientation = readJpegOrientation(payload);
    }

    if (keep) {
      parts.push(bytes.subarray(segStart, segEnd));
      if (marker === 0xe0) orientationAt = parts.length;
    } else {
      removed = true;
    }

    pos = segEnd;
  }

  if (pos < bytes.length) throw new MalformedImage('jpeg: no image data');
  if (!removed) return undefined;

  if (orientation !== undefined && orientation !== 1) {
    // APP1 goes after SOI (and after JFIF APP0, if present).
    parts.splice(orientationAt > 0 ? orientationAt : 1, 0, orientationSegment(orientation));
  }

  return concat(parts);
};

// ---------- PNG ----------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

const stripPng = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;
  let removed = false;
  let ended = false;

  while (pos < bytes.length) {
    if (pos + 12 > bytes.length) throw new MalformedImage('png: truncated');
    const length = view.getUint32(pos);
    const type = ascii(bytes, pos + 4, 4);
    const end = pos + 12 + length;
    if (end > bytes.length) throw new MalformedImage('png: bad chunk length');

    if (PNG_DROP.has(type)) {
      removed = true;
    } else {
      parts.push(bytes.subarray(pos, end));
    }

    pos = end;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }

  if (!ended) throw new MalformedImage('png: no IEND');
  return removed ? concat(parts) : undefined;
};

// ---------- WebP ----------

const stripWebp = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffEnd = Math.min(bytes.length, 8 + view.getUint32(4, true));
  const parts: Uint8Array[] = [];
  let pos = 12;
  let removed = false;

  while (pos < riffEnd) {
    if (pos + 8 > riffEnd) throw new MalformedImage('webp: truncated');
    const type = ascii(bytes, pos, 4);
    const size = view.getUint32(pos + 4, true);
    const end = pos + 8 + size + (size % 2);
    if (pos + 8 + size > riffEnd) throw new MalformedImage('webp: bad chunk size');

    if (type === 'EXIF' || type === 'XMP ') {
      removed = true;
    } else {
      parts.push(bytes.slice(pos, Math.min(end, riffEnd)));
    }

    pos = end;
  }

  if (!removed) return undefined;

  // Clear the EXIF (0x08) and XMP (0x04) flags in the extended header.
  for (const chunk of parts) {
    if (ascii(chunk, 0, 4) === 'VP8X' && chunk.length > 8) {
      chunk[8] &= ~(0x08 | 0x04);
    }
  }

  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 12));
  new DataView(header.buffer).setUint32(4, body.length + 4, true);

  return concat([header, body]);
};

// ---------- entry point ----------

// The metadata-free bytes of an image, or undefined when there was nothing to remove or the file
// isn't a JPEG, PNG or WebP. Throws MalformedImage for a file it can't parse.
export const stripImageMetadata = (bytes: Uint8Array) => {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return stripJpeg(bytes);
  }

  if (bytes.length > 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) {
    return stripPng(bytes);
  }

  if (bytes.length > 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    return stripWebp(bytes);
  }

  return undefined;
};

// The file without its photo metadata, or the same file when there is nothing to remove, it isn't
// a supported image, or it can't be parsed (the upload then goes ahead as before).
export const stripFileMetadata = async (file: File) => {
  try {
    const stripped = stripImageMetadata(new Uint8Array(await file.arrayBuffer()));
    if (!stripped) return file;

    return new File([stripped], file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
};
