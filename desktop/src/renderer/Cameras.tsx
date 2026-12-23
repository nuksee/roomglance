import { useCallback, useEffect, useRef, useState } from 'react';
import { photoLabel } from '../../../src/ui/time';
import type { CameraInfo } from '../ipc';
import { api, messageOf } from './api';
import HelpMenu from './Help';
import LiveView from './LiveView';

export default function Cameras({ email, onSignedOut }: { email: string | null; onSignedOut: () => void }) {
  const demo = email === null;
  const [cameras, setCameras] = useState<CameraInfo[] | null>(null);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watching, setWatching] = useState<number | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.cameras();
      setCameras(list);
      // A photo that fails to load is just missing; the camera still works.
      const loaded = await Promise.all(
        list.map(async (c) => [c.id, await api.photo(c.id).catch(() => null)] as const),
      );
      setPhotos(Object.fromEntries(loaded.filter((p): p is readonly [number, string] => !!p[1])));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => void load(), [load]);

  async function signOut() {
    try {
      await api.signOut();
      onSignedOut();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const selected = cameras?.find((c) => c.id === watching);

  return (
    <div className="app">
      <aside>
        <div className="aside-head">
          <h2>Cameras</h2>
          <button className="link" onClick={load} disabled={loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
        {demo ? <p className="demo-note">Demo: these cameras are made up, and nothing is sent to Blink.</p> : null}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <nav aria-label="Cameras">
          {cameras?.map((c) => (
            <button
              key={c.id}
              className="camera"
              aria-current={c.id === watching}
              aria-label={`Watch ${c.name} live`}
              onClick={() => setWatching(c.id)}
            >
              {photos[c.id] ? <img src={photos[c.id]} alt="" /> : <span className="no-photo" />}
              <span className="camera-text">
                <strong>{c.name}</strong>
                <span className={c.online ? 'muted' : 'offline'}>
                  {c.online ? photoLabel(!!photos[c.id], c.thumbnailAt) : 'Offline'}
                </span>
              </span>
            </button>
          ))}
          {cameras?.length === 0 ? <p className="muted">No cameras on this account.</p> : null}
        </nav>
        <div className="account">
          {demo ? null : <span title={email}>{email}</span>}
          <span>Times are Toronto time</span>
          <div className="account-actions">
            <HelpMenu />
            <button className="link danger" onClick={() => (demo ? signOut() : confirmRef.current?.showModal())}>
              {demo ? 'Leave the demo' : 'Sign out'}
            </button>
          </div>
        </div>
      </aside>

      {selected ? (
        <LiveView
          key={selected.id}
          camera={selected}
          photo={photos[selected.id]}
          demo={demo}
          onClose={() => setWatching(null)}
        />
      ) : (
        <section className="empty">
          <p className="muted">{cameras?.length ? (demo ? 'Choose a camera to see its demo video.' : 'Choose a camera to watch it live.') : loading ? 'Loading your cameras…' : ''}</p>
        </section>
      )}

      <dialog ref={confirmRef} aria-labelledby="sign-out-title">
        <h2 id="sign-out-title">Sign out?</h2>
        <p className="muted">You will need your Blink password and a verification code to sign in again.</p>
        <div className="row">
          <button autoFocus onClick={() => confirmRef.current?.close()}>
            Cancel
          </button>
          <button className="danger" onClick={signOut}>
            Sign out
          </button>
        </div>
      </dialog>
    </div>
  );
}
