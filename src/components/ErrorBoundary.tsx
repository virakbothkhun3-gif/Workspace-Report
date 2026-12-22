import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { MoodyBlueFlowBackdrop } from './MoodyBlueFlowBackdrop';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Workspace ErrorBoundary caught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      let friendlyMessage = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          friendlyMessage = `${parsed.operationType || 'Operation'} failed on ${
            parsed.path || 'Firestore'
          }: ${parsed.error}`;
        }
      } catch {
        // Keep raw message if not JSON
      }

      return (
        <div className="relative min-h-screen overflow-hidden shell-navy-mesh flex items-center justify-center p-6">
          <MoodyBlueFlowBackdrop variant="auth" />
          <div className="relative z-10 max-w-lg w-full glass-surface-strong rounded-[20px] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-zinc-900 dark:text-[#e6f1fa]">
                  Workspace Sync Interrupted
                </h1>
                <p className="text-sm text-zinc-600 dark:text-[#9cbcd4] mt-1 break-words">{friendlyMessage}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-gradient-to-r from-[#4893C6] to-[#3478a8] rounded-full hover:brightness-105 shadow-sm transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload Workspace
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
