import { useCallback, useEffect, useState } from 'react';
import { shortTime } from '../../../src/ui/time';
import type { ClipInfo } from '../ipc';
import { api, messageOf } from './api';

/** When the cameras recorded motion in the last 30 days. */
export default function Motion() {
  const [clips, setClips] = useState<ClipInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    setClips(null);
    api.clips().then(setClips, (e) => setError(messageOf(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <main className="motion">
      <header>
        <h1>Recent motion</h1>
        <div className="tools">
          <button onClick={load} disabled={!clips && !error}>
            Refresh
          </button>
        </div>
      </header>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : !clips ? (
        <p className="muted">Loading…</p>
      ) : clips.length === 0 ? (
        <p className="muted">Nothing recorded in the last 30 days.</p>
      ) : (
        <ul>
          {clips.map((clip) => (
            <li key={clip.id}>
              <strong>{clip.cameraName}</strong>
              <span className="muted">{shortTime(clip.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
