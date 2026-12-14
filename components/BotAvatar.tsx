import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { tintFor, type AvatarExpression, type BlobAvatar } from "@/bots";

const SIZES = {
  sm: "size-8 text-base",
  md: "size-10 text-xl",
  lg: "size-12 text-2xl",
} as const;

const PATHS = {
  round:
    "M50 8 C76 7 92 25 92 50 C92 76 76 91 50 92 C24 93 8 75 8 50 C8 25 24 9 50 8Z",
  flower:
    "M50 9 C61 -1 70 11 70 20 C82 15 91 24 86 36 C100 42 99 55 87 61 C92 74 82 83 70 79 C66 94 54 98 46 87 C35 98 23 91 25 79 C11 83 4 72 12 61 C0 53 3 41 15 36 C10 23 20 15 31 20 C33 8 42 3 50 9Z",
  star: "M50 5 Q56 5 60 19 L64 30 L77 22 Q88 16 85 30 L81 42 L94 48 Q102 53 90 60 L79 65 L82 80 Q83 91 72 85 L61 78 L54 92 Q49 101 43 91 L37 78 L23 85 Q13 89 17 77 L21 65 L8 59 Q-1 53 10 47 L21 42 L16 28 Q13 17 25 23 L37 30 L42 16 Q45 5 50 5Z",
  cloud:
    "M21 76 C3 75 2 50 19 44 C15 25 34 16 46 26 C56 9 80 16 81 34 C99 37 101 60 87 70 C84 81 70 83 62 79 C49 86 37 83 31 78 Z",
  heart:
    "M50 87 C44 83 9 62 9 38 C9 13 36 8 50 28 C64 8 91 13 91 38 C91 62 56 83 50 87Z",
  shield:
    "M50 8 Q68 17 85 18 Q89 19 89 26 L88 51 Q87 73 53 91 Q50 93 47 91 Q13 73 12 51 L11 26 Q11 19 15 18 Q32 17 50 8Z",
  hexagon:
    "M34 10 Q38 8 42 8 L58 8 Q62 8 66 10 L85 22 Q90 25 90 31 L90 69 Q90 75 85 78 L66 90 Q62 92 58 92 L42 92 Q38 92 34 90 L15 78 Q10 75 10 69 L10 31 Q10 25 15 22Z",
  sun: "M50 5 Q55 5 58 16 Q62 23 69 16 Q77 10 80 16 Q84 20 80 29 Q79 35 88 36 Q99 38 95 46 Q94 50 87 54 Q82 59 89 66 Q95 74 88 78 Q84 81 76 78 Q69 77 66 86 Q62 97 55 92 Q50 88 46 93 Q38 97 35 86 Q32 78 25 80 Q15 83 13 76 Q11 71 17 64 Q22 58 13 54 Q4 49 7 42 Q9 37 18 36 Q26 35 22 27 Q18 17 25 15 Q30 13 37 20 Q43 24 45 14 Q46 5 50 5Z",
  triangle:
    "M43 13 Q50 2 57 13 L91 76 Q97 88 83 89 L17 89 Q3 88 9 76Z",
  question:
    "M22 34 C22 14 38 4 54 4 C76 4 90 18 90 35 C90 52 74 56 68 64 C64 69 64 72 64 76 L40 76 C40 64 44 57 52 50 C60 43 66 41 66 35 C66 30 61 27 55 27 C46 27 46 33 46 36 Z M52 80 a8 8 0 1 0 .01 0Z",
  exclaim:
    "M36 10 Q50 0 64 10 Q68 13 67 19 L62 62 Q61 70 50 70 Q39 70 38 62 L33 19 Q32 13 36 10Z M50 76 a10 10 0 1 0 .01 0Z",
  plus: "M38 10 Q50 4 62 10 L62 38 L90 38 Q96 50 90 62 L62 62 L62 90 Q50 96 38 90 L38 62 L10 62 Q4 50 10 38 L38 38Z",
  hash: "M22 6 H42 V22 H58 V6 H78 V22 H94 V42 H78 V58 H94 V78 H78 V94 H58 V78 H42 V94 H22 V78 H6 V58 H22 V42 H6 V22 H22Z M42 42 V58 H58 V42Z",
} as const;

const EYES: Partial<
  Record<keyof typeof PATHS, readonly [readonly [number, number], readonly [number, number]]>
> = {
  question: [
    [44, 18],
    [60, 18],
  ],
  exclaim: [
    [43, 26],
    [57, 26],
  ],
  plus: [
    [42, 50],
    [58, 50],
  ],
  hash: [
    [32, 50],
    [68, 50],
  ],
};

function ExpressionEyes({
  expression,
  color,
}: {
  expression: AvatarExpression;
  color: string;
}) {
  switch (expression) {
    case "happy":
      return (
        <g fill="none" stroke={color} strokeLinecap="round" strokeWidth="6.5">
          <path d="M27 50Q36 39 45 50" />
          <path d="M55 50Q64 39 73 50" />
        </g>
      );
    case "laughing":
      return (
        <g fill="none" stroke={color} strokeLinecap="round" strokeWidth="6.5">
          <path d="M26 53Q36 40 46 53" />
          <path d="M54 53Q64 40 74 53" />
        </g>
      );
    case "focused":
      return (
        <g fill={color}>
          <path d="M26 40L46 44L45 52L27 50Z" />
          <path d="M54 44L74 40L73 50L55 52Z" />
        </g>
      );
    case "sleepy":
      return (
        <g fill="none" stroke={color} strokeLinecap="round" strokeWidth="5.5">
          <path d="M29 48H44" />
          <path d="M56 48H71" />
        </g>
      );
    case "neutral":
      return (
        <g fill={color}>
          <rect x="33" y="40" width="9" height="18" rx="4.5" />
          <rect x="58" y="40" width="9" height="18" rx="4.5" />
        </g>
      );
    case "surprised":
    case "scared":
      return (
        <g fill={color}>
          <circle cx="37" cy="49" r={expression === "scared" ? 9 : 7.5} />
          <circle cx="63" cy="49" r={expression === "scared" ? 9 : 7.5} />
        </g>
      );
    case "excited":
      return (
        <g fill={color}>
          <ellipse cx="36" cy="46" rx="7" ry="10" transform="rotate(-8 36 46)" />
          <ellipse cx="64" cy="46" rx="7" ry="10" transform="rotate(8 64 46)" />
        </g>
      );
    case "angry":
      return (
        <g fill={color}>
          <path d="M26 37L46 45L44 53L27 50Z" />
          <path d="M54 45L74 37L73 50L56 53Z" />
        </g>
      );
    case "sad":
      return (
        <g fill={color}>
          <path d="M27 46L45 38L44 50L28 53Z" />
          <path d="M55 38L73 46L72 53L56 50Z" />
        </g>
      );
    case "suspicious":
      return (
        <g fill={color}>
          <rect x="31" y="40" width="9" height="16" rx="4.5" />
          <rect x="56" y="46" width="14" height="6" rx="3" />
        </g>
      );
    case "confused":
      return (
        <g fill={color}>
          <rect x="31" y="38" width="9" height="19" rx="4.5" transform="rotate(-14 35.5 47)" />
          <rect x="55" y="45" width="14" height="8" rx="4" transform="rotate(12 62 49)" />
        </g>
      );
    case "proud":
      return (
        <g fill={color}>
          <ellipse cx="37" cy="43" rx="7" ry="4" transform="rotate(14 37 43)" />
          <ellipse cx="63" cy="43" rx="7" ry="4" transform="rotate(-14 63 43)" />
        </g>
      );
    case "shy":
      return (
        <g fill={color}>
          <ellipse cx="34" cy="53" rx="5" ry="7" />
          <ellipse cx="60" cy="53" rx="5" ry="7" />
        </g>
      );
    case "unimpressed":
      return (
        <g fill={color}>
          <rect x="28" y="46" width="14" height="5" rx="2.5" />
          <rect x="56" y="46" width="14" height="5" rx="2.5" />
        </g>
      );
    case "curious":
    default:
      return (
        <g fill={color}>
          <rect x="32" y="38" width="10" height="21" rx="5" transform="rotate(-12 37 48)" />
          <rect x="58" y="37" width="9.5" height="19" rx="4.75" transform="rotate(8 62.7 46.5)" />
        </g>
      );
  }
}

export function BotAvatar({
  botId,
  emoji,
  avatar,
  size = "md",
  className,
  animated = false,
  animateOnHover = false,
}: {
  botId: string;
  emoji: string;
  avatar?: BlobAvatar | null;
  size?: keyof typeof SIZES;
  className?: string;
  animated?: boolean;
  animateOnHover?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!animated || !element) return;
    let intersects = typeof IntersectionObserver === "undefined";
    const update = () =>
      setVisible(intersects && document.visibilityState !== "hidden");
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            intersects = !!entries[0]?.isIntersecting;
            update();
          });
    observer?.observe(element);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [animated, !!avatar]);

  if (avatar && PATHS[avatar.shape] && /^#[0-9a-fA-F]{6}$/.test(avatar.color)) {
    const rgb = [1, 3, 5].map((i) =>
      parseInt(avatar.color.slice(i, i + 2), 16),
    );
    const luminance = rgb.reduce((sum, v, i) => {
      const c = v / 255;
      return (
        sum +
        (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) *
          [0.2126, 0.7152, 0.0722][i]!
      );
    }, 0);
    const eyes = luminance > 0.18 ? "#17131f" : "#ffffff";
    const shouldAnimate = avatar.motion !== "still";
    const playful = avatar.motion === "playful";
    const specialShape = EYES[avatar.shape] !== undefined;

    return (
      <span
        ref={ref}
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center",
          SIZES[size],
          className,
        )}
      >
        {(animated || animateOnHover) && shouldAnimate && (
          <style>{`
            @keyframes bot-avatar-breathe { 0%,100% { transform: scale(1) } 50% { transform: scale(${playful ? "1.06, .94" : "1.035, .97"}) } }
            @keyframes bot-avatar-blink { 0%, 44%, 47%, 100% { transform: scaleY(1) } 45.5% { transform: scaleY(.08) } }
            @media (prefers-reduced-motion: no-preference) {
              .bot-avatar-motion { animation: bot-avatar-breathe ${playful ? "2.6s" : "4s"} ease-in-out infinite; transform-origin: center; }
              .bot-avatar-eyes { animation: bot-avatar-blink 6s ease-in-out infinite; transform-origin: 50px 50px; }
              .bot-avatar-paused, .bot-avatar-paused .bot-avatar-eyes { animation-play-state: paused; }
              .bot-rail-trigger:hover .bot-avatar-hover, .bot-rail-trigger:focus-visible .bot-avatar-hover { animation: bot-avatar-breathe ${playful ? "2.6s" : "4s"} ease-in-out infinite; transform-origin: center; }
              .bot-rail-trigger:hover .bot-avatar-hover-eyes, .bot-rail-trigger:focus-visible .bot-avatar-hover-eyes { animation: bot-avatar-blink 6s ease-in-out infinite; transform-origin: 50px 50px; }
            }
          `}</style>
        )}
        <svg
          className={
            shouldAnimate && animated
              ? cn("bot-avatar-motion", !visible && "bot-avatar-paused")
              : shouldAnimate && animateOnHover
                ? "bot-avatar-hover"
                : undefined
          }
          viewBox="0 0 100 100"
          width="100%"
          height="100%"
        >
          <path
            d={PATHS[avatar.shape]}
            fill={avatar.color}
            stroke="currentColor"
            strokeOpacity=".16"
            strokeWidth="2"
          />
          <g
            className={
              shouldAnimate && animated
                ? "bot-avatar-eyes"
                : shouldAnimate && animateOnHover
                  ? "bot-avatar-hover-eyes"
                  : undefined
            }
          >
            {!specialShape && avatar.expression ? (
              <ExpressionEyes expression={avatar.expression} color={eyes} />
            ) : (
              (EYES[avatar.shape] ?? [
                [40, 50],
                [60, 50],
              ]).map(([x, y]) => (
                <ellipse
                  key={x}
                  cx={x}
                  cy={y}
                  rx={avatar.shape === "hash" ? 3 : 4}
                  ry="6"
                  fill={eyes}
                />
              ))
            )}
          </g>
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg",
        SIZES[size],
        tintFor(botId),
        className,
      )}
    >
      {emoji}
    </span>
  );
}
