import { Component, type ReactNode } from "react";
import { retryFailedChunks } from "./lazyChunk.ts";
import { Button } from "./ui/Button.tsx";
import { Notice } from "./ui/Notice.tsx";

/**
 * What shows when part of the app throws or its code can't load (#1211). Without these React
 * unmounts the whole page on an uncaught error: a blank screen with no way out but a reload.
 * The error still goes to the page's error reporting.
 */

type Props = { children?: ReactNode };
type State = { failed: boolean };

function report(error: unknown) {
  if (typeof reportError === "function") reportError(error);
}

/** Around a view loaded on demand (System charts, Build, Settings, 3D, the tracer): a one-line notice in its place, with Try again. */
export class ViewFallback extends Component<Props, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    report(error);
  }
  private retry = () => {
    retryFailedChunks();
    this.setState({ failed: false });
  };
  render() {
    if (!this.state.failed) return this.props.children ?? null;
    return (
      <Notice
        tone="warn"
        actions={
          <Button size="sm" onClick={this.retry}>
            Try again
          </Button>
        }
      >
        This part couldn't load.
      </Notice>
    );
  }
}

/** Around the whole app: the last line of defence. The project is in the address and in Recent, so a reload brings it back. */
export class AppFallback extends Component<Props, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    report(error);
  }
  render() {
    if (!this.state.failed) return this.props.children ?? null;
    return (
      <main className="app-fallback">
        <Notice
          tone="warn"
          actions={
            <Button variant="primary" onClick={() => location.reload()}>
              Reload
            </Button>
          }
        >
          Something went wrong. Your project is kept in Recent.
        </Notice>
      </main>
    );
  }
}
