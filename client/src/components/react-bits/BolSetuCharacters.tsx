import React from 'react';

/**
 * Editorial sketchy comic-ink duo inspired by CSSS illustrations.
 * Drawn in mint-emerald and coral-pink tones with bold charcoal ink strokes on #FDFCF2.
 */
export const HeroDialogueIllustration: React.FC<{ className?: string }> = ({
  className = '',
}) => {
  return (
    <svg
      viewBox="0 0 420 150"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`w-full max-w-[400px] h-auto select-none ${className}`}
    >
      {/* Left soft blush backdrop rectangle (Image 1 aesthetic) */}
      <rect x="28" y="16" width="128" height="118" rx="26" fill="#FADADB" />

      {/* Coral circle accent behind left thought bubble */}
      <circle cx="144" cy="38" r="21" fill="#F26E73" />

      {/* Left Character (Mint Emerald sketchy comic speaker) */}
      {/* Shoulders / Coat */}
      <path
        d="M54 134 C56 108 68 98 92 98 C116 98 126 108 130 134"
        fill="#964D4A"
        stroke="#141418"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M84 100 L92 122 L100 100"
        fill="#FDFCF2"
        stroke="#141418"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Head & Hair silhouette */}
      <path
        d="M66 56 C62 34 80 22 104 28 C121 32 125 46 118 58 C122 68 118 86 104 94 C88 102 70 92 68 74 C63 72 61 62 66 56 Z"
        fill="#4CC3A5"
        stroke="#141418"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Hair tuft */}
      <path
        d="M78 29 C74 18 86 16 90 25"
        fill="#4CC3A5"
        stroke="#141418"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* Expressive eyes & talking mouth */}
      <circle cx="88" cy="59" r="2.4" fill="#141418" />
      <circle cx="104" cy="58" r="2.4" fill="#141418" />
      <path
        d="M84 51 L91 53 M101 51 L108 50"
        stroke="#141418"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M92 74 C98 73 105 75 103 81 C100 84 91 83 92 74 Z"
        fill="#141418"
      />
      {/* Gesturing hand */}
      <path
        d="M126 120 C134 108 142 96 135 90 C130 86 124 94 126 102 L117 110"
        fill="#4CC3A5"
        stroke="#141418"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Sketchy comic bridge & script exchange pills in center */}
      <path
        d="M156 44 Q188 26 216 42 Q242 56 268 42"
        stroke="#141418"
        strokeWidth="2.2"
        strokeDasharray="5 4"
        strokeLinecap="round"
      />
      <rect
        x="164"
        y="52"
        width="44"
        height="26"
        rx="13"
        fill="#FDFCF2"
        stroke="#0F766E"
        strokeWidth="2.2"
      />
      <text
        x="186"
        y="70"
        textAnchor="middle"
        fill="#0F766E"
        fontSize="13"
        fontWeight="700"
        fontFamily="Noto Sans Telugu, sans-serif"
      >
        తె
      </text>

      <path
        d="M214 65 L224 65 M220 61 L225 65 L220 69"
        stroke="#141418"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <rect
        x="230"
        y="52"
        width="44"
        height="26"
        rx="13"
        fill="#FDFCF2"
        stroke="#24298E"
        strokeWidth="2.2"
      />
      <text
        x="252"
        y="70"
        textAnchor="middle"
        fill="#24298E"
        fontSize="13"
        fontWeight="700"
        fontFamily="Noto Sans Devanagari, sans-serif"
      >
        हि
      </text>

      {/* Right soft mint backdrop (Image 3 energy) */}
      <rect x="276" y="18" width="118" height="116" rx="26" fill="#DAF2EA" />

      {/* Right Character (Coral Pink sketchy comic responder) */}
      {/* Shoulders */}
      <path
        d="M300 134 C304 106 318 96 338 96 C360 96 372 108 375 134"
        fill="#F47C7F"
        stroke="#141418"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Head & Messy Hair */}
      <path
        d="M312 52 C308 32 328 20 350 26 C366 30 374 44 366 60 C368 74 360 88 342 93 C325 97 312 84 312 66 Z"
        fill="#F47C7F"
        stroke="#141418"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Ponytail / Swish */}
      <path
        d="M365 44 C382 40 388 56 378 66"
        fill="#F47C7F"
        stroke="#141418"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* Listening eyes & friendly grin */}
      <circle cx="328" cy="58" r="2.4" fill="#141418" />
      <circle cx="344" cy="59" r="2.4" fill="#141418" />
      <path
        d="M324 51 L332 50 M340 50 L348 52"
        stroke="#141418"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M328 73 Q336 81 344 74"
        stroke="#141418"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Raised thumbs/listening wave hand */}
      <path
        d="M304 114 C294 104 288 92 296 86 C302 82 308 92 308 102"
        fill="#F47C7F"
        stroke="#141418"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
};

interface SpeakingWalkerProps {
  speaker: 'A' | 'B';
  recording: boolean;
  className?: string;
}

/**
 * Animated comic-ink person inside the Voice Bridge dock.
 * Stands calmly when idle; visibly walks/gestures and talks with soundwaves when recording is active.
 */
export const SpeakingWalkerCharacter: React.FC<SpeakingWalkerProps> = ({
  speaker,
  recording,
  className = '',
}) => {
  const fill = speaker === 'A' ? '#4CC3A5' : '#F47C7F';
  const badgeBg = speaker === 'A' ? '#E6F4F0' : '#FADADB';

  return (
    <div
      aria-hidden="true"
      className={`relative shrink-0 rounded-2xl border-[1.5px] border-ink flex items-center justify-center overflow-hidden select-none ${className}`}
      style={{ backgroundColor: badgeBg }}
    >
      <svg
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-14 h-14 sm:w-16 sm:h-16"
      >
        <g className={recording ? 'walker-bob' : ''}>
          {/* Ground line */}
          <path
            d="M14 73 L66 73"
            stroke="#141418"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.35"
          />

          {/* Legs — animate in striding walk when recording */}
          <path
            d="M33 52 L28 69"
            stroke="#141418"
            strokeWidth="2.8"
            strokeLinecap="round"
            className={recording ? 'walker-leg-left' : ''}
          />
          <path
            d="M41 52 L47 69"
            stroke="#141418"
            strokeWidth="2.8"
            strokeLinecap="round"
            className={recording ? 'walker-leg-right' : ''}
          />

          {/* Torso */}
          <rect
            x="27"
            y="34"
            width="20"
            height="20"
            rx="6"
            fill={fill}
            stroke="#141418"
            strokeWidth="2.6"
          />

          {/* Raised waving / speaking arm */}
          <path
            d="M47 40 L57 31"
            stroke="#141418"
            strokeWidth="2.6"
            strokeLinecap="round"
            className={recording ? 'walker-arm' : ''}
          />
          <path
            d="M27 40 L20 49"
            stroke="#141418"
            strokeWidth="2.6"
            strokeLinecap="round"
          />

          {/* Head */}
          <circle
            cx="37"
            cy="21"
            r="12"
            fill={fill}
            stroke="#141418"
            strokeWidth="2.6"
          />
          {/* Hair detail */}
          <path
            d="M28 13 C32 7 42 7 45 12"
            stroke="#141418"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* Eye */}
          <circle cx="41" cy="20" r="1.8" fill="#141418" />

          {/* Talking mouth */}
          {recording ? (
            <ellipse
              cx="42"
              cy="26"
              rx="3"
              ry="2.6"
              fill="#141418"
              className="talk-mouth"
            />
          ) : (
            <path
              d="M38 25 Q42 28 45 25"
              stroke="#141418"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}
        </g>

        {/* Active soundwaves while speaking */}
        {recording && (
          <g className="talk-wave">
            <path
              d="M55 17 Q60 21 55 25"
              stroke="#D13B3B"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <path
              d="M61 13 Q68 21 61 29"
              stroke="#D13B3B"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
};
