/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import { defineDomView } from "areia/dom"
import composition from "./release.video.ts"
import mark from "./assets/mark.svg"
import "./release.css"


const styles = stylex.create({
  scene: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeContent: "center",
    textAlign: "center",
    backgroundColor: "#111827",
    color: "#f8fafc",
    fontFamily: "Areia Demo, sans-serif",
  },
  mark: {
    width: 64,
    height: 64,
    justifySelf: "center",
  },
  title: {
    fontSize: 96,
    margin: 0,
    lineHeight: 1.05,
  },
  label: {
    fontSize: 28,
    color: "#a5b4fc",
  },
  motion: (opacity: number, transform: string) => ({ opacity, transform }),
})

export default defineDomView(composition, (frame) => (
  <section {...stylex.attrs(styles.scene)}>
    <img {...stylex.attrs(styles.mark)} src={mark} alt="" width={64} height={64} />
    <h1
      {...stylex.attrs(
        styles.title,
        styles.motion(frame.opacity, "translateY(" + frame.offsetY + "px)"),
      )}
    >
      {frame.headline}
    </h1>
    <p {...stylex.attrs(styles.label)}>{frame.showLabel ? frame.product : "\u00a0"}</p>
  </section>
))
