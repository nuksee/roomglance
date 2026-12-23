/** Times are in the device's own time zone. */
function dayKey(d: Date) {
  return d.toLocaleDateString('en-CA');
}

/** One line about a still photo: when it was taken, as far as we know. */
export function photoLabel(hasPhoto: boolean, takenAt: string | null): string {
  if (!hasPhoto) return 'No photo yet';
  const time = takenAt ? shortTime(takenAt) : '';
  return time ? `Photo ${time}` : 'Photo, time unknown';
}

/** Short time: "2:41 p.m." today, "Dec 21, 2:41 p.m." otherwise. */
export function shortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
  if (dayKey(d) === dayKey(new Date())) return time;
  const day = d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  return `${day}, ${time}`;
}
