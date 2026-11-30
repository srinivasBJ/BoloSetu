import { describe, expect, it } from 'vitest';
import { extractFactualEntities, verifyPreservedEntities } from './entities.js';
import { detectLanguageByScript, detectLanguageWithMix } from './languages.js';
import { LocalDemoTranslationProvider } from './localTranslation.js';

describe('Language Detection & Factual Entity Preservation', () => {
  it('detects Telugu, Hindi, Gujarati, and English scripts', () => {
    expect(detectLanguageByScript('మా వీధిలో నీటి పైపు లీక్ అవుతోంది.')).toBe('te');
    expect(detectLanguageByScript('हमारी गली में पानी का पाइप लीक हो रहा है।')).toBe('hi');
    expect(detectLanguageByScript('અમારી શેરીમાં પાણીની પાઇપ લીક થઈ રહી છે.')).toBe('gu');
    expect(detectLanguageByScript('Water pipeline leak in Ward 12')).toBe('en');
  });

  it('extracts numbers, ward codes, phone numbers, and flags missing or transliterated entities', () => {
    const source = 'Water leak in Ward 12, call 9876543210 at 10:30 AM.';
    const entities = extractFactualEntities(source);
    expect(entities.some((e) => e.value.includes('Ward 12'))).toBe(true);
    expect(entities.some((e) => e.value === '9876543210')).toBe(true);
    expect(entities.some((e) => e.value === '10:30 AM')).toBe(true);

    const goodCheck = verifyPreservedEntities(
      source,
      'వార్డు 12 దగ్గర నీటి లీకేజీ, 10:30 AM కు 9876543210 కు కాల్ చేయండి.'
    );
    expect(goodCheck.requiresConfirmation).toBe(false);
    expect(goodCheck.missing).toHaveLength(0);

    const transliteratedProperNoun = verifyPreservedEntities(
      'Leak near Gandhi Nagar Ward 12',
      'గాంధీ నగర్ వార్డ్ 12 దగ్గర లీక్'
    );
    expect(transliteratedProperNoun.requiresConfirmation).toBe(true);
    expect(transliteratedProperNoun.missing.some((m) => m.value === 'Gandhi Nagar')).toBe(true);

    const badCheck = verifyPreservedEntities(source, 'వార్డు లో నీటి లీకేజీ ఉంది.');
    expect(badCheck.requiresConfirmation).toBe(true);
    expect(badCheck.missing.length).toBeGreaterThan(0);
  });

  it('translates verified compositional civic templates and auto-detects mismatched scripts', async () => {
    const provider = new LocalDemoTranslationProvider();

    // User types English while dropdown was accidentally left on 'te', target 'hi'
    const res = await provider.translate(
      'Broken streetlight near Gandhi Nagar Ward 12',
      'te',
      'hi'
    );
    expect(res.translated).toBe(true);
    expect(res.sourceLanguage).toBe('en');
    expect(res.translatedText).toContain('Gandhi Nagar');
    expect(res.translatedText).toContain('स्ट्रीट लाइट');
    expect(res.requiresConfirmation).toBe(true);

    // Friendly greeting alias works offline too
    const greet = await provider.translate('hello', 'en', 'te');
    expect(greet.translated).toBe(true);
    expect(greet.translatedText).toContain('నమస్కారం');

    // Preserves Telugu primary script when code-mixed with English terms
    const mixed = detectLanguageWithMix('మా వీధిలో Ward 12 water pipe leak అవుతోంది');
    expect(mixed.primary).toBe('te');
    expect(mixed.isCodeMixed).toBe(true);
    expect(mixed.scriptsDetected).toContain('en');
  });
});
