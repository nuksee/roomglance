import { useState, type FormEvent } from 'react';
import { api, messageOf } from './api';
import HelpMenu from './Help';

export default function Login({ onDone, onDemo }: { onDone: () => void; onDemo: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = needsCode ? !!code.trim() : !!email.trim() && !!password;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError(null);
    try {
      if (needsCode) {
        await api.verify(code.trim());
        onDone();
      } else {
        const result = await api.login(email.trim(), password);
        setPassword(''); // never keep it around
        if (result === '2fa') setNeedsCode(true);
        else onDone();
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function tryDemo() {
    setError(null);
    try {
      await api.startDemo();
      onDemo();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1>{needsCode ? 'Enter your code' : __APP_NAME__}</h1>
        <p className="muted">
          {needsCode
            ? `Blink sent a verification code for ${email.trim()}.`
            : 'Watch your Blink cameras on this PC. Sign in with your Blink account; your password is not stored. This app is not made by Blink or Amazon.'}
        </p>
        {needsCode ? (
          <label key="code">
            Verification code
            <input
              className="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        ) : (
          <>
            <label key="email">
              Email
              <input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label key="password">
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
          </>
        )}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="primary" disabled={busy || !ready}>
          {busy ? 'Please wait…' : needsCode ? 'Verify code' : 'Sign in'}
        </button>
        {needsCode ? (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => {
              setNeedsCode(false);
              setCode('');
              setError(null);
            }}
          >
            Back to sign in
          </button>
        ) : (
          <button type="button" className="link" disabled={busy} onClick={tryDemo}>
            No cameras yet? Try the demo
          </button>
        )}
      </form>
      <div className="login-help">
        <HelpMenu />
      </div>
    </main>
  );
}
