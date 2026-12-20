import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from '../components/ErrorBoundary';

function ThrowingChild({ shouldThrow, message = 'Boom!' }) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <div>Recovered content</div>;
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('renders children when no error is thrown', () => {
    render(
      <ErrorBoundary>
        <div>Healthy child</div>
      </ErrorBoundary>,
    );

    expect(screen.getByText('Healthy child')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders fallback with role="alert" and both action buttons when a child throws', () => {
    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} message="Test crash" />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(screen.getByText('Oops, something went wrong')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return Home' })).toBeInTheDocument();
  });

  it('shows error details only in dev mode', () => {
    vi.stubEnv('DEV', true);

    const { unmount } = render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} message="Dev-only error detail" />
      </ErrorBoundary>,
    );

    expect(screen.getByText('Dev-only error detail')).toBeInTheDocument();
    unmount();

    vi.stubEnv('DEV', false);

    render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={true} message="Hidden in prod" />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Hidden in prod')).not.toBeInTheDocument();
  });

  it('clears error state and recovers when "Try Again" is clicked without reloading', () => {
    function Wrapper() {
      const [shouldThrow, setShouldThrow] = useState(true);
      return (
        <div>
          <button type="button" onClick={() => setShouldThrow(false)}>
            Fix Child
          </button>
          <ErrorBoundary>
            <ThrowingChild shouldThrow={shouldThrow} message="Transient failure" />
          </ErrorBoundary>
        </div>
      );
    }

    const originalHref = window.location.href;
    render(<Wrapper />);

    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fix Child' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Recovered content')).toBeInTheDocument();
    expect(window.location.href).toBe(originalHref);
  });
});
