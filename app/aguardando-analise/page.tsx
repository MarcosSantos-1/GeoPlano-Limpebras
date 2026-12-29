import { Barlow_Semi_Condensed } from "next/font/google";
import { FlipSacPage } from "@/components/FlipSacPage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Desenho de placa de trânsito e estreita: cabe mais texto por linha em telas 720p.
const barlow = Barlow_Semi_Condensed({ subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export default function AguardandoAnalisePage() {
  return (
    <div className={barlow.className}>
      <FlipSacPage mode="analysis" />
    </div>
  );
}
