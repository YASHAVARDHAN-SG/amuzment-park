export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`/api${path}`, { ...options, headers });
  const body = await response.text();
  let result: unknown = null;
  if (body) {
    try {
      result = JSON.parse(body) as unknown;
    } catch {
      throw new ApiError("The server returned an invalid response.", response.status);
    }
  }
  if (!response.ok) {
    const message = isErrorResponse(result) ? result.error : "The request could not be completed.";
    throw new ApiError(message, response.status);
  }
  return result as T;
}

function isErrorResponse(value: unknown): value is { error: string } {
  return typeof value === "object" && value !== null &&
    "error" in value && typeof value.error === "string";
}
