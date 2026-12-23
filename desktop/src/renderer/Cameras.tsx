import { useCallback, useEffect, useRef, useState } from 'react';
import { photoLabel } from '../../../src/ui/time';
import type { CameraInfo } from '../ipc';
import { api, messageOf } from './api';
import HelpMenu from './Help';
import Motion from './Motion';
import Watch, { forgetLayout } from './Watch';

/** `all` with a camera: that one is enlarged, the rest keep playing. */
type View = { kind: 'none' | 'motion' } | { kind: 'one'; id: number } | { kind: 'all'; id: number | null };
const NONE: View = { kind: 'none' };

export default function Cameras({ email, onSignedOut }: { email: string | null; onSignedOut: () => void }) {
  const demo = email === null;
  const [cameras, setCameras] = useState<CameraInfo[] | null>(null);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(NONE);
  /** Cameras taking a new photo right now. */
  const [taking, setTaking] = useState<number[]>([]);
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

  async function takePhoto(id: number) {
    setTaking((ids) => [...ids, id]);
    setError(null);
    try {
      await api.takePhoto(id);
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setTaking((ids) => ids.filter((x) => x !== id));
    }
  }

  async function setMotion(id: number, enabled: boolean) {
    const show = (on: boolean) =>
      setCameras((list) => list && list.map((c) => (c.id === id ? { ...c, motionEnabled: on } : c)));
    show(enabled);
    setError(null);
    try {
      await api.setMotion(id, enabled);
    } catch (e) {
      show(!enabled);
      setError(messageOf(e));
    }
  }

  async function signOut() {
    try {
      await api.signOut();
      if (!demo) forgetLayout();
      onSignedOut();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const current = view.kind === 'one' || view.kind === 'all' ? view.id : null;
  const watched = view.kind === 'all' ? cameras : view.kind === 'one' ? cameras?.filter((c) => c.id === view.id) : null;
  const enlarge = useCallback((id: number | null) => setView({ kind: 'all', id }), []);
  const choose = (id: number) => setView((v) => (v.kind === 'all' ? { kind: 'all', id } : { kind: 'one', id }));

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
          {cameras && cameras.length > 1 ? (
            <button
              className="nav-item"
              aria-current={view.kind === 'all' && view.id === null}
              onClick={() => setView({ kind: 'all', id: null })}
            >
              {demo ? 'Show all cameras' : 'Watch all cameras live'}
            </button>
          ) : null}
          {cameras?.map((c) => (
            <div key={c.id} className="camera-card" aria-current={c.id === current}>
              <button className="camera" aria-label={`Watch ${c.name} live`} onClick={() => choose(c.id)}>
                {photos[c.id] ? <img src={photos[c.id]} alt="" /> : <span className="no-photo" />}
                <span className="camera-text">
                  <strong>{c.name}</strong>
                  <span className={c.online ? 'muted' : 'offline'}>
                    {c.online ? photoLabel(!!photos[c.id], c.thumbnailAt) : 'Offline'}
                  </span>
                </span>
              </button>
              <div className="camera-tools">
                <button
                  className="link"
                  aria-label={`Take a new photo with ${c.name}`}
                  disabled={taking.includes(c.id)}
                  onClick={() => takePhoto(c.id)}
                >
                  {taking.includes(c.id) ? 'Taking photo…' : 'New photo'}
                </button>
                <button
                  className="switch"
                  role="switch"
                  aria-checked={c.motionEnabled}
                  aria-label={`Motion detection for ${c.name}`}
                  onClick={() => setMotion(c.id, !c.motionEnabled)}
                >
                  {c.motionEnabled ? 'Motion on' : 'Motion off'}
                </button>
              </div>
            </div>
          ))}
          {cameras?.length === 0 ? <p className="muted">No cameras on this account.</p> : null}
        </nav>
        <button
          className="nav-item"
          aria-current={view.kind === 'motion'}
          onClick={() => setView({ kind: 'motion' })}
        >
          Recent motion
        </button>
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

      {view.kind === 'motion' ? (
        <Motion />
      ) : watched?.length ? (
        <Watch
          key={view.kind === 'one' ? view.id : 'all'}
          cameras={watched}
          grid={view.kind === 'all'}
          enlarged={current}
          photos={photos}
          demo={demo}
          onEnlarge={enlarge}
          onClose={() => setView(NONE)}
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
