/** Clip normalisation for round-2 actors: strips armature prefixes, aliases to Idle/Walk/Run/Attack/Death/Jump/Land/Hit/Shoot, dedupes. */
const ALIAS = {
  Gallop: 'Run', Running: 'Run', Fast_Flying: 'Run', Walking: 'Walk', Flying: 'Walk', Flying_Idle: 'Idle', Dead: 'Death',
  Headbutt: 'Attack', Attack_Headbutt: 'Attack', Bite_Front: 'Attack', Punch: 'Attack',
  Jump_Start: 'Jump', Jump_Land: 'Land', Jump_ToIdle: 'Land', Jump_toIdle: 'Land',
  HitReact: 'Hit', HitRecieve: 'Hit', Idle_HitReact_Left: 'Hit',
};
const KEEP = new Set(['Idle', 'Walk', 'Run', 'Attack', 'Death', 'Jump', 'Land', 'Hit', 'Shoot']);
const PREFIX = /^(Rat|Robot|Spider|Bat|Wasp|Slime)_/;
/** Cleans a raw clip name. */
export const cleanName = (n) => { let s = n.split('|').pop().replace(PREFIX, ''); return ALIAS[s] ?? s; };

/** Renames, dedupes and prunes the document's animations; synthesises Idle (copy of Walk) for flyers lacking it. */
export function normalizeClips(doc) {
  const root = doc.getRoot();
  const seen = new Set();
  // prefer exact (already clean) names first so aliases never shadow them
  const anims = [...root.listAnimations()].sort((a, b) => Number(cleanName(a.getName()) !== a.getName()) - Number(cleanName(b.getName()) !== b.getName()));
  for (const a of anims) {
    const n = cleanName(a.getName());
    if (!KEEP.has(n) || seen.has(n)) { a.dispose(); continue; }
    seen.add(n); a.setName(n);
  }
  if (!seen.has('Idle') && seen.has('Walk')) {
    const w = root.listAnimations().find((a) => a.getName() === 'Walk');
    const c = doc.createAnimation('Idle');
    const map = new Map();
    for (const ch of w.listChannels()) {
      const s = ch.getSampler();
      if (!map.has(s)) map.set(s, doc.createAnimationSampler().setInput(s.getInput()).setOutput(s.getOutput()).setInterpolation(s.getInterpolation()));
      c.addChannel(doc.createAnimationChannel().setTargetNode(ch.getTargetNode()).setTargetPath(ch.getTargetPath()).setSampler(map.get(s)));
      c.addSampler(map.get(s));
    }
  }
}
