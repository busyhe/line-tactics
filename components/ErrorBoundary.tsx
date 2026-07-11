import { Component, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Catches render-time exceptions so a single bad state (e.g. a malformed
 * network message that slipped through validation) shows a recovery screen
 * instead of a blank white page.
 */
class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: unknown) {
    console.error('[ErrorBoundary] Caught render error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className='min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-6 p-6 text-center text-slate-200'>
          <h1 className='text-2xl font-black text-rose-400'>
            出错了 / Something went wrong
          </h1>
          <p className='text-sm text-slate-400 max-w-sm'>
            游戏遇到了意外错误。请刷新页面重试。
            <br />
            The game hit an unexpected error. Please reload to continue.
          </p>
          <button
            onClick={this.handleReload}
            className='px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl transition-colors'
          >
            刷新 / Reload
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
