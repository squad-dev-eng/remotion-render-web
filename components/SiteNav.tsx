import Link from 'next/link';

export function SiteNav(): JSX.Element {
  return (
    <header className="site-header">
      <div className="container nav">
        <Link href="/" className="wordmark">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <rect x="1.5" y="1.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" />
            <path d="M8 6.5v7l5.5-3.5z" fill="currentColor" />
          </svg>
          Remotion Render Station
        </Link>
        <nav className="nav-links" aria-label="Primary">
          <Link href="/#how">How it works</Link>
          <Link href="/docs">Docs</Link>
          <Link href="/render" className="btn btn-primary btn-small">
            Open renderer
          </Link>
        </nav>
      </div>
    </header>
  );
}
