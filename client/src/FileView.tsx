import type { Block } from './blocks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isCode, edgeDetail, routeTo, describe, type Project } from './analyze';
import MindMap, { type Branch } from './MindMap';
import { LANG, ROLE, plural } from './roles';

// El mapa de un archivo: quién lo usa (izquierda), qué usa (derecha), sus funciones y su código.
const AI = import.meta.env.VITE_AI === 'on';
type AiResult = { explicacion: string; flujo_ejecucion: string[]; resumen_archivo: string };
const MAX_CODE_LINES = 1500;

export default function FileView({ project, path, source, onOpen }: { project: Project; path: string; source: string; onOpen: (p: string) => void }) {
  const f = project.byPath.get(path)!;
  const [line, setLine] = useState<number | null>(null);
  const [blocks,setBlocks] = useState<Block[]|null>(null);
  const [reading,setReading] = useState<'idle'|'loading'|'invalid'>('idle');
  const [active,setActive] = useState(0);
  const [mode,setMode] = useState<'functions'|'blocks'>('functions');
  const block = mode==='blocks' ? blocks?.[active] : undefined;
  const [ai, setAi] = useState<{ state: 'idle' | 'loading' | 'error'; data?: AiResult; error?: string }>({ state: 'idle' });
  const code = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (line === null || !code.current) return;
    const row = code.current.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (row) code.current.scrollTo({ top: row.offsetTop - 60 });
  }, [line]);

  const route = useMemo(() => routeTo(path,project), [path,project]);
  const branches = useMemo(() => {
    function connections(paths:string[], incoming:boolean): Branch[] {
      return paths.map(p => {
        const other = project.byPath.get(p)!;
        const [from,to] = incoming ? [other,f] : [f,other];
        const names = from.uses[to.path] ?? [];
        const links = from.defs.flatMap(d => d.calls
          .filter(c => c.startsWith(to.name + ' · '))
          .map(c => d.name + ' → ' + c.slice(to.name.length + 3)));
        const detail = edgeDetail(from,to);
        const evidence = links.length ? links : [detail];
        const extra = names.filter(n => !evidence.some(text=>text.includes(n)));
        if (extra.length) evidence.push('Importa ' + extra.join(', '));
        return { id: (incoming?'in:':'out:') + p, label:other.name,
          sub: incoming ? 'Usa este archivo' : 'Dependencia',
          color: ROLE[other.role].color, leaves:evidence.map(text => ({text})), onClick: () => onOpen(p) };
      });
    }
    const left = connections(f.importedBy,true);
    const right = connections(f.imports,false);
    if (f.external.length) right.push({ id: 'pkg', label: 'Paquetes', sub: plural(f.external.length, 'externo', 'externos'), color: '#8c93a6', leaves: f.external.slice(0, 5).map(t => ({ text: t })) });
    return { list: [...left, ...right], split: left.length };
  }, [f, project, onOpen]);

  const lines = useMemo(() => source.replace(/\r\n?/g, '\n').split('\n'), [source]);
  const codeOffset = lines.length<=MAX_CODE_LINES?0:Math.max(0,Math.min(lines.length-MAX_CODE_LINES,(line??1)-24));
  async function readBlocks(){
    setMode('blocks');
    if(!blocks){
      setReading('loading');
      try{
        const {explainBlocks}=await import('./blocks');
        const list=explainBlocks(source,f.lang,path);
        setBlocks(list);
        const index=Math.max(0,list.findIndex(b=>b.kind!=='if'));
        setActive(index);setLine(list[index]?.start??null);setReading('idle');
      }catch{setReading('invalid');}
    }else setLine(blocks[active]?.start??null);
    requestAnimationFrame(()=>document.getElementById('reading-mode')?.scrollIntoView({block:'start'}));
  }
  const defLines = useMemo(() => new Map(f.defs.map(d => [d.line, d])), [f]);

  async function explain() {
    setAi({ state: 'loading' });
    try {
      const res = await fetch('/api/file-map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, content: source.slice(0, 40_000), projectContext: `${project.name}: ${project.files.length} archivos. Lo usan: ${f.importedBy.join(', ') || 'nadie'}. Usa: ${f.imports.join(', ') || 'nada del proyecto'}.` }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No respondió la IA');
      setAi({ state: 'idle', data });
    } catch (e) { setAi({ state: 'error', error: e instanceof Error ? e.message : 'No respondió la IA' }); }
  }

  return <article className="fv">
    <header className="fv-head">
      <div>
        <p className="fv-path">{f.dir || 'raíz'} /</p>
        <h2>{f.name}</h2>
        <p className="fv-desc">{describe(f, project)}</p>
      </div>
      <ul className="fv-facts">
        <li style={{ ['--c' as string]: ROLE[f.role].color }}><i />{ROLE[f.role].label}</li>
        <li>{LANG[f.lang]}</li>
        <li>{plural(f.lines, 'línea', 'líneas')}</li>
        {isCode(f) && <li><button className="btn-ghost" onClick={readBlocks} disabled={reading==='loading'}>Explicar bloques</button></li>}
        {AI && <li><button className="btn-ghost" onClick={explain} disabled={ai.state === 'loading'}>{ai.state === 'loading' ? 'Explicando…' : 'Explicar con IA'}</button></li>}
      </ul>
    </header>
    {ai.data && <section className="fv-ai"><p>{ai.data.explicacion}</p><ol>{ai.data.flujo_ejecucion.map(s => <li key={s}>{s.replace(/^\d+\.\s*/, '')}</li>)}</ol><p className="fv-ai-sum">{ai.data.resumen_archivo}</p></section>}
    {ai.state === 'error' && <p className="fv-ai-error" role="alert">{ai.error}</p>}

    {route.length>1 && <nav className="source-route" aria-label="Ruta desde la entrada">
      <span>Ruta desde la entrada</span>
      {route.map((p,i)=><span key={p}>{i>0 && <i aria-hidden="true">→</i>}
        {p===path?<strong>{f.name}</strong>:<button onClick={()=>onOpen(p)} title={p}>{project.byPath.get(p)!.name}</button>}</span>)}
    </nav>}
    <MindMap title={f.name} meta={`${plural(f.defs.length, 'función', 'funciones')} · ${plural(f.lines, 'línea', 'líneas')}`} branches={branches.list} splitAt={branches.split} runKey={path}
      label={`Mapa de ${f.name}: lo usan ${f.importedBy.length} archivos y usa ${f.imports.length}`} emptyLeft={project.entries.includes(path) ? 'aquí arranca' : 'Sin referencias entrantes'} emptyRight="Sin dependencias detectadas" />

    {isCode(f) && <nav id="reading-mode" aria-label="Lectura de código">
      <button aria-pressed={mode==='functions'} onClick={()=>{setMode('functions');setLine(null);if(code.current)code.current.scrollTop=0}}>Funciones</button>
      <button aria-pressed={mode==='blocks'} onClick={readBlocks} disabled={reading==='loading'}>Bloques paso a paso</button>
    </nav>}
    <div className="fv-body">
      {mode==='blocks' ? <section className="fv-blocks" aria-label="Lectura paso a paso">
        <p className="fv-note">Análisis estático, sin ejecutar el código.{f.lang==='py'||f.lang==='gd'?' Se leen cabeceras de una línea y su sangría.':block?.kind.startsWith('.')?' Se asume un arreglo.':''}</p>
        {reading==='loading'&&<p role="status">Leyendo la estructura…</p>}
        {reading==='invalid'&&<p role="alert">No se pudo analizar este archivo. Revisa su sintaxis y extensión.</p>}
        {blocks?.length===0&&<p>No se detectaron ciclos, condiciones ni operaciones de colección compatibles.</p>}
        {block&&blocks&&<>
          <label>Bloque de código
            <select value={active} onChange={e=>{const i=Number(e.target.value);setActive(i);setLine(blocks[i].start)}}>
              {blocks.map((b,i)=><option key={i} value={i}>{b.kind} · L{b.start} · {b.title}</option>)}
            </select>
          </label>
          <div className="fv-step"><button disabled={!active} onClick={()=>{setActive(active-1);setLine(blocks[active-1].start)}}>Anterior</button>
            <span>{active+1} de {blocks.length}</span>
            <button disabled={active===blocks.length-1} onClick={()=>{setActive(active+1);setLine(blocks[active+1].start)}}>Siguiente</button>
          </div>
          <div aria-live="polite"><h3>{block.title}</h3>
          <ol>{block.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
          {block.example&&<p className="fv-example">{block.example}</p>}</div>
          <button className="fv-link" onClick={()=>{setLine(block.start);code.current?.scrollIntoView({block:'center'});code.current?.focus({preventScroll:true})}}>Ver {block.start===block.end?'línea '+block.start:'líneas '+block.start+' a '+block.end} →</button>
          {blocks.length===200&&<p>Se muestran hasta 200 bloques por archivo.</p>}
        </>}
      </section> :
      <section className="fv-defs" aria-label="Funciones">
        <h3>{f.defs.length ? 'Qué define' : 'No define funciones'}</h3>
        <ul>{f.defs.map(d => <li key={d.name + d.line}>
          <button className={line === d.line ? 'on' : ''} onClick={() => setLine(d.line)}>
            <span className="fv-def-name">{d.name}<small>{d.kind} · línea {d.line}</small></span>
            {d.calledFrom.length > 0 && <span className="fv-def-rel"><b>La llaman</b> {d.calledFrom.slice(0, 4).join(', ')}{d.calledFrom.length > 4 ? ` y ${d.calledFrom.length - 4} más` : ''}</span>}
            {d.calls.length > 0 && <span className="fv-def-rel"><b>Llama a</b> {d.calls.slice(0, 4).join(', ')}{d.calls.length > 4 ? ` y ${d.calls.length - 4} más` : ''}</span>}
          </button>
        </li>)}</ul>
      </section>}
      <section className="fv-code" aria-label={`Código de ${f.name}`}>
        <div className="fv-code-bar"><span>{f.path}</span>{lines.length > MAX_CODE_LINES && <span>L{codeOffset+1} – L{codeOffset+MAX_CODE_LINES}</span>}</div>
        <div className="fv-code-scroll" ref={code} tabIndex={0}>
          <pre>{lines.slice(codeOffset, codeOffset+MAX_CODE_LINES).map((l, i) => {
            const n = codeOffset + i + 1, d = defLines.get(n);
            return <div key={n} data-line={n} className={`${d ? 'is-def' : ''}${line === n || (block&&n>=block.start&&n<=block.end) ? ' is-on' : ''}`}><span className="ln">{n}</span><code>{l || ' '}</code></div>;
          })}</pre>
        </div>
      </section>
    </div>
  </article>;
}
