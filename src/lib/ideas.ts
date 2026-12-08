import { z } from "zod";

/** AI travel ideas for one stop. Suggestions only: never used for any money calculation. */
export const ideasSchema = z.object({
  overview: z.string().min(1).max(400),
  places: z
    .array(z.object({ name: z.string().min(1).max(80), why: z.string().max(200), time: z.string().max(40).optional().default("") }))
    .min(1)
    .max(6),
  food: z
    .array(z.object({ name: z.string().min(1).max(80), why: z.string().max(200) }))
    .min(1)
    .max(6),
  tips: z.array(z.string().min(1).max(200)).max(4).default([]),
});

export type StopIdeas = z.infer<typeof ideasSchema>;

export interface IdeasResponse {
  ideas: StopIdeas;
  cached: boolean;
  model: string;
}

/** A plain travel-guide search link: the fallback that works even when the AI is unavailable. */
export function guideUrl(place: string) {
  return `https://en.wikivoyage.org/wiki/Special:Search?search=${encodeURIComponent(place)}`;
}
