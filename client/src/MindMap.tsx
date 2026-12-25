import { useState } from 'react';

// Mapa mental: un nodo al centro, ramas a los lados y hojas con datos concretos.
// Lo usan el resumen del proyecto y el mapa de cada archivo.
export type Leaf = { text: string; detail?: string; onClick?: () => void };
export type Branch = { id: string; label: string; sub: string; color: string; leaves: Leaf[]; onClick?: () => void };
type Props = {
  title: string; meta: string; branches: Branch[]; label: string; runKey: string;
  emptyLeft?: string; emptyRight?: string; splitAt?: number;
};

// Balance by leaf count, except when a file separates incoming and outgoing imports.
function splitBranches(branches: Branch[], splitAt?: number) {
  if (splitAt !== undefined) return [branches.slice(0, splitAt), branches.slice(splitAt)];
  const groups: Branch[][] = [[], []];
  const height = [0, 0];
  for (const branch of branches) {
    const side = height[0] <= height[1] ? 0 : 1;
    groups[side].push(branch);
    height[side] += 2 + Math.min(4, branch.leaves.length);
  }
  return groups;
}

export default function MindMap({ title, meta, branches, label, runKey, emptyLeft, emptyRight, splitAt }: Props) {
  const [expanded, setExpanded] = useState<string[]>([]);
  return <div className="mm" key={runKey} role="group" aria-label={label}>
    <div className="mm-root"><strong>{title}</strong>{meta}</div>
    {splitBranches(branches, splitAt).map((list, side) => {
      const empty = side === 0 ? emptyLeft : emptyRight;
      if (!list.length && !empty) return null;
      return <ul className={side === 0 ? 'mm-left' : 'mm-right'} key={side}>
        {!list.length && <li className="mm-empty">{empty}</li>}
        {list.map(branch => {
          const more = branch.leaves.length > 4;
          const open = expanded.includes(branch.id);
          const visible = more && !open ? branch.leaves.slice(0, 3) : branch.leaves;
          const heading = <><strong>{branch.label}</strong><small>{branch.sub}</small></>;
          return <li key={branch.id} style={{ ['--branch' as string]: branch.color }}>
            {branch.onClick
              ? <button className="mm-name" onClick={branch.onClick}>{heading}</button>
              : <span className="mm-name">{heading}</span>}
            {visible.map((leaf, i) => leaf.onClick
              ? <button key={i} className="mm-leaf" onClick={leaf.onClick}><span>{leaf.text}{leaf.detail && <small>{leaf.detail}</small>}</span></button>
              : <span key={i} className="mm-leaf">{leaf.text}</span>)}
            {more && <button className="mm-more" aria-expanded={open}
              onClick={() => setExpanded(ids => open ? ids.filter(id => id !== branch.id) : [...ids, branch.id])}>
              {open ? 'Mostrar menos' : `Ver ${branch.leaves.length - 3} más`}
            </button>}
          </li>;
        })}
      </ul>;
    })}
  </div>;
}
