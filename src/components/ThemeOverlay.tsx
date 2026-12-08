import React, { useEffect, useRef, useState } from 'react';
import type { PlatformThemeId } from '../lib/platformThemes';

interface ThemeOverlayProps {
  theme: PlatformThemeId;
  reducedMotion?: boolean;
}

export interface ViewportRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FloatingSpotResult {
  key: string;
  left: number;
  top: number;
  flipHorizontal: boolean;
}

function rectsIntersect(a: ViewportRect, b: ViewportRect): boolean {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

/**
 * Sélectionne une zone strictement vide (sans intersection avec les zones d'écriture
 * ou contrôles visibles) différente de la position précédente si plusieurs existent.
 */
export function findEmptySpotFromRects(
  obstacles: ViewportRect[],
  boxWidth: number,
  boxHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  previousKey: string | null = null,
  pickSeed = 0
): FloatingSpotResult | null {
  const minX = 16;
  const maxX = viewportWidth - boxWidth - 16;
  const minY = 78; // Sous la barre de navigation haute (70px + ruban)
  const maxY = viewportHeight - boxHeight - 20;

  if (maxX <= minX || maxY <= minY) return null;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const xFractions = [0.02, 0.2, 0.4, 0.62, 0.82, 0.98];
  const yFractions = [0.04, 0.25, 0.5, 0.74, 0.96];

  const candidates: Array<FloatingSpotResult & { rect: ViewportRect }> = [];
  const seenCoords = new Set<string>();

  for (let yi = 0; yi < yFractions.length; yi++) {
    for (let xi = 0; xi < xFractions.length; xi++) {
      const left = Math.round(minX + spanX * xFractions[xi]);
      const top = Math.round(minY + spanY * yFractions[yi]);
      const key = `${xi}_${yi}`;
      const coordKey = `${left}_${top}`;
      if (seenCoords.has(coordKey)) continue;
      seenCoords.add(coordKey);

      const candidateRect: ViewportRect = {
        left,
        top,
        right: left + boxWidth,
        bottom: top + boxHeight,
      };

      const hasCollision = obstacles.some((obs) => rectsIntersect(candidateRect, obs));
      if (!hasCollision) {
        candidates.push({
          key,
          left,
          top,
          flipHorizontal: left + boxWidth / 2 > viewportWidth * 0.55,
          rect: candidateRect,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  const nonRepeating =
    previousKey && candidates.length > 1
      ? candidates.filter((c) => c.key !== previousKey)
      : candidates;
  const pool = nonRepeating.length > 0 ? nonRepeating : candidates;
  const index = Math.abs(Math.floor(pickSeed)) % pool.length;
  const chosen = pool[index];
  return {
    key: chosen.key,
    left: chosen.left,
    top: chosen.top,
    flipHorizontal: chosen.flipHorizontal,
  };
}

function collectTextAndControlObstacles(): ViewportRect[] {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return [];
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const obstacles: ViewportRect[] = [];

  const isVisibleElement = (el: Element | null): boolean => {
    let curr: Element | null = el;
    while (curr && curr !== document.body) {
      if (curr.hasAttribute('data-theme-overlay')) return false;
      const style = window.getComputedStyle(curr);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity) === 0
      ) {
        return false;
      }
      curr = curr.parentElement;
    }
    return true;
  };

  // 1. Mesure précise de toutes les zones contenant de l'écriture (nœuds texte visibles)
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let textNode: Node | null = walker.nextNode();
  while (textNode) {
    const raw = textNode.nodeValue;
    if (raw && raw.trim().length > 0) {
      const parent = textNode.parentElement;
      if (parent && isVisibleElement(parent)) {
        const range = document.createRange();
        range.selectNodeContents(textNode);
        const rect = range.getBoundingClientRect();
        if (
          rect.width > 1 &&
          rect.height > 1 &&
          rect.right > 0 &&
          rect.left < vw &&
          rect.bottom > 0 &&
          rect.top < vh
        ) {
          obstacles.push({
            left: rect.left - 14,
            top: rect.top - 12,
            right: rect.right + 14,
            bottom: rect.bottom + 12,
          });
        }
      }
    }
    textNode = walker.nextNode();
  }

  // 2. Contrôles interactifs & visuels (boutons, champs, logos, graphiques, tableaux)
  const controls = document.body.querySelectorAll(
    'button, a, input, select, textarea, img, canvas, video, svg'
  );
  controls.forEach((el) => {
    if (el.closest('[data-theme-overlay]')) return;
    const rect = el.getBoundingClientRect();
    if (
      rect.width <= 1 ||
      rect.height <= 1 ||
      rect.right <= 0 ||
      rect.left >= vw ||
      rect.bottom <= 0 ||
      rect.top >= vh
    ) {
      return;
    }
    if (!isVisibleElement(el)) return;
    obstacles.push({
      left: rect.left - 10,
      top: rect.top - 10,
      right: rect.right + 10,
      bottom: rect.bottom + 10,
    });
  });

  return obstacles;
}

function scanEmptyViewportSpot(
  boxWidth: number,
  boxHeight: number,
  previousKey: string | null,
  seed: number
): FloatingSpotResult | null {
  if (typeof window === 'undefined') return null;
  const obstacles = collectTextAndControlObstacles();
  return findEmptySpotFromRects(
    obstacles,
    boxWidth,
    boxHeight,
    window.innerWidth,
    window.innerHeight,
    previousKey,
    seed
  );
}

export const NewYearGreetingBadge: React.FC = () => (
  <div className="relative w-[224px] sm:w-[252px] h-[112px] sm:h-[124px] flex items-center justify-center select-none">
    {/* Feux d'artifice animés entourant l'écrit */}
    <svg
      viewBox="0 0 60 60"
      className="absolute -top-1 -left-1 w-14 h-14 theme-anim-firework-ring"
    >
      <g stroke="#d4a017" strokeWidth="2.4" strokeLinecap="round">
        <path d="M30 8v11M30 41v11M8 30h11M41 30h11M14 14l8 8M38 38l8 8M46 14l-8 8M22 38l-8 8" />
      </g>
      <circle cx="30" cy="30" r="4" fill="#ffe082" />
      <circle cx="30" cy="8" r="2.5" fill="#ff6b6b" />
      <circle cx="52" cy="30" r="2.5" fill="#4dd0e1" />
    </svg>

    <svg
      viewBox="0 0 60 60"
      className="absolute -top-2 -right-1 w-14 h-14 theme-anim-firework-ring"
      style={{ animationDelay: '0.45s' }}
    >
      <g stroke="#00afa9" strokeWidth="2.4" strokeLinecap="round">
        <path d="M30 8v11M30 41v11M8 30h11M41 30h11M14 14l8 8M38 38l8 8M46 14l-8 8M22 38l-8 8" />
      </g>
      <circle cx="30" cy="30" r="4" fill="#4dd0e1" />
      <circle cx="14" cy="14" r="2.6" fill="#ffd15c" />
      <circle cx="46" cy="46" r="2.6" fill="#ff8a65" />
    </svg>

    <svg
      viewBox="0 0 60 60"
      className="absolute -bottom-2 left-1 w-12 h-12 theme-anim-firework-ring"
      style={{ animationDelay: '0.9s' }}
    >
      <g stroke="#ffa900" strokeWidth="2.3" strokeLinecap="round">
        <path d="M30 10v10M30 40v10M10 30h10M40 30h10M16 16l7 7M37 37l7 7M44 16l-7 7M23 37l-7 7" />
      </g>
      <circle cx="30" cy="30" r="3.5" fill="#fff3b0" />
    </svg>

    <svg
      viewBox="0 0 60 60"
      className="absolute -bottom-1 right-1 w-12 h-12 theme-anim-firework-ring"
      style={{ animationDelay: '1.25s' }}
    >
      <g stroke="#ff6b6b" strokeWidth="2.3" strokeLinecap="round">
        <path d="M30 10v10M30 40v10M10 30h10M40 30h10M16 16l7 7M37 37l7 7M44 16l-7 7M23 37l-7 7" />
      </g>
      <circle cx="30" cy="30" r="3.5" fill="#ffd15c" />
    </svg>

    {/* Étincelles scintillantes */}
    <span className="absolute top-2 left-1/2 w-2 h-2 rounded-full bg-[#ffd15c] theme-anim-twinkle" />
    <span
      className="absolute bottom-2 left-1/3 w-1.5 h-1.5 rounded-full bg-[#4dd0e1] theme-anim-twinkle"
      style={{ animationDelay: '0.6s' }}
    />

    {/* Encart principal lisible */}
    <div className="relative z-10 px-4 py-2.5 rounded-2xl border border-[#d4a017]/70 bg-gradient-to-br from-[#082430]/95 via-[#095363]/95 to-[#0b3342]/95 shadow-xl text-center">
      <div className="text-[11px] sm:text-xs font-bold tracking-wide text-[#fdf6dc] uppercase">
        Bonne année
      </div>
      <div className="text-xl sm:text-2xl font-extrabold leading-tight tracking-tight text-[#ffd15c] drop-shadow-sm tabular-nums">
        2027
      </div>
    </div>
  </div>
);

export const SantaGreetingBubble: React.FC<{ flipHorizontal?: boolean }> = ({
  flipHorizontal = false,
}) => (
  <div
    className={`relative w-[196px] sm:w-[216px] h-[106px] sm:h-[114px] flex items-end gap-1.5 select-none ${
      flipHorizontal ? 'flex-row-reverse' : 'flex-row'
    }`}
  >
    {/* Petit Père Noël qui fait coucou */}
    <svg
      viewBox="0 0 88 98"
      className="w-16 h-[74px] sm:w-[70px] sm:h-[82px] shrink-0 theme-anim-sway drop-shadow-md"
    >
      {/* Bottes */}
      <rect x="26" y="83" width="13" height="8" rx="3" fill="#172b36" />
      <rect x="47" y="83" width="13" height="8" rx="3" fill="#172b36" />
      {/* Manteau rouge & bordure blanche */}
      <path d="M22 48 C22 40, 64 40, 64 48 L67 82 L20 82 Z" fill="#d62828" />
      <rect x="20" y="77" width="47" height="7" rx="3.5" fill="#ffffff" />
      {/* Ceinture & boucle dorée */}
      <rect x="22" y="61" width="43" height="6" fill="#172b36" />
      <rect x="38" y="59.5" width="11" height="9" rx="2" fill="#d4af37" />
      <rect x="40.5" y="62" width="6" height="4" rx="1" fill="#172b36" />
      {/* Bras levé qui dit bonjour */}
      <path d="M58 50 L74 34" stroke="#d62828" strokeWidth="9" strokeLinecap="round" />
      <circle cx="75" cy="33" r="5" fill="#ffffff" />
      {/* Autre bras avec petit cadeau */}
      <path d="M26 52 L14 62" stroke="#d62828" strokeWidth="8.5" strokeLinecap="round" />
      <rect x="5" y="59" width="14" height="14" rx="2.5" fill="#0b8a77" />
      <line x1="12" y1="59" x2="12" y2="73" stroke="#d4af37" strokeWidth="2.5" />
      {/* Visage */}
      <circle cx="43" cy="30" r="13" fill="#ffd7ba" />
      {/* Yeux & joues */}
      <circle cx="38.5" cy="27.5" r="1.7" fill="#172b36" />
      <circle cx="47.5" cy="27.5" r="1.7" fill="#172b36" />
      <circle cx="35" cy="31" r="2.4" fill="#f58a8a" opacity="0.65" />
      <circle cx="51" cy="31" r="2.4" fill="#f58a8a" opacity="0.65" />
      {/* Barbe blanche touffue */}
      <path
        d="M29 31 C28 45, 36 53, 43 53 C50 53, 58 45, 57 31 C52 35, 34 35, 29 31 Z"
        fill="#ffffff"
      />
      <ellipse cx="43" cy="33" rx="7" ry="3.2" fill="#ffffff" />
      {/* Bonnet rouge & pompon */}
      <path d="M28 24 C30 8, 54 6, 62 18 L57 24 Z" fill="#d62828" />
      <rect x="27" y="21" width="32" height="6.5" rx="3.2" fill="#ffffff" />
      <circle cx="64" cy="18" r="4.5" fill="#ffffff" />
    </svg>

    {/* Bulle de conversation "Joyeux Noël" */}
    <div className="relative self-start mt-1 bg-white dark:bg-[#16272f] border-2 border-[#d62828] rounded-2xl px-3 py-2 shadow-lg theme-anim-bubble-pop">
      <div className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="text-[12px] sm:text-[13px] font-extrabold text-[#b81d24] dark:text-[#ffb4b8]">
          Joyeux Noël !
        </span>
        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-[#d4af37] shrink-0">
          <path
            d="M8 1l2 4.5 4.8.6-3.5 3.4.9 4.8L8 12l-4.2 2.3.9-4.8L1.2 6.1 6 5.5z"
            fill="currentColor"
          />
        </svg>
      </div>
      {/* Pointe de la bulle dirigée vers le Père Noël */}
      <span
        className={`absolute -bottom-2 w-3.5 h-3.5 bg-white dark:bg-[#16272f] border-b-2 border-[#d62828] rotate-45 ${
          flipHorizontal
            ? 'right-4 border-r-2'
            : 'left-4 border-r-2'
        }`}
      />
    </div>
  </div>
);

const EmptyZoneFloatingSpot: React.FC<{
  kind: 'noel' | 'nouvel_an';
  reducedMotion: boolean;
}> = ({ kind, reducedMotion }) => {
  const [spot, setSpot] = useState<FloatingSpotResult | null>(null);
  const [visible, setVisible] = useState(false);
  const lastKeyRef = useRef<string | null>(null);
  const seedRef = useRef<number>(Math.floor(Math.random() * 12));

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      setSpot(null);
      setVisible(false);
      return;
    }

    let cancelled = false;
    let showTimer = 0;
    let swapTimer = 0;
    let hideTimer = 0;
    let resizeTimer = 0;

    const getBoxSize = () => {
      const mobile = window.innerWidth < 640;
      if (kind === 'nouvel_an') {
        return mobile ? { w: 224, h: 112 } : { w: 252, h: 124 };
      }
      return mobile ? { w: 196, h: 106 } : { w: 216, h: 114 };
    };

    const runCycle = () => {
      if (cancelled) return;
      if (document.visibilityState === 'hidden') {
        swapTimer = window.setTimeout(runCycle, 2000);
        return;
      }

      const { w, h } = getBoxSize();
      seedRef.current += 1;
      const nextSpot = scanEmptyViewportSpot(w, h, lastKeyRef.current, seedRef.current);

      if (!nextSpot) {
        // Aucune zone sans écriture disponible à cet instant -> on reste discret et on réessaie plus tard
        setVisible(false);
        setSpot(null);
        swapTimer = window.setTimeout(runCycle, 2400);
        return;
      }

      lastKeyRef.current = nextSpot.key;
      setSpot(nextSpot);
      setVisible(false);

      showTimer = window.setTimeout(() => {
        if (!cancelled) setVisible(true);
      }, 60);

      hideTimer = window.setTimeout(() => {
        if (!cancelled) setVisible(false);
      }, 3900);

      swapTimer = window.setTimeout(runCycle, 4650);
    };

    const initialTimer = window.setTimeout(runCycle, 450);

    const handleRelocateOnLayoutChange = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (cancelled) return;
        const { w, h } = getBoxSize();
        const refreshed = scanEmptyViewportSpot(w, h, lastKeyRef.current, seedRef.current + 1);
        if (!refreshed) {
          setVisible(false);
          setSpot(null);
        } else {
          lastKeyRef.current = refreshed.key;
          setSpot(refreshed);
        }
      }, 280);
    };

    window.addEventListener('resize', handleRelocateOnLayoutChange);
    window.addEventListener('scroll', handleRelocateOnLayoutChange, { passive: true });

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearTimeout(showTimer);
      window.clearTimeout(hideTimer);
      window.clearTimeout(swapTimer);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleRelocateOnLayoutChange);
      window.removeEventListener('scroll', handleRelocateOnLayoutChange);
    };
  }, [kind, reducedMotion]);

  if (!spot) return null;

  return (
    <div
      className="fixed z-[26] pointer-events-none transition-[opacity,transform] duration-500 ease-out"
      style={{
        left: `${spot.left}px`,
        top: `${spot.top}px`,
        opacity: visible ? 1 : 0,
        transform: visible ? 'scale(1) translate3d(0,0,0)' : 'scale(0.84) translate3d(0,8px,0)',
      }}
    >
      {kind === 'nouvel_an' ? (
        <NewYearGreetingBadge />
      ) : (
        <SantaGreetingBubble flipHorizontal={spot.flipHorizontal} />
      )}
    </div>
  );
};

interface ThemeEmblemProps {
  theme: PlatformThemeId;
  size?: 'sm' | 'md';
  animated?: boolean;
}

export const ThemeAnimatedEmblem: React.FC<ThemeEmblemProps> = ({
  theme,
  size = 'sm',
  animated = true,
}) => {
  const dim = size === 'md' ? 'w-11 h-11' : 'w-6 h-6';

  if (theme === 'normal') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <circle cx="20" cy="20" r="15" fill="#e7f7f5" stroke="#00afa9" strokeWidth="2" />
        <circle cx="20" cy="20" r="7" fill="#00afa9" />
      </svg>
    );
  }

  if (theme === 'dark') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <circle cx="20" cy="20" r="16" fill="#0f1d24" stroke="#18c4bd" strokeWidth="1.5" />
        <path
          d="M24 11a9 9 0 1 0 5 15 8 8 0 1 1-5-15z"
          fill="#18c4bd"
          className={animated ? 'theme-anim-float' : undefined}
        />
        <circle
          cx="28"
          cy="13"
          r="1.6"
          fill="#d8f1ed"
          className={animated ? 'theme-anim-twinkle' : undefined}
        />
      </svg>
    );
  }

  if (theme === 'noel') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#e8f5f2" />
        <g className={animated ? 'theme-anim-sway' : undefined}>
          <polygon points="20,6 10,20 30,20" fill="#0b8a77" />
          <polygon points="20,13 8,28 32,28" fill="#086f60" />
          <rect x="17.5" y="28" width="5" height="6" rx="1" fill="#7c4a2d" />
          <circle cx="20" cy="6" r="2.6" fill="#d4af37" />
          <circle cx="15" cy="22" r="2.2" fill="#d62828" />
          <circle cx="24" cy="24" r="2.2" fill="#d4af37" />
        </g>
      </svg>
    );
  }

  if (theme === 'nouvel_an') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#0d2a38" />
        <g className={animated ? 'theme-anim-twinkle' : undefined}>
          <path
            d="M20 6v28M6 20h28M10 10l20 20M30 10L10 30"
            stroke="#d4a017"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="3.8" fill="#ffe082" />
        </g>
        <circle cx="11" cy="12" r="1.7" fill="#4dd0e1" />
        <circle cx="30" cy="29" r="1.7" fill="#ff8a65" />
      </svg>
    );
  }

  if (theme === 'easter') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#f9f1fa" />
        <g className={animated ? 'theme-anim-hop' : undefined}>
          <ellipse cx="16" cy="12" rx="2.5" ry="6.5" fill="#ffffff" stroke="#d875a2" strokeWidth="1.2" />
          <ellipse cx="24" cy="12" rx="2.5" ry="6.5" fill="#ffffff" stroke="#d875a2" strokeWidth="1.2" />
          <circle cx="20" cy="23" r="8" fill="#ffffff" stroke="#d875a2" strokeWidth="1.3" />
          <circle cx="17.5" cy="21.5" r="1.2" fill="#2c3e50" />
          <circle cx="22.5" cy="21.5" r="1.2" fill="#2c3e50" />
          <circle cx="20" cy="24" r="1.3" fill="#e88db4" />
        </g>
      </svg>
    );
  }

  if (theme === 'madagascar') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#f3f8f5" stroke="#d7e4de" strokeWidth="1" />
        <g className={animated ? 'theme-anim-wave' : undefined}>
          <rect x="6" y="9" width="9" height="22" rx="1.5" fill="#ffffff" stroke="#cbd5d9" strokeWidth="0.9" />
          <rect x="15" y="9" width="19" height="11" rx="1.2" fill="#fc3d32" />
          <rect x="15" y="20" width="19" height="11" rx="1.2" fill="#007e3a" />
        </g>
      </svg>
    );
  }

  // halloween
  return (
    <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#1f162b" />
      <g className={animated ? 'theme-anim-float' : undefined}>
        <path d="M20 8c0-2 2-3 4-3" stroke="#78a65a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <ellipse cx="20" cy="22" rx="11.5" ry="9.5" fill="#f37316" />
        <ellipse cx="20" cy="22" rx="6.5" ry="9.5" fill="#ffa940" opacity="0.6" />
        <polygon points="14,19 16.5,16.5 18.5,19.5" fill="#1f162b" />
        <polygon points="26,19 23.5,16.5 21.5,19.5" fill="#1f162b" />
        <path d="M14 25c2 2.2 10 2.2 12 0" stroke="#1f162b" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
};

export const ThemeTopRibbon: React.FC<{ theme: PlatformThemeId }> = ({ theme }) => {
  if (theme === 'normal' || theme === 'dark') return null;

  if (theme === 'madagascar') {
    return (
      <div
        aria-hidden="true"
        className="h-[5px] w-full flex pointer-events-none shrink-0"
      >
        <span className="w-1/3 bg-[#ffffff] border-b border-[#dfe7ea]" />
        <span className="w-1/3 bg-[#fc3d32]" />
        <span className="w-1/3 bg-[#007e3a]" />
      </div>
    );
  }

  const barStyle =
    theme === 'noel'
      ? 'from-[#d62828] via-[#0b8a77] to-[#d4af37]'
      : theme === 'nouvel_an'
      ? 'from-[#096475] via-[#d4a017] to-[#00afa9]'
      : theme === 'easter'
      ? 'from-[#e88db4] via-[#7fc8a9] to-[#f4c95d]'
      : 'from-[#f37316] via-[#5b2c83] to-[#ffa940]';

  return (
    <div
      aria-hidden="true"
      className={`h-[4px] w-full bg-gradient-to-r ${barStyle} pointer-events-none shrink-0`}
    />
  );
};

const FALL_SLOTS = [
  { left: '4%', delay: '0s', duration: '9.5s', size: 22 },
  { left: '11%', delay: '2.1s', duration: '11.5s', size: 18 },
  { left: '19%', delay: '0.8s', duration: '10.2s', size: 24 },
  { left: '27%', delay: '3.4s', duration: '12.5s', size: 19 },
  { left: '35%', delay: '1.5s', duration: '9.8s', size: 22 },
  { left: '44%', delay: '4.1s', duration: '11.8s', size: 20 },
  { left: '53%', delay: '0.4s', duration: '10.6s', size: 24 },
  { left: '61%', delay: '2.9s', duration: '12.2s', size: 18 },
  { left: '69%', delay: '1.2s', duration: '9.4s', size: 23 },
  { left: '77%', delay: '3.7s', duration: '11.2s', size: 20 },
  { left: '85%', delay: '0.9s', duration: '10.8s', size: 22 },
  { left: '93%', delay: '2.5s', duration: '11.9s', size: 19 },
];

export const ThemeOverlay: React.FC<ThemeOverlayProps> = ({
  theme,
  reducedMotion = false,
}) => {
  if (theme === 'normal') return null;

  if (theme === 'dark') {
    return (
      <div
        aria-hidden="true"
        data-theme-overlay="dark"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -top-32 -right-32 w-[460px] h-[460px] rounded-full opacity-25"
          style={{
            background:
              'radial-gradient(circle, rgba(24,196,189,0.22) 0%, rgba(12,22,27,0) 70%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-theme-overlay={theme}
      className={`pointer-events-none fixed inset-0 z-[25] overflow-hidden ${
        reducedMotion ? 'theme-reduced-motion' : ''
      }`}
    >
      {theme === 'noel' && (
        <>
          {/* Traîneau du Père Noël & Renne au nez rouge traversant le ciel */}
          <div className="fixed top-14 left-0 theme-anim-cruise-rtl">
            <svg viewBox="0 0 260 85" className="w-56 sm:w-64 h-20 drop-shadow-sm">
              {/* Renne à gauche (direction droite -> gauche) */}
              <g>
                {/* Bois */}
                <path d="M36 22 L28 10 M32 16 L24 16 M42 22 L48 11" stroke="#6d4327" strokeWidth="2.5" strokeLinecap="round" fill="none" />
                {/* Tête & corps */}
                <ellipse cx="44" cy="40" rx="16" ry="9" fill="#9c6238" />
                <circle cx="32" cy="30" r="8" fill="#9c6238" />
                {/* Nez rouge lumineux de Rodolphe */}
                <circle cx="23" cy="30" r="3.5" fill="#e63946" />
                {/* Pattes au galop */}
                <path d="M34 47 L26 62 M40 47 L38 62 M54 47 L62 60 M58 47 L68 58" stroke="#7c4a2d" strokeWidth="3" strokeLinecap="round" />
                {/* Écharpe rouge */}
                <path d="M36 35 L46 37" stroke="#d62828" strokeWidth="3.5" strokeLinecap="round" />
              </g>
              {/* Rênes dorées */}
              <path d="M58 39 Q92 48 118 40" stroke="#d4af37" strokeWidth="1.8" fill="none" strokeDasharray="3 2" />
              {/* Traîneau du Père Noël */}
              <g>
                {/* Patins dorés */}
                <path d="M108 66 Q104 58 116 62 L194 62 Q206 62 208 54" stroke="#d4af37" strokeWidth="3.5" fill="none" strokeLinecap="round" />
                <line x1="130" y1="54" x2="130" y2="62" stroke="#d4af37" strokeWidth="3" />
                <line x1="176" y1="54" x2="176" y2="62" stroke="#d4af37" strokeWidth="3" />
                {/* Coque rouge */}
                <path d="M116 38 L136 56 L194 56 L202 32 Q186 38 168 38 Z" fill="#d62828" stroke="#9e1b1b" strokeWidth="1.5" />
                {/* Cadeaux dans le traîneau */}
                <rect x="166" y="25" width="14" height="13" rx="2" fill="#0b8a77" />
                <line x1="173" y1="25" x2="173" y2="38" stroke="#d4af37" strokeWidth="2.5" />
                <rect x="181" y="22" width="12" height="14" rx="2" fill="#f4a261" />
                {/* Père Noël */}
                <circle cx="144" cy="30" r="9" fill="#d62828" />
                <circle cx="144" cy="21" r="6" fill="#ffd7ba" />
                <path d="M139 24 Q144 31 149 24" fill="#ffffff" />
                <path d="M138 18 L146 9 L151 18 Z" fill="#d62828" />
                <circle cx="147" cy="9" r="2.5" fill="#ffffff" />
              </g>
              {/* Traînée d'étoiles */}
              <circle cx="218" cy="40" r="3" fill="#d4af37" className="theme-anim-twinkle" />
              <circle cx="234" cy="34" r="2.2" fill="#0b8a77" />
              <circle cx="246" cy="44" r="2.5" fill="#d4af37" className="theme-anim-twinkle" />
            </svg>
          </div>

          {/* Lutin qui court en aller-retour en bas de l'écran */}
          <div className="fixed bottom-1 left-0 theme-anim-patrol">
            <svg viewBox="0 0 90 90" className="w-16 sm:w-20 h-16 sm:h-20 theme-anim-hop">
              {/* Chapeau pointu de lutin */}
              <path d="M36 22 L48 4 L56 22 Z" fill="#0b8a77" />
              <circle cx="48" cy="4" r="3" fill="#d4af37" />
              <rect x="33" y="20" width="24" height="5" rx="2.5" fill="#d62828" />
              {/* Tête */}
              <circle cx="45" cy="31" r="8.5" fill="#ffd7ba" />
              <circle cx="48" cy="30" r="1.4" fill="#172b36" />
              <path d="M44 34 Q48 37 51 34" stroke="#c0392b" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              {/* Tunique verte & ceinture */}
              <path d="M35 40 L55 40 L58 60 L32 60 Z" fill="#0b8a77" />
              <rect x="34" y="49" width="22" height="4" fill="#172b36" />
              <rect x="43" y="48.5" width="5" height="5" rx="1" fill="#d4af37" />
              {/* Cadeau porté par le lutin */}
              <rect x="52" y="38" width="16" height="15" rx="2" fill="#d62828" />
              <line x1="60" y1="38" x2="60" y2="53" stroke="#d4af37" strokeWidth="3" />
              <line x1="52" y1="45" x2="68" y2="45" stroke="#d4af37" strokeWidth="3" />
              {/* Jambes qui courent */}
              <path d="M38 60 L28 76 L34 78" stroke="#d62828" strokeWidth="4.5" strokeLinecap="round" fill="none" />
              <path d="M51 60 L62 73 L68 70" stroke="#086f60" strokeWidth="4.5" strokeLinecap="round" fill="none" />
            </svg>
          </div>

          {/* Deuxième lutin courant en sens opposé */}
          <div
            className="hidden sm:block fixed bottom-1 left-0 theme-anim-patrol-reverse"
            style={{ animationDelay: '3s' }}
          >
            <svg viewBox="0 0 80 80" className="w-14 h-14 theme-anim-hop" style={{ animationDelay: '0.3s' }}>
              <path d="M32 22 L42 6 L50 22 Z" fill="#d62828" />
              <circle cx="42" cy="6" r="2.8" fill="#ffffff" />
              <circle cx="41" cy="30" r="7.5" fill="#ffd7ba" />
              <circle cx="44" cy="29" r="1.3" fill="#172b36" />
              <path d="M33 38 L49 38 L52 55 L30 55 Z" fill="#d62828" />
              <rect x="32" y="45" width="18" height="3.5" fill="#172b36" />
              <path d="M36 55 L27 69" stroke="#0b8a77" strokeWidth="4" strokeLinecap="round" />
              <path d="M46 55 L56 67" stroke="#0b8a77" strokeWidth="4" strokeLinecap="round" />
            </svg>
          </div>

          {/* Couronne / houx décoratif coin haut droit */}
          <svg
            viewBox="0 0 180 140"
            className="hidden sm:block absolute top-16 right-4 w-36 h-28 opacity-90 theme-anim-sway"
          >
            <path d="M170 8 C135 28, 108 18, 86 44 C118 46, 145 58, 174 34 Z" fill="#0b8a77" />
            <path d="M168 38 C132 54, 108 54, 92 78 C124 78, 148 84, 176 62 Z" fill="#086f60" />
            <circle cx="144" cy="36" r="6.5" fill="#d62828" />
            <circle cx="122" cy="54" r="5.5" fill="#d4af37" />
            <circle cx="155" cy="58" r="6" fill="#d62828" />
            <path
              d="M104 20 L107 27 L114 27 L108.5 31.5 L110.5 38.5 L104 34 L97.5 38.5 L99.5 31.5 L94 27 L101 27 Z"
              fill="#d4af37"
              className="theme-anim-twinkle"
            />
          </svg>

          {/* 12 Flocons de neige bien visibles */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-10 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg
                width={slot.size}
                height={slot.size}
                viewBox="0 0 24 24"
                className={idx % 2 === 0 ? 'text-[#0b8a77] opacity-75' : 'text-[#2b8ca3] opacity-70'}
              >
                <path
                  d="M12 2v20M4.9 6l14.2 12M19.1 6L4.9 18M9 4l3 3 3-3M9 20l3-3 3 3"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </div>
          ))}

          {/* Petit Père Noël qui apparaît, dit "Joyeux Noël !" en bulle puis change de place vide */}
          <EmptyZoneFloatingSpot kind="noel" reducedMotion={reducedMotion} />

          {/* Grand sapin illuminé coin bas droite */}
          <svg
            viewBox="0 0 130 130"
            className="hidden md:block absolute bottom-2 right-5 w-28 h-28 opacity-90 theme-anim-float"
          >
            <polygon points="65,10 32,54 98,54" fill="#0b8a77" />
            <polygon points="65,34 24,84 106,84" fill="#086f60" />
            <polygon points="65,58 18,104 112,104" fill="#06594d" />
            <rect x="57" y="104" width="16" height="18" rx="3" fill="#7c4a2d" />
            <circle cx="65" cy="10" r="6" fill="#d4af37" className="theme-anim-twinkle" />
            <circle cx="52" cy="48" r="4.5" fill="#d62828" />
            <circle cx="78" cy="66" r="4.5" fill="#d4af37" className="theme-anim-twinkle" />
            <circle cx="44" cy="84" r="4.5" fill="#ffffff" />
            <circle cx="86" cy="92" r="4.5" fill="#d62828" />
          </svg>
        </>
      )}

      {theme === 'nouvel_an' && (
        <>
          {/* Fusée festive traversant le haut */}
          <div className="fixed top-14 left-0 theme-anim-cruise-rtl">
            <svg viewBox="0 0 180 65" className="w-40 h-14">
              <path d="M12 32 L46 20 L46 44 Z" fill="#d4a017" />
              <rect x="46" y="22" width="44" height="20" rx="4" fill="#096475" />
              <path d="M90 22 L106 14 L100 32 L106 50 L90 42 Z" fill="#d4a017" />
              <circle cx="66" cy="32" r="5" fill="#ffe082" />
              <path d="M112 32 L162 24 M114 36 L170 36 M112 28 L155 18" stroke="#d4a017" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="5 4" />
            </svg>
          </div>

          {/* Feux d'artifice éclatants */}
          <svg
            viewBox="0 0 160 160"
            className="hidden sm:block absolute top-16 right-6 w-36 h-36 opacity-85 theme-anim-burst"
          >
            <g stroke="#d4a017" strokeWidth="3" strokeLinecap="round">
              <path d="M80 14v28M80 118v28M14 80h28M118 80h28M32 32l20 20M108 108l20 20M128 32l-20 20M52 108l-20 20" />
            </g>
            <circle cx="80" cy="80" r="8" fill="#096475" />
            <circle cx="80" cy="12" r="4.5" fill="#d4a017" />
            <circle cx="148" cy="80" r="4.5" fill="#00afa9" />
            <circle cx="28" cy="28" r="4" fill="#ffa900" />
            <circle cx="132" cy="132" r="4" fill="#e63946" />
          </svg>

          <svg
            viewBox="0 0 140 140"
            className="hidden md:block absolute bottom-4 right-8 w-28 h-28 opacity-85 theme-anim-twinkle"
          >
            <path
              d="M70 10 L79 52 L122 58 L79 66 L70 110 L61 66 L18 58 L61 52 Z"
              fill="#d4a017"
            />
            <circle cx="112" cy="26" r="6" fill="#00afa9" />
            <circle cx="26" cy="100" r="5" fill="#096475" />
          </svg>

          {/* "Bonne année 2027" + feux d'artifice uniquement sur zones vides sans écriture */}
          <EmptyZoneFloatingSpot kind="nouvel_an" reducedMotion={reducedMotion} />

          {/* Confettis & rubans dorés denses */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-10 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size + 2} height={slot.size + 2} viewBox="0 0 24 24" className="opacity-85">
                {idx % 3 === 0 ? (
                  <rect
                    x="7"
                    y="3"
                    width="9"
                    height="16"
                    rx="2"
                    fill="#d4a017"
                    transform="rotate(24 12 12)"
                  />
                ) : idx % 3 === 1 ? (
                  <polygon points="12,2 15,9 22,12 15,15 12,22 9,15 2,12 9,9" fill="#096475" />
                ) : (
                  <circle cx="12" cy="12" r="6" fill="#00afa9" />
                )}
              </svg>
            </div>
          ))}
        </>
      )}

      {theme === 'easter' && (
        <>
          {/* Lapin de Pâques 1 faisant des allers-retours en bas de l'écran */}
          <div className="fixed bottom-1 left-0 theme-anim-patrol">
            <svg viewBox="0 0 96 90" className="w-16 sm:w-20 h-16 sm:h-20 theme-anim-hop">
              {/* Oreilles */}
              <ellipse cx="42" cy="18" rx="5.5" ry="15" fill="#ffffff" stroke="#d875a2" strokeWidth="2" />
              <ellipse cx="42" cy="18" rx="2.5" ry="10" fill="#f7c8dc" />
              <ellipse cx="55" cy="18" rx="5.5" ry="15" fill="#ffffff" stroke="#d875a2" strokeWidth="2" />
              <ellipse cx="55" cy="18" rx="2.5" ry="10" fill="#f7c8dc" />
              {/* Queue pompon */}
              <circle cx="24" cy="58" r="6" fill="#ffffff" stroke="#d875a2" strokeWidth="1.5" />
              {/* Corps & Tête */}
              <ellipse cx="44" cy="56" rx="16" ry="15" fill="#ffffff" stroke="#d875a2" strokeWidth="2" />
              <circle cx="50" cy="36" r="12" fill="#ffffff" stroke="#d875a2" strokeWidth="2" />
              <circle cx="55" cy="34" r="1.8" fill="#172b36" />
              <circle cx="60" cy="38" r="2" fill="#e88db4" />
              {/* Panier d'œufs colorés */}
              <path d="M58 50 L78 50 L75 64 L61 64 Z" fill="#d99b52" stroke="#9f6a29" strokeWidth="1.5" />
              <ellipse cx="65" cy="48" rx="4" ry="5.5" fill="#f7c8dc" />
              <ellipse cx="72" cy="48" rx="4" ry="5.5" fill="#7fc8a9" />
              {/* Pattes */}
              <ellipse cx="38" cy="72" rx="7" ry="4" fill="#ffffff" stroke="#d875a2" strokeWidth="1.8" />
              <ellipse cx="54" cy="72" rx="7" ry="4" fill="#ffffff" stroke="#d875a2" strokeWidth="1.8" />
            </svg>
          </div>

          {/* Lapin de Pâques 2 en aller-retour opposé */}
          <div
            className="hidden sm:block fixed bottom-1 left-0 theme-anim-patrol-reverse"
            style={{ animationDelay: '2.5s' }}
          >
            <svg viewBox="0 0 90 85" className="w-14 sm:w-16 h-14 sm:h-16 theme-anim-hop" style={{ animationDelay: '0.35s' }}>
              <ellipse cx="38" cy="17" rx="5" ry="14" fill="#f4d1a6" stroke="#b9834b" strokeWidth="2" />
              <ellipse cx="50" cy="17" rx="5" ry="14" fill="#f4d1a6" stroke="#b9834b" strokeWidth="2" />
              <circle cx="22" cy="55" r="5" fill="#ffffff" />
              <ellipse cx="42" cy="53" rx="14" ry="13" fill="#f4d1a6" stroke="#b9834b" strokeWidth="2" />
              <circle cx="47" cy="34" r="11" fill="#f4d1a6" stroke="#b9834b" strokeWidth="2" />
              <circle cx="52" cy="32" r="1.6" fill="#172b36" />
              <circle cx="56" cy="36" r="1.8" fill="#e88db4" />
              <ellipse cx="36" cy="68" rx="6" ry="3.5" fill="#f4d1a6" stroke="#b9834b" strokeWidth="1.6" />
              <ellipse cx="50" cy="68" rx="6" ry="3.5" fill="#f4d1a6" stroke="#b9834b" strokeWidth="1.6" />
            </svg>
          </div>

          {/* Guirlande printanière & fleurs */}
          <svg
            viewBox="0 0 180 120"
            className="hidden sm:block absolute top-16 right-4 w-40 h-28 opacity-90 theme-anim-sway"
          >
            <path d="M16 18 C75 48, 125 48, 174 14" stroke="#52b788" strokeWidth="3.5" fill="none" />
            <circle cx="58" cy="34" r="11" fill="#f7c8dc" />
            <circle cx="58" cy="34" r="4.5" fill="#f4c95d" />
            <circle cx="106" cy="40" r="12" fill="#bde0fe" />
            <circle cx="106" cy="40" r="5" fill="#f4c95d" />
            <circle cx="148" cy="27" r="10" fill="#fde3a7" />
            <circle cx="148" cy="27" r="4" fill="#e88db4" />
          </svg>

          {/* Œufs décorés et papillons bien visibles */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-10 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: `${10 + (idx % 4)}s`,
              }}
            >
              <svg width={slot.size + 6} height={slot.size + 6} viewBox="0 0 28 28" className="opacity-85">
                {idx % 2 === 0 ? (
                  <g>
                    <path
                      d="M14 4c-4.5 0-7.5 5.5-7.5 11.2 0 4.2 3.3 8.2 7.5 8.2s7.5-4 7.5-8.2C21.5 9.5 18.5 4 14 4z"
                      fill={idx % 4 === 0 ? '#f7c8dc' : '#a9e5cf'}
                      stroke="#d875a2"
                      strokeWidth="1.6"
                    />
                    <path d="M8 15h12" stroke="#ffffff" strokeWidth="2.2" />
                  </g>
                ) : (
                  <g fill="#e88db4">
                    <ellipse cx="9" cy="11" rx="5.5" ry="7.5" transform="rotate(-22 9 11)" />
                    <ellipse cx="19" cy="11" rx="5.5" ry="7.5" transform="rotate(22 19 11)" />
                    <circle cx="14" cy="14" r="2.4" fill="#52b788" />
                  </g>
                )}
              </svg>
            </div>
          ))}

          {/* Grands œufs décorés bas droite */}
          <svg
            viewBox="0 0 130 110"
            className="hidden md:block absolute bottom-2 right-6 w-28 h-24 opacity-90 theme-anim-float"
          >
            <path d="M42 32c-8 0-14 11-14 23s6 18 14 18 14-7 14-18-6-23-14-23z" fill="#f7c8dc" stroke="#d875a2" strokeWidth="2.4" />
            <path d="M30 53h24" stroke="#ffffff" strokeWidth="3.5" />
            <path d="M84 38c-8 0-14 11-14 22s6 18 14 18 14-7 14-18-6-22-14-22z" fill="#a9e5cf" stroke="#3c9d78" strokeWidth="2.4" />
            <path d="M72 58c3.5-3.5 8 3.5 12 0s8-3.5 12 0" stroke="#ffffff" strokeWidth="3" fill="none" />
          </svg>
        </>
      )}

      {theme === 'madagascar' && (
        <>
          {/* Grand Drapeau officiel de Madagascar flottant au vent (couleurs exactes de la PJ) */}
          <div className="absolute top-16 right-4 sm:right-8 theme-anim-float">
            <svg viewBox="0 0 190 135" className="w-36 sm:w-44 h-28 drop-shadow-md">
              {/* Mât */}
              <rect x="14" y="10" width="5" height="118" rx="2.5" fill="#d4a017" />
              <circle cx="16.5" cy="9" r="5" fill="#d4a017" />
              {/* Drapeau flottant : Blanc (gauche 1/3), Rouge #fc3d32 (haut droite 2/3), Vert #007e3a (bas droite 2/3) */}
              <g className="theme-anim-wave">
                <rect
                  x="19"
                  y="14"
                  width="50"
                  height="94"
                  fill="#ffffff"
                  stroke="#cfd8dc"
                  strokeWidth="1.2"
                />
                <rect x="69" y="14" width="106" height="47" fill="#fc3d32" />
                <rect x="69" y="61" width="106" height="47" fill="#007e3a" />
              </g>
            </svg>
          </div>

          {/* Parade de petits drapeaux & lampions en aller-retour en bas */}
          <div className="fixed bottom-1 left-0 theme-anim-patrol">
            <svg viewBox="0 0 110 75" className="w-24 h-16 theme-anim-hop">
              <rect x="14" y="10" width="3.5" height="58" rx="1.5" fill="#d4a017" />
              <rect x="17.5" y="12" width="22" height="42" fill="#ffffff" stroke="#cfd8dc" strokeWidth="1" />
              <rect x="39.5" y="12" width="46" height="21" fill="#fc3d32" />
              <rect x="39.5" y="33" width="46" height="21" fill="#007e3a" />
            </svg>
          </div>

          {/* Lampions & confettis aux couleurs exactes du drapeau */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-10 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size + 4} height={slot.size + 4} viewBox="0 0 24 24" className="opacity-85">
                {idx % 3 === 0 ? (
                  <rect x="5" y="3" width="14" height="17" rx="5" fill="#fc3d32" />
                ) : idx % 3 === 1 ? (
                  <rect x="5" y="3" width="14" height="17" rx="5" fill="#007e3a" />
                ) : (
                  <rect x="5" y="3" width="14" height="17" rx="5" fill="#ffffff" stroke="#fc3d32" strokeWidth="2" />
                )}
              </svg>
            </div>
          ))}

          {/* Ravinala + grands lampions 26 Jona bas droite */}
          <svg
            viewBox="0 0 150 120"
            className="hidden md:block absolute bottom-2 right-6 w-32 h-28 opacity-90 theme-anim-float"
          >
            <g stroke="#007e3a" strokeWidth="3" fill="none" strokeLinecap="round">
              <path d="M114 112 V54" />
              <path d="M114 68 C94 56, 84 40, 78 22" />
              <path d="M114 64 C100 46, 96 32, 96 14" />
              <path d="M114 64 C128 46, 132 32, 132 14" />
              <path d="M114 68 C134 56, 144 40, 148 22" />
            </g>
            <line x1="34" y1="8" x2="34" y2="30" stroke="#71818a" strokeWidth="1.8" />
            <ellipse cx="34" cy="56" rx="18" ry="25" fill="#fc3d32" />
            <path d="M17 56h34" stroke="#ffffff" strokeWidth="4" />
            <line x1="74" y1="14" x2="74" y2="36" stroke="#71818a" strokeWidth="1.8" />
            <ellipse cx="74" cy="62" rx="18" ry="25" fill="#007e3a" />
            <path d="M57 62h34" stroke="#ffffff" strokeWidth="4" />
          </svg>
        </>
      )}

      {theme === 'halloween' && (
        <>
          {/* Sorcière sur son balai volant traversant le ciel */}
          <div className="fixed top-14 left-0 theme-anim-cruise-rtl">
            <svg viewBox="0 0 210 95" className="w-48 sm:w-56 h-22 drop-shadow-md">
              {/* Manche du balai & brindilles */}
              <path d="M18 62 L152 48" stroke="#8d5524" strokeWidth="5" strokeLinecap="round" />
              <path d="M150 48 L192 36 L186 48 L196 58 L150 51 Z" fill="#d4a017" stroke="#8d5524" strokeWidth="1.5" />
              {/* Cape flottante violet foncé */}
              <path d="M98 34 Q138 38 156 56 Q128 58 98 52 Z" fill="#5b2c83" />
              {/* Corps & Robe sorcière */}
              <path d="M74 54 L94 30 L108 54 Z" fill="#1f162b" />
              {/* Tête & nez crochu */}
              <circle cx="92" cy="24" r="8.5" fill="#9bc57a" />
              <circle cx="88" cy="23" r="1.5" fill="#1f162b" />
              {/* Chapeau pointu de sorcière */}
              <path d="M76 20 L110 20 L95 4 Z" fill="#1f162b" />
              <rect x="83" y="16" width="18" height="3.5" fill="#f37316" />
              {/* Étincelles magiques derrière le balai */}
              <circle cx="200" cy="40" r="3.5" fill="#f37316" className="theme-anim-twinkle" />
              <circle cx="195" cy="54" r="2.8" fill="#9b5de5" className="theme-anim-twinkle" />
            </svg>
          </div>

          {/* Momie visible qui marche en aller-retour en bas de l'écran */}
          <div className="fixed bottom-1 left-0 theme-anim-patrol">
            <svg viewBox="0 0 90 95" className="w-16 sm:w-20 h-16 sm:h-20 theme-anim-walk">
              {/* Bras tendus de momie */}
              <path d="M52 44 L76 40" stroke="#e9e4d9" strokeWidth="8" strokeLinecap="round" />
              <path d="M52 50 L74 48" stroke="#cfc6b4" strokeWidth="2.5" />
              {/* Tête bandelettes */}
              <circle cx="44" cy="24" r="13" fill="#f2ede2" stroke="#9e9585" strokeWidth="2" />
              <path d="M32 20h24M33 27h22M35 14h18" stroke="#b8ae9c" strokeWidth="2.5" />
              {/* Yeux lumineux ambre */}
              <circle cx="48" cy="23" r="2.6" fill="#f37316" />
              <circle cx="40" cy="23" r="2.4" fill="#f37316" />
              {/* Torse en bandelettes */}
              <rect x="33" y="37" width="22" height="30" rx="6" fill="#f2ede2" stroke="#9e9585" strokeWidth="2" />
              <path d="M33 44h22M33 52h22M33 60h22" stroke="#b8ae9c" strokeWidth="2.5" />
              {/* Bandelette qui flotte */}
              <path d="M33 46 L18 52" stroke="#e9e4d9" strokeWidth="4" strokeLinecap="round" />
              {/* Jambes */}
              <path d="M39 67 L34 86" stroke="#e9e4d9" strokeWidth="7" strokeLinecap="round" />
              <path d="M50 67 L58 84" stroke="#dfd8c8" strokeWidth="7" strokeLinecap="round" />
            </svg>
          </div>

          {/* Fantôme joueur en aller-retour */}
          <div
            className="hidden sm:block fixed bottom-3 left-0 theme-anim-patrol-reverse"
            style={{ animationDelay: '3s' }}
          >
            <svg viewBox="0 0 80 80" className="w-14 h-14 theme-anim-float">
              <path
                d="M18 42 C18 20, 62 20, 62 42 L62 66 L52 58 L40 68 L28 58 L18 66 Z"
                fill="#ffffff"
                stroke="#5b2c83"
                strokeWidth="2.5"
              />
              <circle cx="33" cy="38" r="3" fill="#1f162b" />
              <circle cx="47" cy="38" r="3" fill="#1f162b" />
              <ellipse cx="40" cy="48" rx="4" ry="5" fill="#5b2c83" />
            </svg>
          </div>

          {/* Pleine lune & chauves-souris haut droite */}
          <svg
            viewBox="0 0 180 140"
            className="hidden sm:block absolute top-16 right-5 w-40 h-32 opacity-90"
          >
            <circle cx="132" cy="46" r="28" fill="#f6c453" opacity="0.85" />
            <circle cx="122" cy="38" r="5" fill="#e5a93b" opacity="0.55" />
            <circle cx="140" cy="54" r="7" fill="#e5a93b" opacity="0.45" />
            <g className="theme-anim-sway" fill="#2c1644">
              <path d="M28 46 C38 30, 52 34, 58 44 C64 34, 78 30, 88 46 C76 46, 68 54, 58 60 C48 54, 40 46, 28 46 Z" />
              <path d="M88 86 C96 74, 108 76, 112 83 C116 76, 128 74, 136 86 C126 86, 120 92, 112 96 C104 92, 98 86, 88 86 Z" />
            </g>
          </svg>

          {/* Chauves-souris & feuilles d'automne bien visibles */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-10 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size + 6} height={slot.size + 6} viewBox="0 0 24 24" className="opacity-85">
                {idx % 2 === 0 ? (
                  <path
                    d="M12 3 C16 7, 20 11, 18 17 C15 19, 13 19, 12 21 C11 19, 9 19, 6 17 C4 11, 8 7, 12 3 Z"
                    fill="#f37316"
                  />
                ) : (
                  <path
                    d="M2 13 C7 7, 10 9, 12 12 C14 9, 17 7, 22 13 C17 13, 15 16, 12 19 C9 16, 7 13, 2 13 Z"
                    fill="#3a1c5c"
                  />
                )}
              </svg>
            </div>
          ))}

          {/* Grande Citrouille Jack-o'-lantern animée bas droite */}
          <svg
            viewBox="0 0 130 120"
            className="hidden md:block absolute bottom-2 right-6 w-28 h-28 opacity-95 theme-anim-float"
          >
            <path d="M65 24 C65 12, 74 10, 80 12" stroke="#5d8c46" strokeWidth="6" fill="none" strokeLinecap="round" />
            <ellipse cx="65" cy="68" rx="44" ry="33" fill="#f37316" />
            <ellipse cx="65" cy="68" rx="24" ry="33" fill="#ffa940" opacity="0.65" />
            <polygon points="42,58 51,48 58,60" fill="#1f162b" />
            <polygon points="88,58 79,48 72,60" fill="#1f162b" />
            <path
              d="M41 76 Q65 94 89 76"
              stroke="#1f162b"
              strokeWidth="5.5"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </>
      )}
    </div>
  );
};
