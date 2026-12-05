import { TextHoverEffect } from "../ui/text-hover-effect/TextHoverEffect";

export default function ExploreFooter() {
  return (
    <footer
      id="contact"
      className="explore-footer"
      aria-labelledby="explore-footer-title"
      style={{ paddingBottom: "clamp(2rem, 4vw, 4rem)" }}
    >
      <TextHoverEffect />
    </footer>
  );
}