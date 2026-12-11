import type { PostgrestError } from "@supabase/supabase-js";

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

/** Errors that mean a migration has not been applied to the database yet. */
const SCHEMA_ERROR_CODES = new Set(["42703", "42P01", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"]);
export const isSchemaError = (error: Pick<PostgrestError, "code"> | null | undefined) => !!error && SCHEMA_ERROR_CODES.has(error.code);

export const SCHEMA_OUTDATED_MESSAGE = "The database needs an update. Run the newest SQL files from supabase/migrations in the Supabase SQL editor.";

/** Turns a Postgres/PostgREST error into a message safe to show an admin. */
export function toServiceError(error: PostgrestError, context: string): ServiceError {
  if (isSchemaError(error)) {
    console.error(`[${context}] database schema is out of date: ${error.code} ${error.message}`);
    return new ServiceError(SCHEMA_OUTDATED_MESSAGE, error.code);
  }
  switch (error.code) {
    case "23505":
      if (error.message.includes("products_brand_sku_unique"))
        return new ServiceError("This SKU already exists for this brand.", error.code);
      if (error.message.includes("brands_org_name_unique"))
        return new ServiceError("A brand with this name already exists.", error.code);
      return new ServiceError("This record already exists.", error.code);
    case "23514":
      if (error.message.includes("products_price_within_mrp"))
        return new ServiceError("Selling price cannot be more than MRP.", error.code);
      return new ServiceError("Some values are outside the allowed range.", error.code);
    case "23503":
      return new ServiceError("The linked brand was not found in your organization.", error.code);
    case "42501":
      return new ServiceError("You don't have permission to do this.", error.code);
    case "PGRST116":
      return new ServiceError("Record not found.", error.code);
    default:
      // PostgrestError's fields don't survive console serialisation, so log them explicitly.
      console.error(`[${context}] ${error.code ?? "unknown"}: ${error.message}`, { details: error.details, hint: error.hint });
      return new ServiceError(`Could not ${context}. Please try again.`, error.code);
  }
}
