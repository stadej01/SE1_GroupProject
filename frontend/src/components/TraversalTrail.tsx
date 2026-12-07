export function TraversalTrail({ path }: { path: string }) {
  return <path className="dlg-play-trail" d={path} pathLength={1} aria-hidden="true" />;
}
