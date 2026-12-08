import { z } from "zod";
import { CATEGORIES, SPLIT_TYPES, TRAVEL_MODES } from "@/domain/types";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const place = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

export const displayNameSchema = z.string().trim().min(1, "Enter your name").max(40);

export const createTripSchema = z
  .object({
    name: z.string().trim().min(1, "Trip name is required").max(60),
    origin: place,
    destination: place,
    startDate: dateStr,
    endDate: dateStr,
    baseCurrency: z.string().length(3).toUpperCase(),
    timezone: z.string().min(1).max(60),
    displayName: displayNameSchema,
  })
  .refine((v) => v.endDate >= v.startDate, { message: "End date must be on or after the start date", path: ["endDate"] });

export const updateTripSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  startDate: dateStr.optional(),
  endDate: dateStr.optional(),
  baseCurrency: z.string().length(3).toUpperCase().optional(),
  status: z.enum(["active", "closed"]).optional(),
  budgetMinor: z.number().int().min(0).nullable().optional(),
});

export const joinSchema = z.object({ displayName: displayNameSchema });

export const addMemberSchema = z.object({
  displayName: displayNameSchema,
  joinedAt: z.number().int().optional(),
});

export const updateMemberSchema = z.object({
  displayName: displayNameSchema.optional(),
  role: z.enum(["admin", "member"]).optional(),
  joinedAt: z.number().int().optional(),
  leftAt: z.number().int().nullable().optional(),
  upiId: z.string().trim().max(60).nullable().optional(),
});

export const addStopSchema = place.extend({
  afterStopId: z.string().nullable(),
  arrivalAt: z.number().int().nullable().optional(),
  departureAt: z.number().int().nullable().optional(),
  notes: z.string().max(500).optional(),
});

export const updateStopSchema = z.object({
  baseVersion: z.number().int(),
  name: z.string().trim().min(1).max(80).optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  arrivalAt: z.number().int().nullable().optional(),
  departureAt: z.number().int().nullable().optional(),
  notes: z.string().max(500).optional(),
});

/** Place the stop right after `afterStopId` (null = first). A neighbour id keeps its meaning even if someone inserts a stop meanwhile. */
export const moveStopSchema = z.object({ afterStopId: z.string().min(1).nullable() });

export const updateLegSchema = z.object({
  baseVersion: z.number().int(),
  mode: z.enum(TRAVEL_MODES).optional(),
  notes: z.string().max(300).optional(),
});

const minorMap = z.record(z.string(), z.number().int().min(0));

export const expenseSchema = z.object({
  title: z.string().trim().min(1, "Add a title").max(80),
  amountMinor: z.number().int().positive("Amount must be greater than zero").max(1_000_000_000_00),
  category: z.enum(CATEGORIES),
  occurredAt: z.number().int(),
  paidBy: z.string().min(1),
  splitType: z.enum(SPLIT_TYPES),
  participants: z.array(z.string()).min(1, "Pick at least one person"),
  exactMinor: minorMap.optional(),
  shares: minorMap.optional(),
  percentBp: minorMap.optional(),
  isFixedCost: z.boolean().optional(),
  stopId: z.string().nullable().optional(),
});

/** A new expense carries a request id made once per draft, so a retried save can't add it twice. */
export const createExpenseSchema = expenseSchema.extend({ requestId: z.string().min(8, "Missing request id").max(100) });

export const updateExpenseSchema = expenseSchema.extend({ baseVersion: z.number().int() });

export const settlementSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  amountMinor: z.number().int().positive(),
  occurredAt: z.number().int().optional(),
  /** Same key = same payment: retries and concurrent saves of one suggestion record it once. */
  idempotencyKey: z.string().min(8, "Missing payment key").max(300),
});

export type CreateTripInput = z.infer<typeof createTripSchema>;
export type ExpenseInput = z.infer<typeof expenseSchema>;
