import { describe, expect, it, vi } from "vitest";
import { api, ApiError, setSessionLostHandler } from "./api";
import { errorMessage, isConflict, isUncertain } from "./errors";
import { err, mockApi } from "@/test/utils";

describe("lib/api", () => {
  it("GET /me com 401 é só visitante (null), sem avisar sessão perdida", async () => {
    const lost = vi.fn();
    setSessionLostHandler(lost);
    mockApi({ "GET /me": err(401, "UNAUTHENTICATED") });
    expect(await api.me()).toBeNull();
    expect(lost).not.toHaveBeenCalled();
    setSessionLostHandler(null);
  });

  it("401 em outra rota é sessão perdida; no login, não", async () => {
    const lost = vi.fn();
    setSessionLostHandler(lost);
    mockApi({ "GET /staff/summary": err(401, "UNAUTHENTICATED"), "POST /auth/login": err(401, "INVALID_CREDENTIALS") });
    await expect(api.staffSummary()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(lost).toHaveBeenCalledTimes(1);
    await expect(api.login({ uid: "10000001", key: "k" })).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(lost).toHaveBeenCalledTimes(1);
    setSessionLostHandler(null);
  });

  it("erro traz código, campos, requestId e Retry-After; mensagem em português por código", async () => {
    mockApi({
      "POST /applications": {
        status: 429,
        body: { error: { code: "RATE_LIMITED", message: "x", requestId: "abc" } },
        headers: { "Retry-After": "120" },
      },
    });
    const e = await api.createApplication({} as never).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 429, code: "RATE_LIMITED", requestId: "abc", retryAfterSec: 120 });
    expect(errorMessage(e)).toBe("Muitas tentativas. Tente de novo em 2 minutos.");
    expect(errorMessage(new ApiError({ status: 429, code: "RATE_LIMITED", message: "", retryAfterSec: 30 }))).toBe(
      "Muitas tentativas. Tente de novo em 1 minuto.",
    );
  });

  it("recusas da API escrevem só uma linha genérica no console (sem código, sem dados); visitante em /me, nada", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    mockApi({
      "POST /applications": err(409, "UID_TAKEN", "Este UID já tem cadastro.", { requestId: "abc-123" }),
      "GET /me": err(401, "UNAUTHENTICATED"),
    });
    await expect(api.createApplication({} as never)).rejects.toBeInstanceOf(ApiError);
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0]?.[0]);
    expect(line).toMatch(/^\[7DS\] /);
    expect(line).not.toMatch(/UID|409|abc-123|applications/i);
    info.mockClear();
    expect(await api.me()).toBeNull();
    expect(info).not.toHaveBeenCalled();
  });

  it("falha de rede vira NETWORK (nada confirmado) e nunca escreve no console", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fail")));
    const e = await api.publicStatus().catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "NETWORK", status: 0 });
    expect(isUncertain(e)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("resposta que não é JSON não quebra: vira erro tratável", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>", { status: 502 })));
    const e = await api.publicStatus().catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "INTERNAL_ERROR", status: 502 });
  });

  it("STATE_CHANGED atualiza e fecha; CONFLICT mostra o motivo do servidor", () => {
    expect(isConflict(new ApiError({ status: 409, code: "STATE_CHANGED", message: "" }))).toBe(true);
    expect(
      isConflict(
        new ApiError({
          status: 409,
          code: "CONFLICT",
          message: "A divisão tem integrantes. Mova-os antes de removê-la.",
        }),
      ),
    ).toBe(false);
    expect(
      errorMessage(
        new ApiError({
          status: 409,
          code: "CONFLICT",
          message: "A divisão tem integrantes. Mova-os antes de removê-la.",
        }),
      ),
    ).toBe("A divisão tem integrantes. Mova-os antes de removê-la.");
    expect(errorMessage(new ApiError({ status: 409, code: "CAPACITY_EXCEEDED", message: "" }))).toBe(
      "A divisão não tem espaço para todos os selecionados. Ninguém foi movido.",
    );
  });
});
