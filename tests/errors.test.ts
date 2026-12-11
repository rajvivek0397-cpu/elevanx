import { describe, expect, it, vi } from "vitest";
import { isSchemaError, SCHEMA_OUTDATED_MESSAGE, toServiceError } from "@/lib/services/errors";

const pgError = (code: string, message = "boom") => ({ code, message, details: "", hint: "", name: "PostgrestError" }) as Parameters<typeof toServiceError>[0];

describe("database errors", () => {
  it("recognises a missing column or table as an out-of-date schema", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(isSchemaError(pgError("42703"))).toBe(true);
    expect(isSchemaError(pgError("PGRST205"))).toBe(true);
    expect(isSchemaError(pgError("23505"))).toBe(false);
    expect(toServiceError(pgError("42703", "column audit_jobs.audit_type does not exist"), "load audit jobs").message).toBe(SCHEMA_OUTDATED_MESSAGE);
    spy.mockRestore();
  });

  it("logs the real code and message instead of an empty object", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    toServiceError(pgError("XX000", "something odd"), "load audit jobs");
    expect(spy.mock.calls[0][0]).toBe("[load audit jobs] XX000: something odd");
    spy.mockRestore();
  });
});
