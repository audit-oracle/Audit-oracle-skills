import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { ValuePropsStrip } from "@/components/ValuePropsStrip";
import { HowItWorks } from "@/components/HowItWorks";
import { Architecture } from "@/components/Architecture";
import { SkillsIndex } from "@/components/SkillsIndex";
import { LiveCounter } from "@/components/LiveCounter";
import { TryItLive } from "@/components/TryItLive";
import { Footer } from "@/components/Footer";

export default function Home() {
  return (
    <>
      <Header />
      <Hero />
      <ValuePropsStrip />
      <HowItWorks />
      <Architecture />
      <SkillsIndex />
      <TryItLive />
      <LiveCounter />
      <Footer />
    </>
  );
}
