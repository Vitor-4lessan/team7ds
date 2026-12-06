import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ATTEMPT_STATES, MEMBER_STATUSES } from "@shared/constants";
import { StatusBadge } from "./StatusBadge";

describe("StatusBadge", () => {
  it("mostra sempre o texto (nunca só cor) e um ícone decorativo", () => {
    const { container } = render(<StatusBadge axis="application" code="PENDING" />);
    expect(screen.getByText("Pendente")).toBeVisible();
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it('código desconhecido vira "Estado desconhecido" e o código cru nunca aparece', () => {
    render(<StatusBadge axis="member" code="ALIEN" />);
    expect(screen.getByText("Estado desconhecido")).toBeVisible();
    expect(screen.queryByText("ALIEN")).toBeNull();
  });

  it("todos os códigos conhecidos têm texto próprio em português", () => {
    for (const code of [...ATTEMPT_STATES]) {
      const { unmount } = render(<StatusBadge axis="attempt" code={code} />);
      expect(screen.queryByText("Estado desconhecido")).toBeNull();
      unmount();
    }
    for (const code of MEMBER_STATUSES) {
      const { unmount } = render(<StatusBadge axis="member" code={code} />);
      expect(screen.queryByText(code)).toBeNull();
      unmount();
    }
  });
});
