// Sink entry: the vercel-labs/ui docs sink ported to ilha-ui-sdk for testing.
import { mount } from "ilha";

import { OverlayHost } from "../../src/overlays.tsx";
import { SinkPage } from "../sink/sink-page.tsx";

function App() {
  return (
    <main>
      <header>
        <h1>ilha-ui-sdk sink</h1>
        <p>
          Tile grid ported from{" "}
          <a href="https://github.com/vercel-labs/ui">vercel-labs/ui</a>{" "}
          (Apache-2.0): the docs sink's React tiles translated to Ilha for
          testing.
        </p>
      </header>
      <SinkPage />
      <OverlayHost />
      <footer>
        <p>Headless and unstyled: layout here is the example's own CSS.</p>
      </footer>
    </main>
  );
}

mount(document.getElementById("app")!, App);
