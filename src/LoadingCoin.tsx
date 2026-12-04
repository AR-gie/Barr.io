import type { AnimationEvent } from "react"

import barrioSigil from "../Barrio.svg"

export type LoadingCoinPhase = "intro" | "active" | "outro"

type LoadingCoinProps = {
  size?: "inline" | "screen"

  phase?: LoadingCoinPhase

  onPhaseEnd?: (phase: LoadingCoinPhase) => void
}

export default function LoadingCoin({
  size = "inline",

  phase = "active",

  onPhaseEnd,
}: LoadingCoinProps) {
  const phaseClass = size === "screen" ? ` loading-coin--${phase}` : ""

  function handleAnimationEnd(event: AnimationEvent<HTMLSpanElement>) {
    if (event.target !== event.currentTarget) return

    if (phase !== "intro" && phase !== "outro") return

    onPhaseEnd?.(phase)
  }

  return (
    <span
      className={`loading-coin loading-coin--${size}${phaseClass}`}
      role={size === "screen" ? "status" : undefined}
      aria-label={size === "screen" ? "Loading" : undefined}
      aria-hidden={size === "inline" ? true : undefined}
    >
      <span className="loading-coin__stage">
        <span
          className={`loading-coin__flight loading-coin__flight--${phase}`}
          onAnimationEnd={handleAnimationEnd}
        >
          <span className="loading-coin__coin">
            <span className="loading-coin__face loading-coin__front">
              <img src={barrioSigil} alt="" />
            </span>
            <span className="loading-coin__face loading-coin__back">
              <img src={barrioSigil} alt="" />
            </span>
          </span>
        </span>
      </span>
    </span>
  )
}
