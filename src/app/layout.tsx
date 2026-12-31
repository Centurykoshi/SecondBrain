import "./ink.css";
import "./menu-handwriting.css";
export const metadata = {
  title: "Second Brain",
  description: "A private canvas for images, notes and sketches.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
