// Ported from vercel-labs/ui apps/docs/app/sink/tiles/bento/tile.tsx (Apache-2.0). React -> Ilha; behavior and styling unchanged.
import { ErrorBoundary } from "ilha";
import type { JSX } from "ilha/jsx-runtime";
import { Toggle } from "../../src/toggle.tsx";
import type { TaggedTile as TileData } from "./types";

function Boundary(props: { id: string; children: JSX.Element }) {
  return (
    <ErrorBoundary
      fallback={({ error }) => (
        <p class="tile-error" role="alert">
          {props.id} failed: {(error as Error).message}
        </p>
      )}
    >
      {props.children}
    </ErrorBoundary>
  );
}

// Picking a tag rerenders every tile's tags, never its demo.
function Stage(props: { id: string; Demo: () => JSX.Element }) {
  const Demo = props.Demo;
  return (
    <div class="tile-stage">
      <Boundary id={props.id}>
        <Demo />
      </Boundary>
    </div>
  );
}

type Props = {
  tile: TileData;
  hidden: boolean;
  selected: ReadonlySet<string>;
  onToggle: (name: string, pressed: boolean) => void;
};

export function Tile(props: Props) {
  const tile = props.tile;
  return (
    <article
      class="tile"
      data-size={tile.size ?? "s"}
      data-tone={tile.tone ?? "white"}
      id={tile.id}
      hidden={props.hidden}
    >
      <Stage id={tile.id} Demo={tile.Demo} />
      <footer class="tile-copy">
        <p class="tile-title">
          <strong>{tile.title}</strong> {tile.blurb}
        </p>
        <div class="tile-uses" aria-label="Uses">
          {tile.uses.map((name) => (
            <Toggle
              key={name}
              class="tile-use"
              pressed={props.selected.has(name)}
              onPressedChange={(pressed) => props.onToggle(name, pressed)}
            >
              {name}
            </Toggle>
          ))}
        </div>
      </footer>
    </article>
  );
}
