/** Logo provisório em texto (Righteous) até a chegada dos SVGs oficiais. */
export function Logo({ tone = "light", size = "text-3xl" }: { tone?: "light" | "dark"; size?: string }) {
  return (
    <span className={`font-logo ${size} leading-none ${tone === "light" ? "text-white" : "text-teal"}`}>
      CIT<span className={tone === "light" ? "text-mint" : "text-teal-deep"}>food</span>
    </span>
  );
}
