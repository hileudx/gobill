// Dekorasi panel brand halaman login: pola grid murni CSS
// (pengganti aset SVG grid lama), tanpa file gambar.
const gridStyle = {
  backgroundImage:
    "linear-gradient(to right, rgb(255 255 255 / 0.07) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.07) 1px, transparent 1px)",
  backgroundSize: "54px 54px",
  maskImage:
    "radial-gradient(ellipse 90% 90% at 100% 0%, black 30%, transparent 75%)",
  WebkitMaskImage:
    "radial-gradient(ellipse 90% 90% at 100% 0%, black 30%, transparent 75%)",
} as const;

export default function LoginDecoration() {
  return (
    <>
      <div aria-hidden className="absolute inset-0 -z-1" style={gridStyle} />
      <div
        aria-hidden
        className="absolute inset-0 -z-1 rotate-180"
        style={gridStyle}
      />
    </>
  );
}
