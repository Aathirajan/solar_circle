'use client';
import { useState } from 'react';

/** Logo upload kept in the form as a small data URI. The server checks the bytes again. */
export default function LogoField({ name, label, value, onChange }: { name: string; label: string; value: string | null; onChange: (v: string | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  function pick(file?: File) {
    setError(null);
    if (!file) return;
    if (file.size > 300_000) return setError('Use a logo under 300 KB.');
    const r = new FileReader();
    r.onload = () => onChange(String(r.result));
    r.onerror = () => setError('Could not read that file.');
    r.readAsDataURL(file);
  }
  return (
    <div className="field">
      <label htmlFor={`${name}-file`}>{label}</label>
      <input type="hidden" name={name} value={value ?? ''} />
      {value && (
        <div className="logo-prev">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="" />
          <button type="button" className="btn small" onClick={() => onChange(null)}>Remove</button>
        </div>)}
      <input id={`${name}-file`} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => pick(e.target.files?.[0])} />
      {error && <p className="err" role="alert">{error}</p>}
    </div>
  );
}
