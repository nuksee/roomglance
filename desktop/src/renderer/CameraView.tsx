import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { shortTime } from '../../../src/ui/time';
import type { CameraInfo } from '../ipc';
import { Icon, IconButton } from './icons';
import { useLive, type Phase } from './useLive';
import { useTalk } from './useTalk';
import { useZoom } from './useZoom';

type Props = {
  camera: CameraInfo;
  photo: string | undefined;
  demo: boolean;
  /** Fills the watch area; otherwise it is a tile of the grid. */
  big: boolean;
  /** Behind a big camera: out of sight, but still playing. */
  behind: boolean;
  /** The tile's place in the grid. */
  size: CSSProperties | undefined;
  startDelayMs: number;
  soundOn: boolean;
  onSound: () => void;
  /** A tile's picture was clicked. */
  onEnlarge: () => void;
  onBack: () => void;
  backLabel: string;
  fullscreen: boolean;
  onFullscreen: () => void;
  onPhase: (id: number, phase: Phase) => void;
  /** Changes when every ended stream should start again. */
  retryKey: number;
  /** Size and order controls, shown instead of the tile's usual ones. */
  arrange: ReactNode;
};

/**
 * One camera live, big or as a tile. The same element serves both, so
 * enlarging a tile never restarts its stream.
 *
 * Honest state, as in the phone app: an old photo is dimmed and labelled "not
 * live", "Live" shows only during real playback, and nothing covers a playing
 * picture (badge and controls sit outside it; in fullscreen they appear only
 * while the mouse moves). The demo's video is never called live.
 */
export default function CameraView(p: Props) {
  const { camera, photo, demo, big } = p;
  const { videoRef, streamId, phase, message, retry } = useLive(camera.id, demo, p.startDelayMs);
  const showVideo = phase === 'live' || phase === 'stalled';
  const talk = useTalk(streamId, phase === 'live');
  const zoom = useZoom(big && showVideo);
  const time = camera.thumbnailAt ? shortTime(camera.thumbnailAt) : '';

  const { onPhase, retryKey } = p;
  useEffect(() => onPhase(camera.id, phase), [camera.id, phase, onPhase]);
  useEffect(() => {
    if (retryKey && phase === 'ended') retry();
    // Only when asked to, not when the phase changes later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryKey]);

  const { zoomBy, reset } = zoom;
  useEffect(() => {
    if (!big || !showVideo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === '+' || e.key === '=') zoomBy(1.4);
      else if (e.key === '-') zoomBy(1 / 1.4);
      else if (e.key === '0') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big, showVideo, zoomBy, reset]);

  const badge = demo ? (
    <span className="demo-badge">{big ? 'Demo video — not a real camera' : 'Demo'}</span>
  ) : phase === 'live' ? (
    <span className="live-badge">Live</span>
  ) : null;

  const notLive = demo
    ? 'Demo — not live'
    : !photo
      ? 'Not live'
      : big
        ? `Previous camera photo — not live${time ? ` · ${time} (Toronto)` : ''}`
        : `Not live · ${time ? `photo ${time}` : 'old photo'}`;

  const sound = p.soundOn ? 'Turn sound off' : 'Turn sound on';

  const talkLabel = { off: 'Hold to talk', starting: 'Wait…', on: 'Talking' }[talk.state];
  // The demo has no camera to talk to.
  const talkButton = demo ? null : (
    <button
      className={`talk ${talk.state}${big ? '' : ' icon'}`}
      title={big ? undefined : talkLabel}
      aria-label={`${talkLabel}: ${camera.name}`}
      disabled={phase !== 'live' && talk.state === 'off'}
      onPointerDown={(e) => e.button === 0 && void talk.hold()}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) void talk.hold();
      }}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && talk.release()}
      onBlur={talk.release}
    >
      <Icon name="mic" />
      {big ? talkLabel : null}
    </button>
  );
  const talkNote = talk.note ? (
    <p className="talk-note" role="status">
      {talk.note}
    </p>
  ) : null;

  return (
    <section
      className={`view ${big ? 'big' : 'tile'}${p.behind ? ' behind' : ''}`}
      style={big ? undefined : p.size}
      aria-label={`${camera.name} live view`}
    >
      {big ? (
        <header>
          <h1>{camera.name}</h1>
          {badge}
        </header>
      ) : null}

      <div className={`stage${zoom.zoomed ? ' zoomed' : ''}`} ref={zoom.stageRef}>
        <video ref={videoRef} muted={!p.soundOn || talk.state !== 'off'} className={showVideo ? '' : 'hidden'} style={zoom.style} />
        {showVideo ? null : (
          <>
            {photo ? <img className="old-photo" src={photo} alt="" /> : null}
            <div className="overlay">
              {phase === 'connecting' ? <span className="spinner" /> : null}
              {big || phase === 'ended' ? <p role="status">{message}</p> : null}
              <span className="not-live">{notLive}</span>
              {big && phase === 'ended' ? (
                <button className="primary" onClick={retry}>
                  Watch again
                </button>
              ) : null}
            </div>
          </>
        )}
        {phase === 'stalled' ? <span className="not-live stalled">Picture paused — not live</span> : null}
        {big || p.arrange ? null : (
          <button className="enlarge" title="Enlarge" aria-label={`Enlarge ${camera.name}`} onClick={p.onEnlarge} />
        )}
      </div>

      {big ? (
        <footer>
          <button aria-pressed={p.soundOn} onClick={p.onSound}>
            <Icon name={p.soundOn ? 'soundOn' : 'soundOff'} />
            {sound}
          </button>
          {talkButton}
          {zoom.zoomed ? <button onClick={reset}>Whole picture</button> : null}
          <button onClick={p.onFullscreen}>
            <Icon name={p.fullscreen ? 'fullscreenExit' : 'fullscreen'} />
            {p.fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          </button>
          <button onClick={p.onBack}>{p.backLabel}</button>
          {talkNote}
        </footer>
      ) : (
        <footer className="caption">
          {talkNote ?? <strong title={camera.name}>{camera.name}</strong>}
          {p.arrange ?? (
            <>
              {badge}
              {phase === 'ended' ? (
                <IconButton icon="retry" label={`Watch ${camera.name} again`} onClick={retry} />
              ) : null}
              <IconButton
                icon={p.soundOn ? 'soundOn' : 'soundOff'}
                label={`${sound} for ${camera.name}`}
                pressed={p.soundOn}
                onClick={p.onSound}
              />
              {talkButton}
            </>
          )}
        </footer>
      )}
    </section>
  );
}
