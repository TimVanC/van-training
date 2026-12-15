import { describe, expect, it } from 'vitest';
import { formatPhone, toE164 } from './phone';

describe('toE164', () => {
  it('accepts common US formats', () => {
    expect(toE164('(212) 555-0142')).toBe('+12125550142');
    expect(toE164('212.555.0142')).toBe('+12125550142');
    expect(toE164('+1 212 555 0142')).toBe('+12125550142');
    expect(toE164('12125550142')).toBe('+12125550142');
  });

  it('rejects numbers that are not valid US numbers', () => {
    expect(toE164('')).toBeNull();
    expect(toE164('555-0142')).toBeNull();
    expect(toE164('22125550142')).toBeNull();
    expect(toE164('(012) 555-0142')).toBeNull();
    expect(toE164('(212) 155-0142')).toBeNull();
  });
});

describe('formatPhone', () => {
  it('formats E.164 for display', () => {
    expect(formatPhone('+12125550142')).toBe('(212) 555-0142');
  });

  it('leaves other strings alone', () => {
    expect(formatPhone('12345')).toBe('12345');
  });
});
