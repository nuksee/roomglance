import { useState } from 'react';
import { shortTime } from '../../../src/ui/time';
import type { CameraInfo } from '../ipc';
import { useLive } from './useLive';

/**
 * One camera live. Mount with `key={camera.id}`.
 *
 * Honest state, as in the phone app: an old photo is dimmed and labelled "not
 * live", "Live" shows only during real playback, and nothing covers a playing
 * picture (badge above it, controls below). The demo's video
 * is never called live.
 */
export default function LiveView({
  camera,
  photo,
  demo,
  onClose,
}: {
  camera: CameraInfo;
  photo: string | undefined;
  demo: boolean;
  onClose: () => void;
}) {
  const { videoRef, phase, message, retry } = useLive(camera.id, demo);
  const [muted, setMuted] = useState(true);
  const showVideo = phase === 'live' || phase === 'stalled';
  const time = camera.thumbnailAt ? shortTime(camera.thumbnailAt) : '';

  return (
    <section className="live-view" aria-label={`${camera.name} live view`}>
      <header>
        <h1>{camera.name}</h1>
        {demo ? (
          <span className="demo-badge">Demo video — not a real camera</span>
        ) : phase === 'live' ? (
          <span className="live-badge">Live</span>
        ) : null}
      </header>

      <div className="stage">
        <video ref={videoRef} muted={muted} className={showVideo ? '' : 'hidden'} />
        {showVideo ? null : (
          <>
            {photo ? <img className="old-photo" src={photo} alt="" /> : null}
            <div className="overlay">
              {phase === 'connecting' ? <span className="spinner" /> : null}
              <p role="status">{message}</p>
              <span className="not-live">
                {demo ? 'Demo — not live' : photo ? `Previous camera photo — not live${time ? ` · ${time} (Toronto)` : ''}` : 'Not live'}
              </span>
              {phase === 'ended' ? (
                <button className="primary" onClick={retry}>
                  Watch again
                </button>
              ) : null}
            </div>
          </>
        )}
        {phase === 'stalled' ? <span className="not-live stalled">Picture paused — not live</span> : null}
      </div>

      <footer>
        <button aria-pressed={!muted} onClick={() => setMuted((m) => !m)}>
          {muted ? 'Turn sound on' : 'Turn sound off'}
        </button>
        <button onClick={onClose}>Stop watching</button>
      </footer>
    </section>
  );
}
