export interface ErrorDetails {
  name: string;
  message: string;
  code?: string;
  causes?: ErrorDetails[];
}

export function getErrorDetails(error: unknown): ErrorDetails {
  if (error instanceof AggregateError) {
    const details: ErrorDetails = {
      name: error.name,
      message: error.message || "Multiple underlying operations failed.",
      causes: Array.from(error.errors, getErrorDetails)
    };
    const code = getErrorCode(error);
    if (code) details.code = code;
    return details;
  }

  if (error instanceof Error) {
    const details: ErrorDetails = {
      name: error.name || "Error",
      message: error.message || "No error message was provided."
    };
    const code = getErrorCode(error);
    if (code) details.code = code;
    return details;
  }

  return { name: typeof error, message: String(error) };
}

function getErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return undefined;
}
