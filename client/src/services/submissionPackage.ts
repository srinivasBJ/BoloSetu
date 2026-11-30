import { getVmcPortalFieldHints } from '@shared/authorityResolver.js';
import { getLanguageConfig } from '@shared/languages.js';
import type { CivicComplaint, CivicPhoto } from '@shared/types.js';

export interface ComplaintSummaryPackage {
  subject: string;
  officialGujaratiText: string;
  englishText: string;
  originalText: string;
  emailBody: string;
  whatsappBody: string;
  portalChecklist: Array<{ field: string; value: string }>;
  authorityName: string;
  authorityReason: string;
  officialSourceNote: string;
  officialPortalUrl?: string;
  officialEmail?: string;
  whatsappNumber?: string;
  helplineNumber?: string;
  mobileAppUrl?: string;
  mobileAppName?: string;
  mapLink?: string;
  gpsLabel?: string;
}

function formatCategoryLabel(category: string): string {
  switch (category) {
    case 'road_pothole':
      return 'Road Damage / Pothole';
    case 'water_leakage':
      return 'Water Pipeline Leakage';
    case 'broken_streetlight':
      return 'Broken / Non-Working Streetlight';
    case 'garbage_collection':
      return 'Garbage / Solid Waste Issue';
    case 'drainage_blockage':
      return 'Drainage / Sewer Blockage';
    default:
      return 'Civic Maintenance Issue';
  }
}

function formatCategoryGujarati(category: string): string {
  switch (category) {
    case 'road_pothole':
      return 'રસ્તા પર ખાડો / રસ્તાનું નુકસાન (Pothole)';
    case 'water_leakage':
      return 'પાણીની પાઇપલાઇન લીકેજ';
    case 'broken_streetlight':
      return 'બગડેલી / બંધ સ્ટ્રીટલાઇટ';
    case 'garbage_collection':
      return 'કચરો / સ્વચ્છતા સમસ્યા';
    case 'drainage_blockage':
      return 'ગટર / ડ્રેનેજ બ્લોકેજ';
    default:
      return 'નાગરિક સુવિધા ફરિયાદ';
  }
}

export function buildComplaintMapLink(complaint: CivicComplaint): string | undefined {
  if (complaint.map_url) return complaint.map_url;
  if (
    complaint.gps &&
    Number.isFinite(complaint.gps.latitude) &&
    Number.isFinite(complaint.gps.longitude)
  ) {
    return `https://www.openstreetmap.org/?mlat=${complaint.gps.latitude.toFixed(6)}&mlon=${complaint.gps.longitude.toFixed(6)}#map=18/${complaint.gps.latitude.toFixed(6)}/${complaint.gps.longitude.toFixed(6)}`;
  }
  const query = [complaint.street, complaint.landmark, complaint.area, complaint.city, complaint.pincode]
    .filter(Boolean)
    .join(', ');
  if (!query) return undefined;
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}`;
}

export function buildComplaintSummaryContent(
  complaint: CivicComplaint
): ComplaintSummaryPackage {
  const res = complaint.authority_resolution;
  const auth = res?.primaryAuthority ?? null;
  const authorityName = auth?.name ?? 'Responsible Local Body (Confirm Jurisdiction)';
  const authorityReason =
    res?.reasons?.join(' ') ||
    'Authority resolved from address, jurisdiction, ward, road ownership, and GPS metadata.';
  const officialSourceNote =
    auth?.officialSourceNote ?? 'Verify destination in official local authority portal.';

  const locationParts = [
    complaint.street,
    complaint.area || complaint.location,
    complaint.ward,
    complaint.city,
    complaint.taluka ? `${complaint.taluka} Taluka` : undefined,
    complaint.district ? `${complaint.district} District` : undefined,
    complaint.state,
    complaint.pincode ? `PIN ${complaint.pincode}` : undefined,
  ].filter(Boolean);
  const fullAddress = locationParts.join(', ') || complaint.location || 'Not specified';
  const gpsLabel = complaint.gps
    ? `${complaint.gps.latitude.toFixed(6)}, ${complaint.gps.longitude.toFixed(6)}${
        complaint.gps.accuracyMeters ? ` (±${Math.round(complaint.gps.accuracyMeters)}m)` : ''
      }`
    : undefined;
  const mapLink = buildComplaintMapLink(complaint);
  const incidentTime = complaint.incident_datetime || complaint.created_at || new Date().toISOString();
  const categoryLabel = formatCategoryLabel(complaint.category);
  const categoryGu = formatCategoryGujarati(complaint.category);
  const srcLangCfg = getLanguageConfig(complaint.source_language);

  const subject = `Civic Issue Report [${complaint.complaint_id}] - ${categoryLabel} at ${
    complaint.area || complaint.street || complaint.location || 'Vadodara'
  }`;

  const officialDescriptionLine =
    complaint.official_language_description?.trim() ||
    complaint.translated_description?.trim() ||
    complaint.description;

  const officialGujaratiText = [
    `નાગરિક ફરિયાદ અહેવાલ (${complaint.complaint_id})`,
    `સંબંધિત કચેરી: ${authorityName}`,
    `ફરિયાદનો પ્રકાર: ${categoryGu}`,
    `ગંભીરતા / અગ્રતા: ${complaint.priority.toUpperCase()}`,
    `સ્થળ / સરનામું: ${fullAddress}`,
    complaint.landmark && complaint.landmark !== 'Not specified'
      ? `નજીકનું સીમાચિહ્ન (Landmark): ${complaint.landmark}`
      : undefined,
    gpsLabel ? `GPS સ્થાન: ${gpsLabel}` : undefined,
    mapLink ? `નકશાની લિંક: ${mapLink}` : undefined,
    `સમય: ${incidentTime}`,
    `વિગત (Official / Gujarati summary): ${officialDescriptionLine}`,
    complaint.photos?.length ? `સાથે જોડેલા ફોટા: ${complaint.photos.length}` : undefined,
    complaint.contact?.name || complaint.contact?.phone || complaint.contact?.email
      ? `અરજદાર સંપર્ક: ${[complaint.contact?.name, complaint.contact?.phone, complaint.contact?.email]
          .filter(Boolean)
          .join(' | ')}`
      : undefined,
  ]
    .filter(Boolean)
    .join('\n');

  const audioEvidenceLine = complaint.audio_duration_sec
    ? `Voice Recording (Local Only): ${complaint.audio_duration_sec.toFixed(1)}s (${
        complaint.audio_mime_type || 'audio/webm'
      }) — retained locally in BoloSetu; portals accept text/photos.`
    : undefined;

  const englishText = [
    `Civic Issue Report (${complaint.complaint_id})`,
    `Target Authority: ${authorityName} (${auth?.typeLabel ?? 'Unconfirmed'})`,
    `Issue Category: ${categoryLabel}`,
    `Severity / Priority: ${complaint.priority}${
      complaint.safety_confirmed_by_user ? ' (User confirmed)' : ''
    }${complaint.safety_implications ? ` — ${complaint.safety_implications}` : ''}`,
    `Address: ${fullAddress}`,
    `Landmark: ${complaint.landmark || 'Not specified'}`,
    complaint.road_ownership && complaint.road_ownership !== 'unknown'
      ? `Road Ownership: ${complaint.road_ownership}`
      : undefined,
    gpsLabel ? `GPS Coordinates: ${gpsLabel}` : undefined,
    mapLink ? `Map Link: ${mapLink}` : undefined,
    `Reported Date/Time: ${incidentTime}`,
    `English Description: ${complaint.translated_description || complaint.description}`,
    complaint.evidence_notes ? `Evidence Notes: ${complaint.evidence_notes}` : undefined,
    audioEvidenceLine,
    complaint.photos?.length
      ? `Photos (${complaint.photos.length}): ${complaint.photos
          .map((p) => (p.caption ? `${p.name} [${p.caption}]` : p.name))
          .join(', ')}`
      : 'Photos: None attached',
    complaint.contact?.name || complaint.contact?.phone || complaint.contact?.email
      ? `Reporter Contact: ${[complaint.contact?.name, complaint.contact?.phone, complaint.contact?.email]
          .filter(Boolean)
          .join(' | ')}`
      : 'Reporter Contact: Not provided (optional)',
  ]
    .filter(Boolean)
    .join('\n');

  const originalText = [
    `Original Spoken Transcript (${srcLangCfg?.name ?? complaint.source_language} / ${complaint.source_language}):`,
    complaint.description,
  ].join('\n');

  const vmcHints = getVmcPortalFieldHints(complaint.category);
  const portalChecklist: Array<{ field: string; value: string }> =
    auth?.id === 'vmc'
      ? [
          { field: 'Ward selection', value: complaint.ward || 'Select matching VMC Ward in portal' },
          {
            field: 'Area selection',
            value: complaint.area || complaint.street || complaint.location || 'Select Area',
          },
          { field: 'Department', value: vmcHints.department },
          { field: 'Complaint category', value: vmcHints.complaintCategory },
          { field: 'Complaint type', value: vmcHints.complaintType },
          {
            field: 'Complaint description',
            value: `${complaint.translated_description || complaint.description} | Landmark: ${
              complaint.landmark || '-'
            }${gpsLabel ? ` | GPS: ${gpsLabel}` : ''}`,
          },
          {
            field: 'Photographs (up to 5)',
            value:
              complaint.photos && complaint.photos.length > 0
                ? `${Math.min(5, complaint.photos.length)} ready: ${complaint.photos
                    .slice(0, 5)
                    .map((p) => p.name)
                    .join(', ')}`
                : 'Attach up to 5 photos on portal upload control',
          },
        ]
      : (auth?.portalRequiredFields ?? ['Location details', 'Issue description', 'Photographs']).map(
          (f) => ({
            field: f,
            value:
              /gps|location|ward|area|street|village|highway/i.test(f)
                ? `${fullAddress}${gpsLabel ? ` (GPS: ${gpsLabel})` : ''}`
                : /photo/i.test(f)
                  ? complaint.photos?.map((p) => p.name).join(', ') || 'None uploaded'
                  : complaint.translated_description || complaint.description,
          })
        );

  const emailBody = [
    `To: ${authorityName}`,
    auth?.officialEmail ? `Verified Official Email: ${auth.officialEmail}` : undefined,
    `Authority Selection Reason: ${authorityReason}`,
    `Official Source: ${officialSourceNote}`,
    '',
    '=== OFFICIAL LANGUAGE VERSION (GUJARATI) ===',
    officialGujaratiText,
    '',
    '=== ENGLISH VERSION ===',
    englishText,
    '',
    '=== ORIGINAL REPORT TEXT ===',
    originalText,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const whatsappBody = [
    `*Civic Issue Report (${complaint.complaint_id})*`,
    `Authority: ${authorityName}`,
    `Category: ${categoryLabel} (${complaint.priority.toUpperCase()})`,
    `Location: ${fullAddress}`,
    complaint.landmark && complaint.landmark !== 'Not specified'
      ? `Landmark: ${complaint.landmark}`
      : undefined,
    gpsLabel ? `GPS: ${gpsLabel}` : undefined,
    mapLink ? `Map: ${mapLink}` : undefined,
    `Issue: ${complaint.translated_description || complaint.description}`,
    officialDescriptionLine !== (complaint.translated_description || complaint.description)
      ? `Gujarati: ${officialDescriptionLine}`
      : undefined,
    `Photos: ${complaint.photos?.length ?? 0} attached in evidence package`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    subject,
    officialGujaratiText,
    englishText,
    originalText,
    emailBody,
    whatsappBody,
    portalChecklist,
    authorityName,
    authorityReason,
    officialSourceNote,
    officialPortalUrl: auth?.officialPortalUrl,
    officialEmail: auth?.officialEmail,
    whatsappNumber: auth?.whatsappNumber,
    helplineNumber: auth?.helplineNumber,
    mobileAppUrl: auth?.mobileAppUrl,
    mobileAppName: auth?.mobileAppName,
    mapLink,
    gpsLabel,
  };
}

export function buildMailtoHref(complaint: CivicComplaint): {
  href: string;
  recipientEmail: string;
  subject: string;
  body: string;
  attachmentLimitationNote: string;
} {
  const pkg = buildComplaintSummaryContent(complaint);
  const recipientEmail = pkg.officialEmail ?? '';
  const attachmentLimitationNote =
    'Standard mailto: links do NOT attach photographs automatically. Attach the downloaded images or use the .eml draft / Evidence ZIP package.';
  const body = `${pkg.emailBody}\n\n[${attachmentLimitationNote}]`;
  const href = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(
    pkg.subject
  )}&body=${encodeURIComponent(body)}`;
  return {
    href,
    recipientEmail,
    subject: pkg.subject,
    body,
    attachmentLimitationNote,
  };
}

export function buildWhatsAppHref(complaint: CivicComplaint): {
  href: string;
  numberLabel?: string;
  text: string;
} {
  const pkg = buildComplaintSummaryContent(complaint);
  const digits = (pkg.whatsappNumber ?? '').replace(/\D/g, '');
  const href = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(pkg.whatsappBody)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(pkg.whatsappBody)}`;
  return {
    href,
    numberLabel: pkg.whatsappNumber,
    text: pkg.whatsappBody,
  };
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',').pop() ?? '' : b64;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function wrapBase64(b64: string, width = 76): string {
  const clean = b64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += width) {
    lines.push(clean.slice(i, i + width));
  }
  return lines.join('\r\n');
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_') || 'photo.jpg';
}

/**
 * Generates an RFC 5322 / MIME 1.0 multipart/mixed .eml draft containing
 * UTF-8 body text and actual Base64-encoded photo attachments.
 */
export function buildRfc822EmlDraft(complaint: CivicComplaint): {
  filename: string;
  emlContent: string;
  blob: Blob;
  attachmentCount: number;
} {
  const pkg = buildComplaintSummaryContent(complaint);
  const boundary = `----=_BoloSetu_${complaint.complaint_id.replace(/[^A-Za-z0-9]/g, '')}_${Date.now()}`;
  const subjectB64 = bytesToBase64(utf8Bytes(pkg.subject));
  const bodyB64 = wrapBase64(bytesToBase64(utf8Bytes(pkg.emailBody)));
  const fromAddr = complaint.contact?.email?.trim() || 'citizen-draft@bolosetu.local';
  const toHeader = pkg.officialEmail ? `To: ${pkg.officialEmail}\r\n` : '';

  const parts: string[] = [];
  parts.push(
    `From: ${fromAddr}\r\n` +
      toHeader +
      `Subject: =?UTF-8?B?${subjectB64}?=\r\n` +
      `Date: ${new Date().toUTCString()}\r\n` +
      `MIME-Version: 1.0\r\n` +
      `X-Unsent: 1\r\n` +
      `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
      `This is a multi-part message in MIME format.\r\n\r\n`
  );

  // Part 1: UTF-8 text body
  parts.push(
    `--${boundary}\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\n` +
      `Content-Transfer-Encoding: base64\r\n` +
      `Content-Disposition: inline\r\n\r\n` +
      `${bodyB64}\r\n\r\n`
  );

  // Parts 2..N: Photo attachments
  const photos = complaint.photos ?? [];
  photos.forEach((photo, idx) => {
    const fname = sanitizeFilename(`${idx + 1}-${photo.name}`);
    const cleanB64 = wrapBase64(
      photo.base64Data.includes(',') ? photo.base64Data.split(',').pop() ?? '' : photo.base64Data
    );
    parts.push(
      `--${boundary}\r\n` +
        `Content-Type: ${photo.mimeType || 'image/jpeg'}; name="${fname}"\r\n` +
        `Content-Transfer-Encoding: base64\r\n` +
        `Content-Disposition: attachment; filename="${fname}"\r\n\r\n` +
        `${cleanB64}\r\n\r\n`
    );
  });

  parts.push(`--${boundary}--\r\n`);
  const emlContent = parts.join('');
  const blob = new Blob([emlContent], { type: 'message/rfc822' });
  return {
    filename: `${complaint.complaint_id}-draft.eml`,
    emlContent,
    blob,
    attachmentCount: photos.length,
  };
}

interface JpegCanvasPage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode photo for PDF rendering'));
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim()) {
      lines.push('');
      continue;
    }
    const words = rawLine.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

async function renderComplaintPagesToJpeg(
  complaint: CivicComplaint
): Promise<JpegCanvasPage[] | null> {
  if (typeof document === 'undefined') return null;
  const testCanvas = document.createElement('canvas');
  const testCtx = testCanvas.getContext?.('2d');
  if (!testCtx) return null;

  const pkg = buildComplaintSummaryContent(complaint);
  const pageW = 1240;
  const pageH = 1754;
  const margin = 72;
  const maxTextW = pageW - margin * 2;
  const pages: JpegCanvasPage[] = [];

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FDFCF2';
    ctx.fillRect(0, 0, pageW, pageH);
    ctx.strokeStyle = '#050505';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, pageW - 72, pageH - 72);
    return { canvas, ctx };
  };

  // Page 1: Summary & Official + English + Original Text
  {
    const { canvas, ctx } = createPageCanvas();
    ctx.fillStyle = '#DCDAED';
    ctx.fillRect(42, 42, pageW - 84, 118);
    ctx.fillStyle = '#050505';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.fillText('BOLOSETU — CIVIC ISSUE EVIDENCE REPORT', margin, 98);
    ctx.font = '600 21px ui-monospace, Menlo, monospace';
    ctx.fillText(`ID: ${complaint.complaint_id}  |  STATUS: ${(complaint.lifecycle_status ?? complaint.status).toUpperCase()}`, margin, 136);

    let y = 205;
    const sections: Array<{ title: string; body: string; accent?: string }> = [
      {
        title: 'RESPONSIBLE AUTHORITY & SOURCE',
        body: `Authority: ${pkg.authorityName}\nReason: ${pkg.authorityReason}\nOfficial Source: ${pkg.officialSourceNote}`,
        accent: '#ECFAF4',
      },
      {
        title: 'OFFICIAL LANGUAGE SUMMARY (GUJARATI)',
        body: pkg.officialGujaratiText,
      },
      {
        title: 'ENGLISH SUMMARY',
        body: pkg.englishText,
      },
      {
        title: 'ORIGINAL SPOKEN TRANSCRIPT',
        body: pkg.originalText,
      },
    ];

    for (const sec of sections) {
      if (y > pageH - 180) break;
      ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
      ctx.fillStyle = '#1E1B4B';
      ctx.fillText(sec.title, margin, y);
      y += 10;
      ctx.fillRect(margin, y, maxTextW, 2);
      y += 28;

      ctx.font = '21px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#111111';
      const lines = wrapCanvasText(ctx, sec.body, maxTextW);
      for (const line of lines) {
        if (y > pageH - 90) break;
        ctx.fillText(line, margin, y);
        y += 29;
      }
      y += 18;
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    pages.push({ jpegBytes: base64ToBytes(dataUrl), widthPx: pageW, heightPx: pageH });
  }

  // Page 2+: Uploaded Photos (2 per page)
  const photos = complaint.photos ?? [];
  for (let i = 0; i < photos.length; i += 2) {
    const { canvas, ctx } = createPageCanvas();
    ctx.fillStyle = '#DCDAED';
    ctx.fillRect(42, 42, pageW - 84, 86);
    ctx.fillStyle = '#050505';
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(`PHOTOGRAPH EVIDENCE — ${complaint.complaint_id}`, margin, 98);

    const slice = photos.slice(i, i + 2);
    for (let j = 0; j < slice.length; j += 1) {
      const photo = slice[j];
      const boxY = 170 + j * 740;
      const boxH = 660;
      ctx.fillStyle = '#050505';
      ctx.font = '600 20px ui-monospace, Menlo, monospace';
      const capLabel = photo.caption ? ` — "${photo.caption}"` : '';
      ctx.fillText(
        `Photo ${i + j + 1}: ${photo.name} (${Math.round(photo.sizeBytes / 1024)} KB)${capLabel}`,
        margin,
        boxY
      );
      try {
        const srcUrl = photo.base64Data.startsWith('data:')
          ? photo.base64Data
          : `data:${photo.mimeType};base64,${photo.base64Data}`;
        const img = await loadImageElement(srcUrl);
        const scale = Math.min(maxTextW / img.width, boxH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, margin, boxY + 20, drawW, drawH);
      } catch {
        ctx.strokeRect(margin, boxY + 20, maxTextW, 120);
        ctx.fillText('Image preview binary attached in Evidence ZIP / .eml', margin + 20, boxY + 85);
      }
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    pages.push({ jpegBytes: base64ToBytes(dataUrl), widthPx: pageW, heightPx: pageH });
  }

  return pages;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function escapePdfAsciiText(text: string): string {
  return text
    .replace(/[^\x20-\x7E\n]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function encodeJpegPagesToPdf(pages: JpegCanvasPage[]): Uint8Array {
  const objs: Uint8Array[] = [];
  // Obj 1: Catalog, Obj 2: Pages
  const pageRefs: number[] = [];
  let nextObjId = 3;

  const pageEntries: Array<{
    pageObjId: number;
    contentObjId: number;
    imgObjId: number;
    page: JpegCanvasPage;
  }> = [];

  for (const page of pages) {
    const imgObjId = nextObjId++;
    const contentObjId = nextObjId++;
    const pageObjId = nextObjId++;
    pageRefs.push(pageObjId);
    pageEntries.push({ pageObjId, contentObjId, imgObjId, page });
  }

  const parts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let bytePos = 0;
  const pushBytes = (b: Uint8Array) => {
    parts.push(b);
    bytePos += b.length;
  };
  const pushStr = (s: string) => pushBytes(utf8Bytes(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const writeObj = (id: number, bodyChunks: Uint8Array[]) => {
    offsets[id] = bytePos;
    pushStr(`${id} 0 obj\n`);
    for (const c of bodyChunks) pushBytes(c);
    pushStr('\nendobj\n');
  };

  writeObj(1, [utf8Bytes('<< /Type /Catalog /Pages 2 0 R >>')]);
  writeObj(2, [
    utf8Bytes(`<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`),
  ]);

  for (const entry of pageEntries) {
    const { imgObjId, contentObjId, pageObjId, page } = entry;
    writeObj(imgObjId, [
      utf8Bytes(
        `<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
      ),
      page.jpegBytes,
      utf8Bytes('\nendstream'),
    ]);

    const contentStream = `q\n595 0 0 842 0 0 cm\n/Im1 Do\nQ\n`;
    writeObj(contentObjId, [
      utf8Bytes(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`),
    ]);

    writeObj(pageObjId, [
      utf8Bytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`
      ),
    ]);
  }

  const xrefOffset = bytePos;
  pushStr(`xref\n0 ${nextObjId}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id < nextObjId; id += 1) {
    const off = String(offsets[id] ?? 0).padStart(10, '0');
    pushStr(`${off} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${nextObjId} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  void objs;
  return concatBytes(parts);
}

function buildFallbackTextPdfBytes(complaint: CivicComplaint): Uint8Array {
  const pkg = buildComplaintSummaryContent(complaint);
  const rawLines = [
    `BOLOSETU CIVIC ISSUE REPORT - ${complaint.complaint_id}`,
    `Authority: ${pkg.authorityName}`,
    `Category: ${complaint.category} | Priority: ${complaint.priority}`,
    `Location: ${[complaint.street, complaint.area || complaint.location, complaint.ward, complaint.city, complaint.pincode].filter(Boolean).join(', ')}`,
    `Landmark: ${complaint.landmark || '-'}`,
    pkg.gpsLabel ? `GPS: ${pkg.gpsLabel}` : '',
    pkg.mapLink ? `Map: ${pkg.mapLink}` : '',
    `English Description: ${complaint.translated_description || complaint.description}`,
    `Photos Included: ${(complaint.photos ?? []).map((p) => p.name).join(', ') || 'None'}`,
    `Portal: ${pkg.officialPortalUrl ?? pkg.mobileAppUrl ?? 'Local Evidence Filing'}`,
  ].filter(Boolean);

  const streamCmds = ['BT', '/F1 11 Tf', '50 780 Td', '16 TL'];
  for (const line of rawLines) {
    streamCmds.push(`(${escapePdfAsciiText(line.slice(0, 92))}) Tj T*`);
  }
  streamCmds.push('ET');
  const contentStr = streamCmds.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let cursor = header.length;
  for (const obj of objects) {
    offsets.push(cursor);
    cursor += obj.length;
  }
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`;
  return utf8Bytes(header + objects.join('') + xref + trailer);
}

/**
 * Generates a downloadable PDF complaint dossier with Unicode Indic scripts and photos.
 */
export async function buildComplaintPdfBlob(complaint: CivicComplaint): Promise<{
  filename: string;
  blob: Blob;
  bytes: Uint8Array;
}> {
  const renderedPages = await renderComplaintPagesToJpeg(complaint);
  const bytes =
    renderedPages && renderedPages.length > 0
      ? encodeJpegPagesToPdf(renderedPages)
      : buildFallbackTextPdfBytes(complaint);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    filename: `${complaint.complaint_id}-report.pdf`,
    blob: new Blob([copy], { type: 'application/pdf' }),
    bytes: copy,
  };
}

// CRC-32 table for valid ZIP container generation
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(view: DataView, offset: number, val: number) {
  view.setUint16(offset, val & 0xffff, true);
}

function writeU32(view: DataView, offset: number, val: number) {
  view.setUint32(offset, val >>> 0, true);
}

export function createZipArchive(
  entries: Array<{ name: string; data: Uint8Array }>
): Uint8Array {
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Bytes(entry.name);
    const crc = computeCrc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    writeU32(lv, 0, 0x04034b50); // Local file header signature
    writeU16(lv, 4, 20); // Version needed
    writeU16(lv, 6, 0x0800); // UTF-8 filename flag
    writeU16(lv, 8, 0); // Method: STORE
    writeU16(lv, 10, 0);
    writeU16(lv, 12, 0x5421);
    writeU32(lv, 14, crc);
    writeU32(lv, 18, size);
    writeU32(lv, 22, size);
    writeU16(lv, 26, nameBytes.length);
    writeU16(lv, 28, 0);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    writeU32(cv, 0, 0x02014b50); // Central directory signature
    writeU16(cv, 4, 20);
    writeU16(cv, 6, 20);
    writeU16(cv, 8, 0x0800);
    writeU16(cv, 10, 0);
    writeU16(cv, 12, 0);
    writeU16(cv, 14, 0x5421);
    writeU32(cv, 16, crc);
    writeU32(cv, 20, size);
    writeU32(cv, 24, size);
    writeU16(cv, 28, nameBytes.length);
    writeU16(cv, 30, 0);
    writeU16(cv, 32, 0);
    writeU16(cv, 34, 0);
    writeU16(cv, 36, 0);
    writeU32(cv, 38, 0);
    writeU32(cv, 42, offset);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, entry.data);
    centralChunks.push(centralHeader);
    offset += localHeader.length + entry.data.length;
  }

  const centralDirBytes = concatBytes(centralChunks);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  writeU32(ev, 0, 0x06054b50);
  writeU16(ev, 4, 0);
  writeU16(ev, 6, 0);
  writeU16(ev, 8, entries.length);
  writeU16(ev, 10, entries.length);
  writeU32(ev, 12, centralDirBytes.length);
  writeU32(ev, 16, offset);
  writeU16(ev, 20, 0);

  return concatBytes([...localChunks, centralDirBytes, eocd]);
}

/**
 * Generates a complete Evidence Package (.zip) containing PDF, summary .txt,
 * structured JSON record, RFC822 .eml email draft, and all uploaded photos.
 */
export async function buildEvidenceZipBlob(complaint: CivicComplaint): Promise<{
  filename: string;
  blob: Blob;
  bytes: Uint8Array;
  entryNames: string[];
}> {
  const pkg = buildComplaintSummaryContent(complaint);
  const pdf = await buildComplaintPdfBlob(complaint);
  const eml = buildRfc822EmlDraft(complaint);

  const sanitizedRecord = {
    ...complaint,
    photos: (complaint.photos ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      caption: p.caption,
      mimeType: p.mimeType,
      sizeBytes: p.sizeBytes,
      addedAt: p.addedAt,
    })),
  };

  const entries: Array<{ name: string; data: Uint8Array }> = [
    { name: pdf.filename, data: pdf.bytes },
    { name: `${complaint.complaint_id}-summary.txt`, data: utf8Bytes(pkg.emailBody) },
    {
      name: `${complaint.complaint_id}-record.json`,
      data: utf8Bytes(JSON.stringify(sanitizedRecord, null, 2)),
    },
    { name: eml.filename, data: utf8Bytes(eml.emlContent) },
  ];

  (complaint.photos ?? []).forEach((photo: CivicPhoto, idx: number) => {
    const fname = sanitizeFilename(`${idx + 1}-${photo.name}`);
    entries.push({
      name: `photos/${fname}`,
      data: base64ToBytes(photo.base64Data),
    });
  });

  const zipBytes = createZipArchive(entries);
  const copy = new Uint8Array(zipBytes.byteLength);
  copy.set(zipBytes);
  return {
    filename: `${complaint.complaint_id}-evidence-package.zip`,
    blob: new Blob([copy], { type: 'application/zip' }),
    bytes: copy,
    entryNames: entries.map((e) => e.name),
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
