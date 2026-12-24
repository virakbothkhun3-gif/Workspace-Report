/**
 * Pure TypeScript multi-page JPEG-to-PDF 1.4 builder.
 * Produces standards-compliant, print-ready A4 PDFs with zero external dependencies.
 */

export interface PdfJpegPage {
  dataUrl: string;
  width: number;
  height: number;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const PAGE_MARGIN_PT = 16;

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2) break;
    // SOF0 / SOF1 / SOF2 markers carry frame height & width
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      if (width > 0 && height > 0) {
        return { width, height };
      }
      return null;
    }
    offset += 2 + segmentLength;
  }
  return null;
}

function extractJpegBytes(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid JPEG data URL');
  }
  const header = dataUrl.slice(0, commaIdx);
  if (!/image\/jpe?g/i.test(header)) {
    throw new Error('Only JPEG images can be embedded into the PDF');
  }
  return base64ToUint8Array(dataUrl.slice(commaIdx + 1));
}

export function buildMultiPagePdf(pages: PdfJpegPage[]): Blob {
  if (pages.length === 0) {
    throw new Error('Add at least one scanned page before exporting a PDF.');
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // object 0 unused
  let currentOffset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentOffset += bytes.length;
  };
  const pushStr = (text: string) => pushBytes(encoder.encode(text));

  // Header with binary comment marker
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object layout:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   3 + i*3     : Page object
  //   3 + i*3 + 1 : Image XObject
  //   3 + i*3 + 2 : Content stream
  const pageObjectIds = pages.map((_, idx) => 3 + idx * 3);

  const startObj = (id: number) => {
    offsets[id] = currentOffset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => {
    pushStr('\nendobj\n');
  };

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageObjectIds
      .map((id) => `${id} 0 R`)
      .join(' ')}] >>`
  );
  endObj();

  pages.forEach((page, idx) => {
    const pageId = 3 + idx * 3;
    const imageId = pageId + 1;
    const contentId = pageId + 2;

    const jpegBytes = extractJpegBytes(page.dataUrl);
    const parsedDims = parseJpegDimensions(jpegBytes);
    const imgW = parsedDims?.width || Math.max(1, Math.round(page.width));
    const imgH = parsedDims?.height || Math.max(1, Math.round(page.height));

    // Auto-orient A4 page to match image orientation
    const isLandscape = imgW > imgH * 1.1;
    const pageW = isLandscape ? A4_HEIGHT_PT : A4_WIDTH_PT;
    const pageH = isLandscape ? A4_WIDTH_PT : A4_HEIGHT_PT;

    const maxW = pageW - PAGE_MARGIN_PT * 2;
    const maxH = pageH - PAGE_MARGIN_PT * 2;
    const scale = Math.min(maxW / imgW, maxH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    // Page object
    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(
        2
      )}] /Resources << /XObject << /Im${idx} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    endObj();

    // Image XObject (DCTDecode = raw JPEG)
    startObj(imageId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr('\nendstream');
    endObj();

    // Content stream drawing the image centered on A4
    const contentStr = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${x.toFixed(
      2
    )} ${y.toFixed(2)} cm\n/Im${idx} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStr);
    startObj(contentId);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream');
    endObj();
  });

  const totalObjects = 2 + pages.length * 3;
  const xrefOffset = currentOffset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id += 1) {
    const off = String(offsets[id] ?? 0).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const bytes = concatUint8Arrays(chunks);
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });
}

export function sanitizePdfFilename(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/-+/g, '-')
    .slice(0, 80);
  const base = cleaned || 'Scanned_Document';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}
