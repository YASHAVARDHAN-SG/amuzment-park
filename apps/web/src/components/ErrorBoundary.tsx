import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  title?: string;
  description?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Section render error:", error, info);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="cd-card error-boundary-card" role="alert">
          <h3>{this.props.title ?? "This section could not load right now."}</h3>
          <p>{this.props.description ?? "You can retry loading this section without losing your place."}</p>
          <button
            type="button"
            className="cd-button"
            onClick={() => this.setState({ hasError: false })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
