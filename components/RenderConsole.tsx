export function RenderConsole(): JSX.Element {
  return (
    <div
      className="console"
      role="img"
      aria-label="Example render job showing composition Main at 1920 by 1080, 30 frames per second, 241 of 360 frames rendered with h264 output."
    >
      <div className="console-top" aria-hidden="true">
        <span>example_job</span>
        <span>Main / 1920 x 1080 / 30 fps</span>
      </div>
      <div className="console-body" aria-hidden="true">
        <div className="console-label">
          <span>Rendering frames</span>
          <span className="console-count">241 / 360</span>
        </div>
        <div className="meter">
          <div className="meter-fill" />
        </div>
        <dl className="console-metrics">
          <div>
            <dt>elapsed</dt>
            <dd>00:25</dd>
          </div>
          <div>
            <dt>speed</dt>
            <dd>9.4 fps</dd>
          </div>
          <div>
            <dt>eta</dt>
            <dd>00:12</dd>
          </div>
        </dl>
        <pre className="console-log">{`$ npx remotion render src/index.ts Main out/main.mp4
bundling src/index.ts
composition Main / 1920x1080
rendering 360 frames
frames 241/360
`}</pre>
      </div>
      <div className="console-foot" aria-hidden="true">
        <span>out/main.mp4</span>
        <span>h264 · 12.0 s</span>
      </div>
    </div>
  );
}
