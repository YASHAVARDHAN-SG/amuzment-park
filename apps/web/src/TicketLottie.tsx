import Lottie from "lottie-react";
import ticketLoadingAnimation from "./ticket-loading.json";

interface TicketLottieProps {
  reducedMotion: boolean;
}

export default function TicketLottie({ reducedMotion }: TicketLottieProps) {
  return (
    <Lottie
      className="ticket-confirmation-animation"
      animationData={ticketLoadingAnimation}
      loop={false}
      autoplay={!reducedMotion}
      aria-hidden="true"
    />
  );
}
