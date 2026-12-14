export const AVATAR_SHAPES = [
  "round",
  "flower",
  "star",
  "cloud",
  "heart",
  "shield",
  "hexagon",
  "sun",
  "triangle",
  "question",
  "exclaim",
  "plus",
  "hash",
] as const;

export const AVATAR_EXPRESSION_IDS = [
  "curious",
  "happy",
  "focused",
  "sleepy",
  "neutral",
  "surprised",
  "excited",
  "laughing",
  "angry",
  "sad",
  "scared",
  "suspicious",
  "confused",
  "proud",
  "shy",
  "unimpressed",
] as const;

export const AVATAR_MOTION_IDS = ["calm", "playful", "still"] as const;

export const AVATAR_COLORS = [
  "#a78bfa",
  "#60a5fa",
  "#fb927c",
  "#4ade80",
  "#fbbf24",
  "#f472b6",
  "#6d5efc",
  "#e44f67",
  "#168b75",
  "#cb7428",
  "#2f6dcc",
  "#e8483f",
  "#3ecf8e",
  "#e152b0",
] as const;

export const AVATAR_SHAPE_LABELS: Record<(typeof AVATAR_SHAPES)[number], string> = {
  round: "Orb",
  flower: "Flower",
  star: "Star",
  cloud: "Cloud",
  heart: "Heart",
  shield: "Shield",
  hexagon: "Hexagon",
  sun: "Sun",
  triangle: "Triangle",
  question: "Question",
  exclaim: "Exclaim",
  plus: "Plus",
  hash: "Hash",
};

export const AVATAR_EXPRESSIONS: Array<{
  id: (typeof AVATAR_EXPRESSION_IDS)[number];
  label: string;
}> = [
  { id: "curious", label: "Curious" },
  { id: "happy", label: "Happy" },
  { id: "focused", label: "Focused" },
  { id: "sleepy", label: "Sleepy" },
  { id: "neutral", label: "Neutral" },
  { id: "surprised", label: "Surprised" },
  { id: "excited", label: "Excited" },
  { id: "laughing", label: "Laughing" },
  { id: "angry", label: "Angry" },
  { id: "sad", label: "Sad" },
  { id: "scared", label: "Scared" },
  { id: "suspicious", label: "Suspicious" },
  { id: "confused", label: "Confused" },
  { id: "proud", label: "Proud" },
  { id: "shy", label: "Shy" },
  { id: "unimpressed", label: "Unimpressed" },
];

export const AVATAR_MOTIONS: Array<{
  id: (typeof AVATAR_MOTION_IDS)[number];
  label: string;
}> = [
  { id: "calm", label: "Calm" },
  { id: "playful", label: "Playful" },
  { id: "still", label: "Still" },
];

export type AvatarShape = (typeof AVATAR_SHAPES)[number];
export type AvatarExpression = (typeof AVATAR_EXPRESSION_IDS)[number];
export type AvatarMotion = (typeof AVATAR_MOTION_IDS)[number];

export type BlobAvatar = {
  version: 1;
  type: "blob";
  shape: AvatarShape;
  color: string;
  expression?: AvatarExpression;
  motion?: AvatarMotion;
};
