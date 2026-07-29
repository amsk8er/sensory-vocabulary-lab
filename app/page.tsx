import Script from "next/script";

export default function Home() {
  return (
    <>
      <div className="paper-noise" aria-hidden="true" />
      <div id="app" aria-live="polite">
        <div className="boot-screen">
          <div className="boot-mark" aria-hidden="true">
            感
          </div>
          <p>正在铺开画纸…</p>
        </div>
      </div>
      <noscript>这个实验室需要开启 JavaScript。</noscript>
      <Script src="/app.js" strategy="afterInteractive" />
    </>
  );
}
