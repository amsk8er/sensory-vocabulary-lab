export default function Home() {
  return (
    <main className="site-frame-shell">
      <iframe
        className="site-frame"
        src="/app.html"
        title="词汇感官实验室"
        allow="clipboard-read; clipboard-write"
      />
    </main>
  );
}
