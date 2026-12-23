import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { color } from '../../../src/ui/theme';
import { api } from './api';
import Cameras from './Cameras';
import Login from './Login';

// The phone app's colours, as CSS variables (--bg, --live, …).
for (const [name, value] of Object.entries(color)) document.documentElement.style.setProperty(`--${name}`, value);

/** `email` is null in the demo. */
type Account = { email: string | null } | null;

function App() {
  const [account, setAccount] = useState<Account | 'loading'>('loading');
  const load = () => void api.restore().then(setAccount, () => setAccount(null));
  useEffect(load, []);

  if (account === 'loading') return null;
  if (!account) return <Login onDone={load} onDemo={() => setAccount({ email: null })} />;
  return <Cameras email={account.email} onSignedOut={() => setAccount(null)} />;
}

createRoot(document.getElementById('root')!).render(<App />);
