import { describe, expect, it } from 'vitest';
import { redirect } from 'next/navigation';
import { formResult } from '../form-result';

describe('formResult', () => {
  it('returns the message on success and on a thrown error', async () => {
    expect(await formResult(async () => 'Saved.')).toEqual({ ok: true, message: 'Saved.' });
    expect(await formResult(async () => { throw new Error('a lost reason is required'); })).toEqual({ ok: false, message: 'a lost reason is required' });
  });
  it('never shows an empty error', async () => {
    const r = await formResult(async () => { throw new Error(''); });
    expect(r?.ok).toBe(false);
    expect(r?.message).not.toBe('');
  });
  it('lets redirect() through', async () => {
    await expect(formResult(async () => redirect('/account'))).rejects.toThrow('NEXT_REDIRECT');
  });
});
