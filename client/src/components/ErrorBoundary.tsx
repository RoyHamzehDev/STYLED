import { Component, type ErrorInfo, type ReactNode } from "react";

type ErrorBoundaryProps = {
  children: ReactNode;
  /** What to show instead of the crashed tree. `reset` re-renders the children (the retry button). */
  fallback: (props: { error: Error; reset: () => void }) => ReactNode;
  /** Label for the console log, e.g. "app" or "route /wardrobe" */
  name: string;
};

type ErrorBoundaryState = { error: Error | null };

/**
 * Catches errors thrown while React RENDERS its children (a bug, unexpected data), shows the
 * fallback instead of a blank white page, and logs the error with the component stack.
 *
 * It must be a class: React only offers getDerivedStateFromError / componentDidCatch to classes.
 * It does NOT catch errors in event handlers or in async code (promises, RTK Query requests):
 * those are handled where they happen (the base query, try/catch around unwrap()).
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  // Called during rendering: switch to the fallback on the next render
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  // Called after the fallback is shown: the place for side effects such as logging
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary: ${this.props.name}]`, error, info.componentStack);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) return this.props.fallback({ error: this.state.error, reset: this.reset });
    return this.props.children;
  }
}
