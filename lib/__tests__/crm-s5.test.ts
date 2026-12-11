import { describe, expect, it } from 'vitest';
import {
  contactCreateError,
  contactDuplicateHint,
  normalizeContactEmail,
  normalizeContactPhone,
} from '../../app/crm/_components/contacts/contact-helpers';

describe('contact phone normalization (mirrors phone_norm)', () => {
  it('strips formatting and the 91 / trunk-0 prefixes to 10 digits', () => {
    expect(normalizeContactPhone('+91-98200 12345')).toBe('9820012345');
    expect(normalizeContactPhone('09820012345')).toBe('9820012345');
    expect(normalizeContactPhone('9820012345')).toBe('9820012345');
  });

  it('returns null for empty input', () => {
    expect(normalizeContactPhone(null)).toBeNull();
    expect(normalizeContactPhone('')).toBeNull();
    expect(normalizeContactPhone('   ( ) - ')).toBeNull();
  });
});

describe('contact email normalization (mirrors email_norm)', () => {
  it('trims and lowercases', () => {
    expect(normalizeContactEmail('  Ops@Example.COM ')).toBe('ops@example.com');
  });

  it('returns null for empty input', () => {
    expect(normalizeContactEmail(null)).toBeNull();
    expect(normalizeContactEmail('   ')).toBeNull();
  });
});

describe('duplicate hint', () => {
  it('prefers same-phone over same-email', () => {
    expect(
      contactDuplicateHint(
        { phone: '+91 9820012345', email: 'a@example.com' },
        { phone: '9820012345', email: 'b@example.com' },
      ),
    ).toBe('same-phone');
    expect(
      contactDuplicateHint({ phone: '111', email: 'Same@Example.com' }, { phone: '222', email: 'same@example.com' }),
    ).toBe('same-email');
  });

  it('returns null when nothing matches', () => {
    expect(
      contactDuplicateHint({ phone: '111', email: 'a@example.com' }, { phone: '222', email: 'b@example.com' }),
    ).toBeNull();
    expect(contactDuplicateHint({}, {})).toBeNull();
  });
});

describe('create-contact client mirror', () => {
  it('requires a display name', () => {
    expect(contactCreateError({ displayName: '  ', phone: '9820012345', email: null })).toBe('Give the contact a name.');
  });

  it('rejects invalid email like the server parser', () => {
    expect(contactCreateError({ displayName: 'Asha', phone: null, email: 'not-an-email' })).toBe(
      'That email address is invalid.',
    );
  });

  it('requires phone or email (channel check)', () => {
    expect(contactCreateError({ displayName: 'Asha', phone: null, email: null })).toBe(
      'Add a phone number or an email address.',
    );
  });

  it('accepts a phone-only or email-only draft', () => {
    expect(contactCreateError({ displayName: 'Asha', phone: '9820012345', email: null })).toBeNull();
    expect(contactCreateError({ displayName: 'Asha', phone: null, email: 'a@example.com' })).toBeNull();
  });
});
