'use client';
import { useState } from 'react';

/** Submit button that asks for explicit confirmation first.
 * Used for destructive admin operations (e.g. ending a paid seat)
 * so a stray click cannot revoke a customer's access. */
export default function ConfirmButton({ label, message, small }: { label: string; message: string; small?: boolean }) {
  const [armed, setArmed] = useState(false);
  if (!armed) return <button type="button" className={small ? 'btn small' : 'btn'} onClick={() => setArmed(true)}>{label}</button>;
  return (
    <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
      <button type="submit" className={small ? 'btn small' : 'btn'}>{message}</button>
      <button type="button" className={small ? 'btn small' : 'btn'} onClick={() => setArmed(false)}>Keep</button>
    </span>
  );
}
