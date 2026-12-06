import { Component, type ReactNode } from "react";
import ErrorPage, { isChunkError } from "@/pages/ErrorPage";

interface Props {
  children: ReactNode;
  /** Muda a cada navegação: sair da tela com erro limpa o erro. */
  resetKey: string;
}
interface State {
  error: unknown;
  failed: boolean;
}

/** Captura erros de renderização (inclusive falha ao baixar uma tela sob demanda) e mostra a tela de erro, em vez de página em branco. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown) {
    // Só o tipo do erro: a mensagem e a pilha podem ter dados da tela.
    console.error(JSON.stringify({ ui: "render-error", type: error instanceof Error ? error.name : "Error" }));
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ error: null, failed: false });
  }

  render() {
    if (this.state.failed) return <ErrorPage chunk={isChunkError(this.state.error)} />;
    return this.props.children;
  }
}
