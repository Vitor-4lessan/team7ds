import { ApiError } from "./http-error";

export function rateLimited(seconds: number): ApiError {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return new ApiError("RATE_LIMITED", {
    message: `Muitas tentativas. Tente de novo em ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
    headers: { "Retry-After": String(Math.max(1, seconds)) },
  });
}
