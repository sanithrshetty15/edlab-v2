import { Container } from "../components/common";
import { TextHoverEffect } from "../components/ui/text-hover-effect/TextHoverEffect";

export default function Footer() {
  return (
    <footer
      id="contact"
      className="overflow-hidden bg-edwins-dark"
      style={{ position: "relative" }}
    >
      <Container className="pb-9 pt-20 sm:pt-24 lg:pt-28">
        <TextHoverEffect />
      </Container>
    </footer>
  );
}