import { z } from "zod";

const idSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/, "ID 格式不正确");

const episodeSchema = z
  .string()
  .max(16)
  .regex(/^\d{1,4}(\.\d{1,2})?$/, "集数格式不正确")
  .nullable()
  .optional();

const fileNameSchema = z
  .string()
  .max(255)
  .nullable()
  .optional()
  .transform((value) => (value ? value : null));

const animeIdSchema = z.number().int().min(1).max(2_147_483_647);

const pageSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(200)
    .transform((value) => value.split(/[?#]/, 1)[0] || "/")
    .refine((value) => value.startsWith("/"), "path 必须以 / 开头"),
  animeId: animeIdSchema.nullable().optional(),
  episode: episodeSchema,
});

const playbackSchema = z
  .object({
    animeId: animeIdSchema,
    episode: episodeSchema,
    fileName: fileNameSchema,
    currentTime: z.number().min(0).max(43200).nullable().optional(),
    duration: z.number().min(0).max(43200).nullable().optional(),
    playing: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (
      data.currentTime != null &&
      data.duration != null &&
      data.currentTime > data.duration
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currentTime"],
        message: "currentTime 不能大于 duration",
      });
    }
  });

export const presenceHeartbeatBodySchema = z.object({
  sessionId: idSchema,
  deviceId: idSchema,
  page: pageSchema.optional(),
  playback: playbackSchema.nullable().optional(),
});

export const presenceLeaveBodySchema = z.object({
  sessionId: idSchema,
});

export const presenceUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(300).default(100),
});

export const presenceHistoryQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(168).default(24),
});
