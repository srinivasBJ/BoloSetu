import { describe, it, expect } from 'vitest';
import {
  VERIFIED_AUTHORITY_DIRECTORY,
  getVmcPortalFieldHints,
  resolveCivicAuthority,
} from './authorityResolver.js';

describe('shared/authorityResolver', () => {
  it('resolves explicit VMC city localities (e.g. Waghodia Road, Alkapuri, Ward 12) to VMC with high confidence', () => {
    const resWaghodiaRoad = resolveCivicAuthority({
      description: 'Large pothole near Parul Sevashram, Waghodia Road, Vadodara',
      street: 'Waghodia Road',
      area: 'Waghodia Road',
      city: 'Vadodara',
      pincode: '390019',
      category: 'road_pothole',
    });

    expect(resWaghodiaRoad.primaryAuthority?.id).toBe('vmc');
    expect(resWaghodiaRoad.primaryAuthority?.type).toBe('municipal_corporation');
    expect(resWaghodiaRoad.confidence).toBe('high');
    expect(resWaghodiaRoad.needsConfirmation).toBe(false);
    expect(resWaghodiaRoad.primaryAuthority?.officialPortalUrl).toBe(
      'https://register.dial24hrs.in/RegisterComplaint.aspx'
    );
    expect(resWaghodiaRoad.primaryAuthority?.officialEmail).toBe('notification@vmc.gov.in');
    expect(resWaghodiaRoad.primaryAuthority?.whatsappNumber).toBe('+91 99131 66666');
    expect(resWaghodiaRoad.primaryAuthority?.helplineNumber).toBe('1800-233-0265');

    const resWard = resolveCivicAuthority({
      description: 'Broken streetlight in Alkapuri Ward 12 Vadodara',
      ward: 'Ward 12',
      area: 'Alkapuri',
      city: 'Vadodara',
      category: 'broken_streetlight',
    });
    expect(resWard.primaryAuthority?.id).toBe('vmc');
    expect(resWard.confidence).toBe('high');
  });

  it('does NOT conflate "Waghodia, Vadodara" with "Waghodia Road" and asks for disambiguation', () => {
    const res = resolveCivicAuthority({
      description: 'There is a dangerous pothole near Street 3, Waghodia, Vadodara.',
      street: 'Street 3',
      area: 'Waghodia',
      city: 'Vadodara',
      category: 'road_pothole',
    });

    expect(res.confidence).toBe('ambiguous');
    expect(res.needsConfirmation).toBe(true);
    expect(res.ambiguityQuestion).toBeTruthy();
    expect(res.warnings.some((w) => w.includes('NOT the same administrative jurisdiction'))).toBe(true);
    const ids = res.candidateAuthorities.map((a) => a.id);
    expect(ids).toContain('vmc');
    expect(ids).toContain('waghodia_gram_panchayat');
    expect(ids).toContain('vadodara_district_panchayat');
    expect(ids).toContain('gujarat_rnb');
  });

  it('routes Waghodia rural/taluka coordinates to rural Panchayat / District candidates with confirmation', () => {
    const res = resolveCivicAuthority({
      description: 'Pothole near Street 3, Waghodia',
      gps: { latitude: 22.304, longitude: 73.395, capturedAt: '2026-11-30T00:00:00.000Z' }, // Waghodia town/taluka east of VMC limit
      category: 'road_pothole',
    });

    expect(res.primaryAuthority?.id).toBe('waghodia_gram_panchayat');
    expect(res.needsConfirmation).toBe(true);
    expect(res.candidateAuthorities.map((a) => a.id)).toContain('gujarat_rnb');
  });

  it('refuses to blindly route based on PIN code alone', () => {
    const res = resolveCivicAuthority({
      pincode: '390019',
      category: 'road_pothole',
    });

    expect(res.primaryAuthority).toBeNull();
    expect(res.confidence).toBe('unresolved');
    expect(res.needsConfirmation).toBe(true);
    expect(res.warnings.some((w) => w.toLowerCase().includes('pin boundaries span'))).toBe(true);
    expect(res.candidateAuthorities.length).toBeGreaterThanOrEqual(4);
  });

  it('routes State Highway / R&B ownership to Gujarat Roads and Buildings Department (GujMarg)', () => {
    const res = resolveCivicAuthority({
      description: 'Deep pothole near SH-63 junction outside town',
      roadOwnership: 'state_highway_rnb',
      category: 'road_pothole',
    });

    expect(res.primaryAuthority?.id).toBe('gujarat_rnb');
    expect(res.primaryAuthority?.mobileAppUrl).toBe(
      'https://play.google.com/store/apps/details?id=com.satra.gujmarg'
    );
    expect(res.confidence).toBe('high');
    expect(res.needsConfirmation).toBe(false);
  });

  it('routes National Highway ownership to NHAI without routing to MLA', () => {
    const res = resolveCivicAuthority({
      description: 'Road crater on NH-48 bypass near Vadodara',
      roadOwnership: 'national_highway_nhai',
      category: 'road_pothole',
    });

    expect(res.primaryAuthority?.id).toBe('nhai');
    expect(res.primaryAuthority?.helplineNumber).toBe('1033');
    expect(JSON.stringify(res)).not.toMatch(/\bMLA\b/);
  });

  it('keeps Gujarat SWAGAT strictly as escalation option, never default first destination', () => {
    const res = resolveCivicAuthority({
      description: 'Dangerous pothole on Karelibaug Main Road, Vadodara',
      area: 'Karelibaug',
      city: 'Vadodara',
      category: 'road_pothole',
    });

    expect(res.primaryAuthority?.id).toBe('vmc');
    expect(res.primaryAuthority?.isEscalationOnly).toBeFalsy();
    expect(res.escalationOption.id).toBe('gujarat_swagat');
    expect(res.escalationOption.isEscalationOnly).toBe(true);
    expect(res.escalationOption.officialPortalUrl).toBe('https://swagat.gujarat.gov.in');
  });

  it('supports manual confirmation selection from candidates and provides VMC portal field hints', () => {
    const confirmed = resolveCivicAuthority({
      description: 'Street 3, Waghodia, Vadodara',
      manualSelectedAuthorityId: 'vmc',
      category: 'road_pothole',
    });

    expect(confirmed.confirmedByUser).toBe(true);
    expect(confirmed.selectedAuthorityId).toBe('vmc');
    expect(confirmed.primaryAuthority?.id).toBe('vmc');
    expect(confirmed.needsConfirmation).toBe(false);

    const hints = getVmcPortalFieldHints('road_pothole');
    expect(hints.department).toContain('Road');
    expect(hints.complaintCategory).toContain('Roads');
    expect(VERIFIED_AUTHORITY_DIRECTORY.vmc.maxPhotos).toBe(5);
  });
});
