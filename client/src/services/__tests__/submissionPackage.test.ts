import { describe, expect, it } from 'vitest';
import { resolveCivicAuthority } from '@shared/authorityResolver.js';
import type { CivicComplaint } from '@shared/types.js';
import {
  buildComplaintPdfBlob,
  buildComplaintSummaryContent,
  buildEvidenceZipBlob,
  buildMailtoHref,
  buildRfc822EmlDraft,
  buildWhatsAppHref,
} from '../submissionPackage.ts';

function createSampleComplaint(): CivicComplaint {
  const resolution = resolveCivicAuthority({
    description: 'Deep dangerous pothole near Parul Sevashram Hospital on Waghodia Road, Vadodara',
    street: 'Waghodia Road',
    landmark: 'Near Parul Sevashram Hospital',
    area: 'Waghodia Road',
    ward: 'Ward 12',
    city: 'Vadodara',
    pincode: '390019',
    gps: {
      latitude: 22.3012,
      longitude: 73.2245,
      accuracyMeters: 12,
      capturedAt: '2026-11-30T00:00:00.000Z',
    },
    category: 'road_pothole',
  });

  return {
    complaint_id: 'BS-VMC-101',
    category: 'road_pothole',
    description: 'వాఘోడియా రోడ్డు మీద పెద్ద గుంత ఉంది.',
    source_language: 'te',
    translated_description: 'Deep dangerous pothole near Parul Sevashram Hospital on Waghodia Road, Vadodara.',
    official_language_description: 'વાઘોડિયા રોડ, વડોદરા પર પારુલ સેવાશ્રમ હોસ્પિટલ પાસે મોટો ખતરનાક ખાડો છે.',
    official_language_code: 'gu',
    location: 'Waghodia Road, Vadodara',
    landmark: 'Near Parul Sevashram Hospital',
    street: 'Waghodia Road',
    area: 'Waghodia Road',
    ward: 'Ward 12',
    city: 'Vadodara',
    pincode: '390019',
    gps: {
      latitude: 22.3012,
      longitude: 73.2245,
      accuracyMeters: 12,
      capturedAt: '2026-11-30T00:00:00.000Z',
    },
    incident_datetime: '2026-11-30T00:00:00.000Z',
    road_ownership: 'municipal_street',
    photos: [
      {
        id: 'photo-1',
        name: 'pothole-evidence.png',
        mimeType: 'image/png',
        sizeBytes: 12,
        base64Data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk',
        addedAt: '2026-11-30T00:00:00.000Z',
      },
    ],
    contact: {
      name: 'Citizen Demo',
      email: 'citizen@example.org',
      phone: '9876543210',
    },
    authority_resolution: resolution,
    priority: 'high',
    status: 'confirmed_local',
    lifecycle_status: 'ready_to_submit',
    confirmed_by_user: true,
    created_at: '2026-11-30T00:00:00.000Z',
    updated_at: '2026-11-30T00:00:00.000Z',
  };
}

describe('client/src/services/submissionPackage', () => {
  it('prepares official Gujarati, English, Original, VMC portal fields, GPS, and honest mailto/WhatsApp links', () => {
    const complaint = createSampleComplaint();
    const pkg = buildComplaintSummaryContent(complaint);

    expect(pkg.authorityName).toContain('Vadodara Municipal Corporation');
    expect(pkg.officialPortalUrl).toBe('https://register.dial24hrs.in/RegisterComplaint.aspx');
    expect(pkg.officialGujaratiText).toContain('વાઘોડિયા');
    expect(pkg.englishText).toContain('22.301200, 73.224500');
    expect(pkg.originalText).toContain('వాఘోడియా రోడ్డు');
    expect(pkg.portalChecklist.map((c) => c.field)).toContain('Ward selection');
    expect(pkg.portalChecklist.map((c) => c.field)).toContain('Department');

    const mailto = buildMailtoHref(complaint);
    expect(mailto.href.startsWith('mailto:notification%40vmc.gov.in')).toBe(true);
    expect(mailto.attachmentLimitationNote).toContain('do NOT attach photographs automatically');

    const wa = buildWhatsAppHref(complaint);
    expect(wa.href.startsWith('https://wa.me/919913166666?text=')).toBe(true);
  });

  it('generates a valid RFC822 multipart/mixed .eml draft with actual photo attachments', () => {
    const complaint = createSampleComplaint();
    const eml = buildRfc822EmlDraft(complaint);

    expect(eml.filename).toBe('BS-VMC-101-draft.eml');
    expect(eml.attachmentCount).toBe(1);
    expect(eml.emlContent).toContain('To: notification@vmc.gov.in');
    expect(eml.emlContent).toContain('MIME-Version: 1.0');
    expect(eml.emlContent).toContain('X-Unsent: 1');
    expect(eml.emlContent).toContain('Content-Type: multipart/mixed; boundary="----=_BoloSetu_');
    expect(eml.emlContent).toContain('Content-Disposition: attachment; filename="1-pothole-evidence.png"');
    expect(eml.emlContent).toContain('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk');
  });

  it('builds a valid non-empty PDF and a ZIP evidence package containing PDF, EML, JSON, and photos', async () => {
    const complaint = createSampleComplaint();
    const pdf = await buildComplaintPdfBlob(complaint);
    const pdfText = new TextDecoder().decode(pdf.bytes);

    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf.bytes.length).toBeGreaterThan(300);

    const zip = await buildEvidenceZipBlob(complaint);
    expect(zip.bytes[0]).toBe(0x50); // 'P'
    expect(zip.bytes[1]).toBe(0x4b); // 'K'
    expect(zip.bytes[2]).toBe(0x03);
    expect(zip.bytes[3]).toBe(0x04);
    expect(zip.entryNames).toContain('BS-VMC-101-report.pdf');
    expect(zip.entryNames).toContain('BS-VMC-101-draft.eml');
    expect(zip.entryNames).toContain('BS-VMC-101-record.json');
    expect(zip.entryNames).toContain('photos/1-pothole-evidence.png');
  });
});
