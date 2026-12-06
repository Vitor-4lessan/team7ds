// Validações do cadastro que NÃO dependem do roteiro (linhas 2 e 3 da tabela). Ficam num arquivo à parte, sem ordem
// obrigatória, para que uma falha aqui não faça o Playwright PULAR os outros 20 passos do roteiro (que rodam em sequência).
// Não cria contas (o 01-roteiro cadastra o Fundador, o Moderador e o Administrador logo depois).
import { clearThrottle, openRecruitment } from "../helpers/db";
import { fillApply, submitApply } from "../helpers/ui";
import { expect, test } from "../helpers/watch";

test.beforeAll(() => {
  openRecruitment(true);
  clearThrottle();
});

test("[#02] Cadastro inválido (UID de 7 dígitos, nick de 2 letras, senha só com letras): erros junto aos campos e nada é enviado", async ({
  page,
}) => {
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/applications")) posts++;
  });
  await page.goto("/recrutamento");
  await fillApply(page, {
    name: "Pessoa Teste",
    age: 20,
    nick: "ab",
    uid: "1234567",
    discord: { user: "teste.01", display: "Teste" },
    password: "abcdefgh",
  });
  await submitApply(page);
  await expect(page.locator("#f-uid-erro")).toBeVisible();
  await expect(page.locator("#f-nick-erro")).toBeVisible();
  await expect(page.locator("#f-password-erro")).toBeVisible();
  await expect(page).toHaveURL(/\/recrutamento$/);
  expect(posts, "nada é enviado ao servidor").toBe(0);
});

test("[#03] Cadastro sem nenhum contato: 'Preencha pelo menos um dos dois meios de contato.'", async ({ page }) => {
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/applications")) posts++;
  });
  await page.goto("/recrutamento");
  await fillApply(page, { name: "Pessoa Teste", age: 20, nick: "SemContato", uid: "10000099" });
  await submitApply(page);
  await expect(page.getByText("Preencha pelo menos um dos dois meios de contato.").first()).toBeVisible();
  expect(posts).toBe(0);
});
