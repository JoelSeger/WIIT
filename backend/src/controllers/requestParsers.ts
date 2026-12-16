import { isValidIsoDate } from "../services/structureTabDataRules";
import { ValidationError } from "../services/errorService";

/** Small helpers for validating request bodies. Shared by the node controllers. */

export const isPositiveInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

/**
 * Body of PATCH /:id/publish, for nodes and structures: { isPublished: true | false }.
 * The caller says which state it wants, so the same request sent twice gives the same result.
 */
export function parsePublishBody(body: unknown): boolean {
  const wanted = (body as { isPublished?: unknown } | null | undefined)?.isPublished;
  if (typeof wanted !== "boolean") throw new ValidationError("isPublished must be true or false");
  return wanted;
}

export function optionalString(v: unknown, field: string, max: number): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw new ValidationError(`${field} must be a string`);
  const t = v.trim();
  if (t.length > max) throw new ValidationError(`${field} must be at most ${max} characters`);
  return t === "" ? null : t;
}

export function optionalDate(v: unknown, field: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !isValidIsoDate(v)) {
    throw new ValidationError(`${field} must be a date as YYYY-MM-DD`);
  }
  return v;
}
