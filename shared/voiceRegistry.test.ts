import { describe, expect, it } from 'vitest';
import {
  CENTRAL_VOICE_REGISTRY,
  isPersonaCompatibleWithLanguage,
  resolveVoiceSpecForLanguage,
} from './voiceRegistry.js';

describe('Central Multilingual Voice Registry', () => {
  it('defines distinct language-specific voices for te-IN, hi-IN, gu-IN, and en-IN across both profiles', () => {
    for (const profileId of ['reference_v3', 'sarvam_v4_flash'] as const) {
      const profile = CENTRAL_VOICE_REGISTRY[profileId];
      expect(profile.defaultSpeakers['te-IN'].languageCode).toBe('te-IN');
      expect(profile.defaultSpeakers['hi-IN'].languageCode).toBe('hi-IN');
      expect(profile.defaultSpeakers['gu-IN'].languageCode).toBe('gu-IN');
      expect(profile.defaultSpeakers['en-IN'].languageCode).toBe('en-IN');

      // Every Indian language gets a native speaker rather than reusing the English voice
      expect(profile.defaultSpeakers['te-IN'].speaker).not.toBe(
        profile.defaultSpeakers['en-IN'].speaker
      );
      expect(profile.defaultSpeakers['hi-IN'].speaker).not.toBe(
        profile.defaultSpeakers['en-IN'].speaker
      );
      expect(profile.defaultSpeakers['gu-IN'].speaker).not.toBe(
        profile.defaultSpeakers['en-IN'].speaker
      );
    }
  });

  it('rejects incompatible language personas on bulbul:v4-flash and falls back to native default', () => {
    expect(isPersonaCompatibleWithLanguage('simran_en_customer', 'hi-IN', 'bulbul:v4-flash')).toBe(
      false
    );
    expect(isPersonaCompatibleWithLanguage('simran_en_customer', 'te-IN', 'bulbul:v4-flash')).toBe(
      false
    );
    expect(isPersonaCompatibleWithLanguage('pooja_te_conversation', 'gu-IN', 'bulbul:v4-flash')).toBe(
      false
    );
    expect(isPersonaCompatibleWithLanguage('pooja_te_conversation', 'te-IN', 'bulbul:v4-flash')).toBe(
      true
    );

    const resolvedHi = resolveVoiceSpecForLanguage('hi', {
      voiceProfile: 'sarvam_v4_flash',
      requestedSpeaker: 'simran_en_customer',
    });
    expect(resolvedHi.languageCode).toBe('hi-IN');
    expect(resolvedHi.speaker).toBe('kavya_hi_conversational');

    const resolvedTeRef = resolveVoiceSpecForLanguage('te-IN', {
      voiceProfile: 'reference_v3',
    });
    expect(resolvedTeRef.model).toBe('bulbul:v3');
    expect(resolvedTeRef.speaker).toBe('kavitha');
    expect(resolvedTeRef.pace).toBe(0.92);
  });
});
