import type { PreservedEntity } from './types.js';

/**
 * Extracts factual entities (numbers, phone digits, ward/house codes, dates/times,
 * and capitalized landmarks/proper nouns) so translations can verify factual fidelity.
 */
export function extractFactualEntities(text: string): PreservedEntity[] {
  if (!text) return [];
  const entities: PreservedEntity[] = [];
  const seen = new Set<string>();

  const pushEntity = (type: PreservedEntity['type'], value: string) => {
    const clean = value.trim();
    if (!clean) return;
    const key = `${type}:${clean.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      entities.push({ type, value: clean });
    }
  };

  // Phone numbers (Indian 10-digit or +91)
  const phoneRegex = /(?:\+91[-\s]?)?[6-9]\d{9}\b/g;
  for (const match of text.matchAll(phoneRegex)) {
    pushEntity('phone', match[0]);
  }

  // Ward / plot / house / pin / complaint ID codes
  const codeRegex = /\b(?:Ward|Plot|House|Flat|Sector|Block|Phase|Pin|Pincode|BS|REQ)[-\s#:]?[A-Z0-9-]{1,12}\b/gi;
  for (const match of text.matchAll(codeRegex)) {
    pushEntity('ward_or_code', match[0]);
  }

  // Dates and times
  const dateTimeRegex = /\b(?:\d{1,2}[:.]\d{2}\s?(?:AM|PM|am|pm)?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/g;
  for (const match of text.matchAll(dateTimeRegex)) {
    pushEntity('date_time', match[0]);
  }

  // Standalone numbers (ASCII & Indic numerals converted/captured)
  const numberRegex = /\b\d+(?:[.,]\d+)?\b/g;
  for (const match of text.matchAll(numberRegex)) {
    const val = match[0];
    // Avoid duplicating digits already captured inside phone/date/code
    const alreadyCovered = entities.some((e) => e.value.includes(val));
    if (!alreadyCovered) {
      pushEntity('number', val);
    }
  }

  // Proper nouns / landmarks (multi-word capitalized phrases in Latin script)
  const properNounRegex = /\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})+)\b/g;
  for (const match of text.matchAll(properNounRegex)) {
    const phrase = match[1].replace(/\s+(?:Ward|Sector|Block|Phase|Plot)$/i, '').trim();
    const ignored = ['The ', 'This ', 'There ', 'Please ', 'Check ', 'My '];
    if (phrase.includes(' ') && !ignored.some((prefix) => phrase.startsWith(prefix))) {
      pushEntity('proper_noun', phrase);
    }
  }

  return entities;
}

/**
 * Checks which factual entities from the source text are preserved in the translated output.
 */
export function verifyPreservedEntities(
  sourceText: string,
  translatedText: string
): {
  preserved: PreservedEntity[];
  missing: PreservedEntity[];
  requiresConfirmation: boolean;
  confirmationReason?: string;
} {
  const sourceEntities = extractFactualEntities(sourceText);
  if (sourceEntities.length === 0) {
    return {
      preserved: [],
      missing: [],
      requiresConfirmation: false,
    };
  }

  const normalizedTarget = translatedText.toLowerCase();
  const preserved: PreservedEntity[] = [];
  const missing: PreservedEntity[] = [];

  for (const entity of sourceEntities) {
    const needle = entity.value.toLowerCase();
    // For codes like "Ward 12", check either full match or the numeric token
    const digits = entity.value.match(/\d+/)?.[0];
    if (normalizedTarget.includes(needle) || (digits && normalizedTarget.includes(digits))) {
      preserved.push(entity);
    } else {
      missing.push(entity);
    }
  }

  if (missing.length > 0) {
    return {
      preserved,
      missing,
      requiresConfirmation: true,
      confirmationReason: `Verify factual details that may have changed in translation: ${missing
        .map((m) => m.value)
        .join(', ')}`,
    };
  }

  return {
    preserved,
    missing: [],
    requiresConfirmation: false,
  };
}
