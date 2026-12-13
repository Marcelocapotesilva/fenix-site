'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CHAPTERS, captionAt, chapterIndexAt, fadeAt, type ChapterId } from './white-gallery/timeline';
import type { Tour } from './white-gallery/scene';

/**
 * Scroll tour of the FÊNIX White Gallery (conceptual study) on /portfolio/.
 * The 3D scene (three.js) loads only when the section approaches the viewport;
 * without WebGL the same chapters are shown as still renders.
 */

const ROOMS: [string, string][] = [
  ['01', 'White Gallery'], ['02', 'Distributor Lounge'], ['03', 'Retail Studio'], ['04', 'International Business'],
  ['05', 'Industry & Origins'], ['06', 'Academy & Buying Office'], ['07', 'Sensory Room'], ['08', 'Atlas Intelligence'],
  ['09', 'Culture & Experiences'], ['10', 'Investment Lounge'],
];

const CAPTIONS: Record<ChapterId, { eyebrow: string; title: ReactNode; body: ReactNode }> = {
  overview: {
    eyebrow: 'Portfolio · Espaço físico · Estudo conceitual',
    title: <>White <em>Gallery</em></>,
    body: 'O espaço físico do portfólio FÊNIX: um pavilhão branco de 28 × 39 m, com dez ambientes organizados em um único eixo. Role para entrar.',
  },
  plan: {
    eyebrow: 'Planta · 10 ambientes',
    title: <>Um eixo, <em>dez</em> ambientes</>,
    body: (
      <ol className="wg__rooms">
        {ROOMS.map(([n, name]) => <li key={n}><span>{n}</span> {name}</li>)}
      </ol>
    ),
  },
  approach: {
    eyebrow: 'Entrada principal',
    title: <>Tudo <em>branco</em></>,
    body: 'Paredes em cal mineral, piso em microcimento e luz indireta: o espaço recua para que os produtos apareçam.',
  },
  entrance: {
    eyebrow: '01 · White Gallery',
    title: <>O <em>hall</em></>,
    body: 'A Raw Materials Central Island no eixo da entrada. Ao redor, Accessories, Industry & Supply, Olfactory Library e Maison Cabinets.',
  },
  spine: {
    eyebrow: 'Galeria central',
    title: <>24 metros de <em>eixo</em></>,
    body: 'Oito salas abrem para a galeria por portas em arco. Ao fundo, o Investment Lounge com parede ripada.',
  },
  lounge: {
    eyebrow: '02 · Distributor Lounge',
    title: <>A sala do <em>distribuidor</em></>,
    body: 'Maison Display com seis nichos iluminados, mesa de consulta comercial para oito pessoas e o Market Intelligence Wall ao fundo.',
  },
  return: {
    eyebrow: '02 · Private Lounge',
    title: <>Conversa <em>reservada</em></>,
    body: 'Sofá, poltrona e mesa de centro junto à parede sul. Da mesa, a porta em arco leva de volta à galeria.',
  },
  finale: {
    eyebrow: 'Distributor Lounge · 12 × 6 m',
    title: <>Primeira <em>expansão</em></>,
    body: 'O Distributor Lounge é o primeiro ambiente com layout definido. Os demais seguem em projeto.',
  },
};

/** Still renders of each chapter: poster while the 3D loads, and the whole tour without WebGL. */
const STILL = (i: number) => `/images/white-gallery/wg-${String(i + 1).padStart(2, '0')}-${CHAPTERS[i].id}.webp`;

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

export function WhiteGalleryTour() {
  const secRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const capRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'fallback'>('idle');
  const [chapter, setChapter] = useState(0);

  useEffect(() => {
    const sec = secRef.current, stage = stageRef.current, canvas = canvasRef.current, fade = fadeRef.current;
    if (!sec || !stage || !canvas || !fade) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let tour: Tour | null = null;
    let alive = true, frame = 0, last = -1;
    let ro: ResizeObserver | null = null;

    const progress = () => {
      const r = sec.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(stage).top) || 0;
      const total = r.height - stage.offsetHeight;
      return total > 0 ? Math.min(1, Math.max(0, (top - r.top) / total)) : 0;
    };
    const update = () => {
      frame = 0;
      const p = progress();
      capRefs.current.forEach((el, i) => {
        if (!el) return;
        const o = captionAt(p, i);
        el.style.opacity = o.toFixed(3);
        el.style.transform = `translateY(${((1 - o) * 14).toFixed(1)}px)`;
        el.inert = o < 0.5;
      });
      const f = fadeAt(p);
      fade.style.opacity = f.alpha.toFixed(3);
      fade.style.background = f.color;
      sec.style.setProperty('--wg-p', p.toFixed(4));
      const ch = chapterIndexAt(p);
      if (ch !== last) { last = ch; setChapter(ch); }
      tour?.setProgress(p);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };

    const load = async () => {
      if (!webglAvailable()) { setStatus('fallback'); return; }
      setStatus('loading');
      try {
        const { createTour } = await import('./white-gallery/scene');
        if (!alive) return;
        const low = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4;
        tour = createTour(canvas, { quality: low ? 'low' : 'high', reducedMotion: reduced, onFirstFrame: () => { if (alive) setStatus('ready'); } });
        ro = new ResizeObserver(() => { tour?.resize(stage.clientWidth, stage.clientHeight); update(); });
        ro.observe(stage);
        tour.resize(stage.clientWidth, stage.clientHeight);
        update();
      } catch (err) {
        console.error('White Gallery 3D unavailable', err);
        tour?.dispose();
        tour = null;
        if (alive) setStatus('fallback');
      }
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); void load(); }
    }, { rootMargin: '600px 0px' });
    io.observe(sec);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
    return () => {
      alive = false;
      io.disconnect();
      ro?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
      tour?.dispose();
    };
  }, []);

  const goTo = (i: number) => {
    const sec = secRef.current, stage = stageRef.current;
    if (!sec || !stage) return;
    const top = parseFloat(getComputedStyle(stage).top) || 0;
    const total = sec.offsetHeight - stage.offsetHeight;
    const y = window.scrollY + sec.getBoundingClientRect().top - top + (CHAPTERS[i].from + 0.03) * total;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: i === 0 ? y - 0.03 * total : y, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <section ref={secRef} id="white-gallery" className="wg" data-status={status} aria-labelledby="wg-title">
      <div ref={stageRef} className="wg__stage">
        {status !== 'ready' && (
          <img className="wg__still" src={STILL(status === 'fallback' ? chapter : 0)} alt="" aria-hidden="true" decoding="async" />
        )}
        <canvas ref={canvasRef} className="wg__canvas" aria-hidden="true" />
        <div ref={fadeRef} className="wg__fade" aria-hidden="true" />
        <div className="wg__bar" aria-hidden="true" />
        <p className="wg__note">Render conceitual<span className="wg__more"> · dimensões em estudo</span></p>

        <div className="wg__caps">
          {CHAPTERS.map((c, i) => {
            const cap = CAPTIONS[c.id];
            return (
              <div key={c.id} ref={(el) => { capRefs.current[i] = el; }} className="wg__cap" style={i === 0 ? undefined : { opacity: 0 }}>
                <p className="eyebrow">{cap.eyebrow}</p>
                {i === 0 ? <h2 id="wg-title" className="h2">{cap.title}</h2> : <h3 className="h2">{cap.title}</h3>}
                <div className="wg__body">{cap.body}</div>
                {c.id === 'finale' && (
                  <div className="wg__cta">
                    <a href="#catalogo" className="link-arrow">Explorar o catálogo ↓</a>
                    <Link href="/contact/" className="link-arrow">Falar com a FÊNIX →</Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <nav className="wg__rail" aria-label="Capítulos da visita">
          <ol>
            {CHAPTERS.map((c, i) => (
              <li key={c.id}>
                <button type="button" aria-current={chapter === i ? 'step' : undefined} onClick={() => goTo(i)}>{c.rail}</button>
              </li>
            ))}
          </ol>
        </nav>
        <a href="#catalogo" className="wg__skip"><span className="wg__more">Pular para o </span>catálogo ↓</a>
        {status === 'loading' && <p className="wg__loading" role="status">Carregando a maquete 3D…</p>}
      </div>
    </section>
  );
}
