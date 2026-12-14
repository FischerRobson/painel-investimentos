import { Component, type ErrorInfo, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel err" role="alert">
        Não consegui mostrar esta página ({this.state.error.message}).{" "}
        <button type="button" className="b-btn" onClick={() => location.reload()}>Recarregar</button>
      </div>
    );
  }
}
