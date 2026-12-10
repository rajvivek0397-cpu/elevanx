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

/** Turns a Postgres/PostgREST error into a message safe to show an admin. */
export function toServiceError(error: PostgrestError, context: string): ServiceError {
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
      console.error(`[${context}]`, error);
      return new ServiceError(`Could not ${context}. Please try again.`, error.code);
  }
}
