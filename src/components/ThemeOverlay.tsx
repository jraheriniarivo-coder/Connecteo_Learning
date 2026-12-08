import React from 'react';
import type { PlatformThemeId } from '../lib/platformThemes';

interface ThemeOverlayProps {
  theme: PlatformThemeId;
  reducedMotion?: boolean;
}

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
          <circle cx="20" cy="6" r="2.5" fill="#d4af37" />
          <circle cx="15" cy="22" r="2" fill="#c0392b" />
          <circle cx="24" cy="24" r="2" fill="#d4af37" />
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
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="20" cy="20" r="3.5" fill="#ffe082" />
        </g>
        <circle cx="11" cy="12" r="1.5" fill="#4dd0e1" />
        <circle cx="30" cy="29" r="1.5" fill="#ff8a65" />
      </svg>
    );
  }

  if (theme === 'easter') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#f9f1fa" />
        <g className={animated ? 'theme-anim-float' : undefined}>
          <path
            d="M20 7c-5.5 0-9.5 7.2-9.5 14.2 0 5.5 4.1 10.3 9.5 10.3s9.5-4.8 9.5-10.3C29.5 14.2 25.5 7 20 7z"
            fill="#f7c8dc"
            stroke="#d875a2"
            strokeWidth="1.5"
          />
          <path d="M12 19c2.5-2 5.5 2 8 0s5.5-2 8 0" fill="none" stroke="#ffffff" strokeWidth="2.2" />
          <path d="M12 24h16" stroke="#7fc8a9" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      </svg>
    );
  }

  if (theme === 'madagascar') {
    return (
      <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
        <rect width="40" height="40" rx="12" fill="#f3f8f5" stroke="#dce7e2" strokeWidth="1" />
        <g className={animated ? 'theme-anim-sway' : undefined}>
          <rect x="6" y="9" width="9" height="22" rx="2" fill="#ffffff" stroke="#d5dfe2" strokeWidth="0.8" />
          <rect x="15" y="9" width="19" height="11" rx="1.5" fill="#c82829" />
          <rect x="15" y="20" width="19" height="11" rx="1.5" fill="#007e3a" />
          <path d="M10.5 15v10M7.5 19l3-3.5 3 3.5" stroke="#007e3a" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </g>
      </svg>
    );
  }

  // halloween
  return (
    <svg viewBox="0 0 40 40" className={dim} aria-hidden="true">
      <rect width="40" height="40" rx="12" fill="#23192d" />
      <g className={animated ? 'theme-anim-float' : undefined}>
        <path d="M20 8c0-2 2-3 4-3" stroke="#78a65a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <ellipse cx="20" cy="22" rx="11.5" ry="9.5" fill="#e67e22" />
        <ellipse cx="20" cy="22" rx="6.5" ry="9.5" fill="#f39c12" opacity="0.65" />
        <polygon points="14,19 16.5,16.5 18.5,19.5" fill="#23192d" />
        <polygon points="26,19 23.5,16.5 21.5,19.5" fill="#23192d" />
        <path d="M14 25c2 2.2 10 2.2 12 0" stroke="#23192d" strokeWidth="2" fill="none" strokeLinecap="round" />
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
        className="h-[3px] w-full flex pointer-events-none shrink-0"
      >
        <span className="w-1/3 bg-[#ffffff] border-b border-[#e5ecee]" />
        <span className="w-1/3 bg-[#c82829]" />
        <span className="w-1/3 bg-[#007e3a]" />
      </div>
    );
  }

  const barStyle =
    theme === 'noel'
      ? 'from-[#c0392b] via-[#0b8a77] to-[#d4af37]'
      : theme === 'nouvel_an'
      ? 'from-[#096475] via-[#d4a017] to-[#00afa9]'
      : theme === 'easter'
      ? 'from-[#e88db4] via-[#7fc8a9] to-[#f4c95d]'
      : 'from-[#e67e22] via-[#6c3483] to-[#f39c12]';

  return (
    <div
      aria-hidden="true"
      className={`h-[3px] w-full bg-gradient-to-r ${barStyle} pointer-events-none shrink-0`}
    />
  );
};

const FALL_SLOTS = [
  { left: '6%', delay: '0s', duration: '11s', size: 18 },
  { left: '16%', delay: '2.4s', duration: '13s', size: 14 },
  { left: '28%', delay: '1.1s', duration: '10.5s', size: 20 },
  { left: '42%', delay: '4.2s', duration: '14s', size: 15 },
  { left: '56%', delay: '0.7s', duration: '12s', size: 18 },
  { left: '70%', delay: '3.3s', duration: '11.5s', size: 16 },
  { left: '83%', delay: '1.8s', duration: '13.5s', size: 20 },
  { left: '93%', delay: '5.1s', duration: '12.5s', size: 14 },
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
          {/* Couronne / sapin décoratif coin haut droit */}
          <svg
            viewBox="0 0 180 140"
            className="hidden sm:block absolute top-16 right-4 w-36 h-28 opacity-75 theme-anim-sway"
          >
            <path
              d="M170 8 C135 28, 108 18, 86 44 C118 46, 145 58, 174 34 Z"
              fill="#0b8a77"
              opacity="0.72"
            />
            <path
              d="M168 38 C132 54, 108 54, 92 78 C124 78, 148 84, 176 62 Z"
              fill="#086f60"
              opacity="0.7"
            />
            <circle cx="144" cy="36" r="6" fill="#c0392b" />
            <circle cx="122" cy="54" r="5" fill="#d4af37" />
            <circle cx="155" cy="58" r="5.5" fill="#c0392b" />
            <path
              d="M104 20 L107 27 L114 27 L108.5 31.5 L110.5 38.5 L104 34 L97.5 38.5 L99.5 31.5 L94 27 L101 27 Z"
              fill="#d4af37"
              className="theme-anim-twinkle"
            />
          </svg>

          {/* Flocons de neige animés */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-8 theme-anim-fall"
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
                className="text-[#096475] opacity-45"
              >
                <path
                  d="M12 2v20M4.9 6l14.2 12M19.1 6L4.9 18M9 4l3 3 3-3M9 20l3-3 3 3"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </div>
          ))}

          {/* Petit bonhomme / sapin discret coin bas droite */}
          <svg
            viewBox="0 0 120 120"
            className="hidden md:block absolute bottom-3 right-5 w-24 h-24 opacity-65 theme-anim-float"
          >
            <polygon points="60,12 30,54 90,54" fill="#0b8a77" />
            <polygon points="60,34 22,82 98,82" fill="#086f60" />
            <rect x="52" y="82" width="16" height="20" rx="3" fill="#7c4a2d" />
            <circle cx="60" cy="12" r="5.5" fill="#d4af37" />
            <circle cx="48" cy="48" r="4" fill="#c0392b" />
            <circle cx="72" cy="64" r="4" fill="#d4af37" />
            <circle cx="44" cy="72" r="4" fill="#e7f7f5" />
          </svg>
        </>
      )}

      {theme === 'nouvel_an' && (
        <>
          {/* Éclats de feux d'artifice haut droite & bas gauche */}
          <svg
            viewBox="0 0 160 160"
            className="hidden sm:block absolute top-16 right-6 w-32 h-32 opacity-65 theme-anim-burst"
          >
            <g stroke="#d4a017" strokeWidth="2.4" strokeLinecap="round">
              <path d="M80 18v24M80 118v24M18 80h24M118 80h24M36 36l17 17M107 107l17 17M124 36l-17 17M53 107l-17 17" />
            </g>
            <circle cx="80" cy="80" r="6" fill="#096475" />
            <circle cx="80" cy="14" r="3.5" fill="#d4a017" />
            <circle cx="146" cy="80" r="3.5" fill="#00afa9" />
            <circle cx="32" cy="32" r="3" fill="#ffa900" />
          </svg>

          <svg
            viewBox="0 0 140 140"
            className="hidden md:block absolute bottom-6 right-8 w-24 h-24 opacity-55 theme-anim-twinkle"
          >
            <path
              d="M70 14 L77 52 L116 58 L77 65 L70 104 L63 65 L24 58 L63 52 Z"
              fill="#d4a017"
            />
            <circle cx="108" cy="28" r="5" fill="#00afa9" />
            <circle cx="30" cy="96" r="4" fill="#096475" />
          </svg>

          {/* Confettis dorés & turquoise */}
          {FALL_SLOTS.map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-8 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size} height={slot.size} viewBox="0 0 24 24" className="opacity-55">
                {idx % 2 === 0 ? (
                  <rect
                    x="7"
                    y="4"
                    width="8"
                    height="14"
                    rx="2"
                    fill="#d4a017"
                    transform="rotate(24 12 12)"
                  />
                ) : (
                  <polygon points="12,3 14.5,9.5 21,12 14.5,14.5 12,21 9.5,14.5 3,12 9.5,9.5" fill="#096475" />
                )}
              </svg>
            </div>
          ))}
        </>
      )}

      {theme === 'easter' && (
        <>
          {/* Guirlande printanière & fleurs */}
          <svg
            viewBox="0 0 180 120"
            className="hidden sm:block absolute top-16 right-4 w-36 h-24 opacity-75 theme-anim-sway"
          >
            <path
              d="M20 18 C75 46, 125 46, 174 14"
              stroke="#7fc8a9"
              strokeWidth="3"
              fill="none"
            />
            <circle cx="58" cy="34" r="10" fill="#f7c8dc" />
            <circle cx="58" cy="34" r="4" fill="#f4c95d" />
            <circle cx="106" cy="40" r="11" fill="#d9eef7" />
            <circle cx="106" cy="40" r="4.5" fill="#f4c95d" />
            <circle cx="148" cy="27" r="9" fill="#fde3a7" />
            <circle cx="148" cy="27" r="3.5" fill="#e88db4" />
          </svg>

          {/* Papillons et œufs pastel flottants */}
          {FALL_SLOTS.slice(0, 6).map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-8 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: `${12 + idx}s`,
              }}
            >
              <svg width={slot.size + 4} height={slot.size + 4} viewBox="0 0 28 28" className="opacity-60">
                {idx % 2 === 0 ? (
                  <path
                    d="M14 4c-4.5 0-7.5 5.5-7.5 11.2 0 4.2 3.3 8.2 7.5 8.2s7.5-4 7.5-8.2C21.5 9.5 18.5 4 14 4z"
                    fill={idx % 4 === 0 ? '#f7c8dc' : '#bae6d5'}
                    stroke="#d875a2"
                    strokeWidth="1.2"
                  />
                ) : (
                  <g fill="#e88db4">
                    <ellipse cx="9" cy="11" rx="5" ry="7" transform="rotate(-22 9 11)" />
                    <ellipse cx="19" cy="11" rx="5" ry="7" transform="rotate(22 19 11)" />
                    <circle cx="14" cy="14" r="2" fill="#7fc8a9" />
                  </g>
                )}
              </svg>
            </div>
          ))}

          <svg
            viewBox="0 0 130 110"
            className="hidden md:block absolute bottom-3 right-6 w-28 h-24 opacity-70 theme-anim-float"
          >
            <path
              d="M42 36c-7 0-12 10-12 21s5 16 12 16 12-6 12-16-5-21-12-21z"
              fill="#f7c8dc"
              stroke="#d875a2"
              strokeWidth="2"
            />
            <path d="M32 54h20" stroke="#ffffff" strokeWidth="3" />
            <path
              d="M84 42c-7 0-12 10-12 20s5 16 12 16 12-6 12-16-5-20-12-20z"
              fill="#bae6d5"
              stroke="#48a987"
              strokeWidth="2"
            />
            <path d="M74 60c3-3 7 3 10 0s7-3 10 0" stroke="#ffffff" strokeWidth="2.5" fill="none" />
          </svg>
        </>
      )}

      {theme === 'madagascar' && (
        <>
          {/* Ruban festif & Ravinala coin haut droit */}
          <svg
            viewBox="0 0 180 140"
            className="hidden sm:block absolute top-16 right-4 w-36 h-28 opacity-80 theme-anim-sway"
          >
            {/* Éventail Ravinala (Arbre du Voyageur) */}
            <g stroke="#007e3a" strokeWidth="2.4" fill="none" strokeLinecap="round">
              <path d="M126 112 V54" />
              <path d="M126 68 C105 56, 94 40, 88 22" />
              <path d="M126 64 C112 46, 108 32, 108 14" />
              <path d="M126 64 C140 46, 144 32, 144 14" />
              <path d="M126 68 C147 56, 158 40, 164 22" />
            </g>
            {/* Rubans tricolores */}
            <path d="M24 16 C64 36, 92 14, 130 28" stroke="#c82829" strokeWidth="5" fill="none" strokeLinecap="round" />
            <path d="M24 23 C64 43, 92 21, 130 35" stroke="#ffffff" strokeWidth="5" fill="none" strokeLinecap="round" />
            <path d="M24 30 C64 50, 92 28, 130 42" stroke="#007e3a" strokeWidth="5" fill="none" strokeLinecap="round" />
          </svg>

          {/* Lampions & confettis tricolores */}
          {FALL_SLOTS.slice(0, 7).map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-8 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size + 4} height={slot.size + 4} viewBox="0 0 24 24" className="opacity-55">
                {idx % 3 === 0 ? (
                  <rect x="6" y="4" width="12" height="15" rx="5" fill="#c82829" />
                ) : idx % 3 === 1 ? (
                  <rect x="6" y="4" width="12" height="15" rx="5" fill="#007e3a" />
                ) : (
                  <circle cx="12" cy="12" r="5" fill="#f7d774" stroke="#c82829" strokeWidth="1.5" />
                )}
              </svg>
            </div>
          ))}

          {/* Lampions 26 Juin coin bas droite */}
          <svg
            viewBox="0 0 130 110"
            className="hidden md:block absolute bottom-3 right-6 w-28 h-24 opacity-75 theme-anim-float"
          >
            <line x1="38" y1="6" x2="38" y2="28" stroke="#71818a" strokeWidth="1.5" />
            <ellipse cx="38" cy="52" rx="18" ry="24" fill="#c82829" />
            <path d="M22 52h32" stroke="#ffffff" strokeWidth="3" />
            <line x1="86" y1="14" x2="86" y2="34" stroke="#71818a" strokeWidth="1.5" />
            <ellipse cx="86" cy="58" rx="18" ry="24" fill="#007e3a" />
            <path d="M70 58h32" stroke="#ffffff" strokeWidth="3" />
          </svg>
        </>
      )}

      {theme === 'halloween' && (
        <>
          {/* Lune & chauve-souris haut droite */}
          <svg
            viewBox="0 0 170 130"
            className="hidden sm:block absolute top-16 right-5 w-36 h-28 opacity-75"
          >
            <path
              d="M134 18a23 23 0 1 0 18 37 18 18 0 1 1-18-37z"
              fill="#f4c95d"
              opacity="0.65"
            />
            <g className="theme-anim-sway" fill="#3a2352">
              <path d="M44 46 C52 34, 64 36, 68 44 C72 36, 84 34, 92 46 C82 46, 76 52, 68 56 C60 52, 54 46, 44 46 Z" />
              <path d="M98 76 C104 68, 112 70, 116 75 C120 70, 128 68, 134 76 C126 76, 122 80, 116 83 C110 80, 106 76, 98 76 Z" />
            </g>
          </svg>

          {/* Feuilles d'automne & chauves-souris légères */}
          {FALL_SLOTS.slice(0, 7).map((slot, idx) => (
            <div
              key={idx}
              className="absolute -top-8 theme-anim-fall"
              style={{
                left: slot.left,
                animationDelay: slot.delay,
                animationDuration: slot.duration,
              }}
            >
              <svg width={slot.size + 2} height={slot.size + 2} viewBox="0 0 24 24" className="opacity-50">
                {idx % 2 === 0 ? (
                  <path
                    d="M12 3 C16 7, 20 11, 18 17 C15 19, 13 19, 12 21 C11 19, 9 19, 6 17 C4 11, 8 7, 12 3 Z"
                    fill="#e67e22"
                  />
                ) : (
                  <path
                    d="M3 13 C7 8, 10 9, 12 12 C14 9, 17 8, 21 13 C17 13, 15 15, 12 17 C9 15, 7 13, 3 13 Z"
                    fill="#6c3483"
                  />
                )}
              </svg>
            </div>
          ))}

          {/* Citrouille Jack-o'-lantern animée bas droite */}
          <svg
            viewBox="0 0 120 110"
            className="hidden md:block absolute bottom-3 right-6 w-24 h-24 opacity-75 theme-anim-float"
          >
            <path d="M60 22 C60 12, 68 10, 74 12" stroke="#5d8c46" strokeWidth="5" fill="none" strokeLinecap="round" />
            <ellipse cx="60" cy="64" rx="40" ry="30" fill="#e67e22" />
            <ellipse cx="60" cy="64" rx="22" ry="30" fill="#f39c12" opacity="0.6" />
            <polygon points="40,56 48,47 54,57" fill="#2c1d3d" />
            <polygon points="80,56 72,47 66,57" fill="#2c1d3d" />
            <path
              d="M39 72 Q60 88 81 72"
              stroke="#2c1d3d"
              strokeWidth="4.5"
              fill="none"
              strokeLinecap="round"
            />
          </svg>
        </>
      )}
    </div>
  );
};
