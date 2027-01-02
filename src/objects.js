// The drawn objects of the app: the week's dumbbell, the dial of an exercise, and small signs for lists.
// Gradients are defined once in index.html.
const BAND_COLORS = { yellow: '#f0bf2c', red: '#dc3b34', black: '#44464d', purple: '#8350dc', green: '#1fa35b' };
export const bandColor = (id) => BAND_COLORS[id] || '#8f939c';

// What an exercise looks like: rings, a band, a dumbbell, or body weight alone.
export function exerciseKind({ name, mode }) {
  if (/кільц/i.test(name)) return 'ring';
  return { band: 'band', weight: 'iron' }[mode] || 'body';
}

export function sign(exercise) {
  const shape = {
    ring: '<path d="M12 1v5" stroke="#d9dbe0" stroke-width="3"/><circle cx="12" cy="14" r="7" fill="none" stroke="url(#wood)" stroke-width="3.6"/>',
    band: '<rect x="3.5" y="7" width="17" height="10" rx="5" fill="none" stroke="#ff7a57" stroke-width="3.4"/>',
    iron: '<g transform="rotate(-38 12 12)"><path d="M0 12h24" stroke="#c3c6ce" stroke-width="2.6"/><g fill="#ff7a57"><rect x="5.2" y="5" width="3.4" height="14" rx="1.3"/><rect x="15.4" y="5" width="3.4" height="14" rx="1.3"/><rect x="1.6" y="7.4" width="2.8" height="9.2" rx="1.1"/><rect x="19.6" y="7.4" width="2.8" height="9.2" rx="1.1"/></g></g>',
    body: '<path d="M2 5h20" stroke="#c3c6ce" stroke-width="3"/><path d="M8 5v7M16 5v7" stroke="#8f939c" stroke-width="2.4"/><circle cx="12" cy="15" r="3.4" fill="#ff7a57"/>'
  }[exerciseKind(exercise)];
  return `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>`;
}

// One pair of plates for each strength workout of the week.
export function dumbbell(done, due) {
  const pair = [[24, 178, 94, 208], [24, 146, 66, 236], [22, 112, 40, 264]].map(([width, height, left, right], i) => {
    const look = i < done ? 'fill="url(#hot)"' : `class="ghost ${due && i === done ? 'due' : ''}"`;
    return [left, right].map((x) => `<rect x="${x}" y="${100 - height / 2}" width="${width}" height="${height}" rx="7" ${look}/>`).join('');
  }).join('');
  const grip = Array.from({ length: 12 }, (_, i) => `<path d="M${124 + i * 7} 87l5 26" stroke="#55585f" stroke-width="1.5"/>`).join('');
  return `<svg class="dumbbell" viewBox="0 0 326 206" role="img" aria-label="Силові цього тижня: ${done} з 3"><ellipse cx="163" cy="194" rx="140" ry="10" fill="#0b0c0d"/>
    <rect x="18" y="91" width="290" height="18" rx="9" fill="url(#steel)"/><rect x="118" y="86" width="90" height="28" rx="8" fill="url(#steel)"/>${grip}${pair}</svg>`;
}

// The big object of an exercise. Each completed set lights one arc.
export function dial({ kind, band, sets }) {
  const rubber = (radius, width) => `<circle cx="130" cy="130" r="${radius}" fill="none" stroke="${bandColor(band)}" stroke-width="${width}"/>
    <circle cx="130" cy="130" r="${radius + width * 0.28}" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="${width * 0.14}"/>
    <circle cx="130" cy="130" r="${radius - width * 0.36}" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="${width * 0.2}"/>`;
  const stretched = band && band !== 'none';
  const body = {
    ring: `<rect x="115" y="-40" width="30" height="62" fill="url(#strap)"/><circle cx="130" cy="130" r="115" fill="none" stroke="url(#wood)" stroke-width="21"/>
      <path d="M36 68A112 112 0 0 1 104 21" fill="none" stroke="#ffe9c9" stroke-opacity=".8" stroke-width="4" stroke-linecap="round"/>
      <rect x="115" y="1" width="30" height="27" rx="3" fill="url(#strap)"/>${stretched ? rubber(101, 9) : ''}`,
    band: stretched ? rubber(114, 22) : '<circle cx="130" cy="130" r="114" fill="none" stroke="url(#steel)" stroke-width="12"/>',
    iron: '<circle cx="130" cy="130" r="125" fill="url(#disc)" stroke="#5a5c63"/><circle cx="130" cy="130" r="112" fill="none" stroke="#1a1b1d" stroke-width="1.5"/>',
    body: '<circle cx="130" cy="130" r="118" fill="url(#disc)" stroke="url(#steel)" stroke-width="6"/>'
  }[kind];
  const slot = 360 / sets.length;
  const arcs = sets.map((done, i) => `<circle class="arc ${done ? 'on' : ''}" cx="130" cy="130" r="88" pathLength="360" stroke-dasharray="${slot - 15} 360" transform="rotate(${i * slot - 82.5} 130 130)"/>`).join('');
  return `<svg viewBox="0 0 260 262" aria-hidden="true"><circle cx="133" cy="137" r="122" fill="#0b0c0d" opacity=".7"/><circle cx="130" cy="130" r="100" fill="#1b1c1e"/>${body}
    <circle cx="130" cy="130" r="88" fill="none" stroke="#0e0f11" stroke-width="15"/>${arcs}<circle cx="130" cy="130" r="78" fill="url(#disc)" stroke="#121315" stroke-width="2"/></svg>`;
}
