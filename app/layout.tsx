import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") || "sensory-vocabulary-lab.zhangzidi86.chatgpt.site";
  const protocol = requestHeaders.get("x-forwarded-proto") || "https";
  const origin = `${protocol}://${host}`;
  const preview = `${origin}/og.png`;

  return {
    title: "词汇感官实验室",
    description: "让英文单词先被身体感受到，再被大脑记住。",
    icons: { icon: "/assets/favicon.svg", shortcut: "/assets/favicon.svg" },
    openGraph: {
      title: "词汇感官实验室",
      description: "先看见，再记住一个词。",
      url: origin,
      siteName: "词汇感官实验室",
      locale: "zh_CN",
      type: "website",
      images: [{ url: preview, width: 1792, height: 941, alt: "词汇感官实验室" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "词汇感官实验室",
      description: "先看见，再记住一个词。",
      images: [preview],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
