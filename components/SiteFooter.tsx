import Link from 'next/link';

export function SiteFooter(): JSX.Element {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <p>Remotion Render Station. Renders with the Remotion CLI on your own server.</p>
        <nav className="footer-links" aria-label="Footer">
          <Link href="/render">Renderer</Link>
          <Link href="/docs">Documentation</Link>
          <a href="https://www.remotion.dev/docs" rel="noreferrer">
            Remotion docs
          </a>
        </nav>
      </div>
    </footer>
  );
}
