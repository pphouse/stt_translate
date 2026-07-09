export const metadata = {
  title: "STT 同時翻訳オーバーレイ",
  description:
    "PC音声をAzureで日本語認識し、Cerebrasで英訳。字幕をPicture-in-Pictureで最前面オーバーレイ表示。",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ja">
      <body
        style={{
          margin: 0,
          fontFamily:
            "system-ui, -apple-system, 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP', sans-serif",
          background: "#0b0d12",
          color: "#e7ecf3",
        }}
      >
        {children}
      </body>
    </html>
  );
}
